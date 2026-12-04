#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
cd -- "$(dirname -- "$0")/.."
state="${WATCHER_STATE_DIR:-$PWD/.watcher-state}"
mkdir -p -m 700 "$state" "$state/metrics"
exec 9>"$state/health.lock"
flock -n 9 || exit 0
find "$state" -maxdepth 1 -type f -name '.backup-*.partial' -mmin +1439 -delete

read_cpu() {
  local user nice system idle iowait irq softirq steal
  read -r _ user nice system idle iowait irq softirq steal _ < /proc/stat
  cpu_total=$((user + nice + system + idle + iowait + irq + softirq + steal))
  cpu_idle=$((idle + iowait))
}
read_cpu
before=$cpu_total idle_before=$cpu_idle
sleep 1
read_cpu
cpu=$((100 * ( (cpu_total - before) - (cpu_idle - idle_before) ) / (cpu_total - before + 1)))
read -r disk_size disk_free percent < <(df -PB1 "$state" | awk 'NR==2 {gsub(/%/,"",$5); print $2, $4, $5}')
read -r ram_total ram_use < <(awk '/MemTotal/ {total=$2} /MemAvailable/ {free=$2} END {print int(total/1024),int((total-free)/1024)}' /proc/meminfo)

status() {
  local id
  id=$(docker compose ps -aq "$1" | head -1)
  [[ -n "$id" ]] || { printf missing; return; }
  docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null || printf unknown
}

statuses=()
for service in db web worker notifier; do
  result=$(status "$service" || printf unknown)
  case "$result" in healthy|starting|unhealthy|running|exited|missing|dead|created|restarting) ;; *) result=unknown ;; esac
  statuses+=("$result")
done
printf '{"at":"%s","cpuPercent":%s,"memoryUsedMiB":%s,"memoryTotalMiB":%s,"diskPercent":%s,"diskFreeBytes":%s,"filesystemBytes":%s,"db":"%s","web":"%s","worker":"%s","notifier":"%s"}\n' \
  "$(date -u +%FT%TZ)" "$cpu" "$ram_use" "$ram_total" "$percent" "$disk_free" "$disk_size" "${statuses[@]}" > "$state/metrics/.host.tmp"
mv -f -- "$state/metrics/.host.tmp" "$state/metrics/host.json"

now=$(date +%s)
for index in "${!statuses[@]}"; do
  services=(db web worker notifier)
  service=${services[$index]}
  status=${statuses[$index]}
  [[ "$status" == unhealthy || "$status" == exited ]] || continue
  [[ "$service" == db || "${statuses[0]}" == healthy ]] || continue
  history="$state/restart-$service"
  touch "$history"
  awk -v since="$(( now - 86400 ))" '$1 > since' "$history" > "$history.tmp"
  mv -f -- "$history.tmp" "$history"
  tries=$(wc -l < "$history")
  last=$(tail -1 "$history")
  if (( tries < 3 && now - ${last:-0} >= 1800 )); then
    printf '%s\n' "$now" >> "$history"
    timeout 75s docker compose restart -t 25 "$service" >/dev/null 2>&1 || true
  fi
done

# PostgreSQL puede impedir que se procese la alerta ordinaria. Esta vía usa SMTP directamente.
if [[ "${statuses[0]}" == healthy ]]; then
  rm -f -- "$state/.database-down-since"
else
  [[ -f "$state/.database-down-since" ]] || printf '%s\n' "$now" > "$state/.database-down-since"
  since=$(cat "$state/.database-down-since")
  last=$(cat "$state/.database-alert-at" 2>/dev/null || printf '0')
  if (( now - since >= 600 && now - last >= 86400 )); then
    printf '%s\n' "$now" > "$state/.database-alert-at"
    timeout 60s docker compose exec -T notifier ./node_modules/.bin/tsx scripts/send-admin-alert.ts >/dev/null 2>&1 || true
  fi
fi
