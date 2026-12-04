#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
cd -- "$(dirname -- "$0")/.."
state="${WATCHER_STATE_DIR:-$PWD/.watcher-state}"
backups="$state/backups"
metrics="$state/metrics"
limit=1000000000
mkdir -p -m 700 "$state" "$backups" "$metrics"
exec 9>"$state/backup.lock"
flock -n 9 || exit 0

write_status() {
  local failures=0
  if [[ "$1" != ok ]]; then
    failures=$(sed -nE 's/.*"failures":([0-9]+).*/\1/p' "$metrics/backup.json" 2>/dev/null || true)
    failures=$(( ${failures:-0} + 1 ))
  fi
  printf '{"status":"%s","at":"%s","bytes":%s,"reason":"%s","failures":%s}\n' "$1" "$(date -u +%FT%TZ)" "${2:-0}" "${3:-}" "$failures" > "$metrics/.backup-status.tmp"
  mv -f -- "$metrics/.backup-status.tmp" "$metrics/backup.json"
}

temp=""
reason=backup_failed
cleanup() {
  local result=$?
  [[ -z "$temp" ]] || rm -f -- "$temp"
  if (( result != 0 )); then write_status error 0 "$reason"; fi
}
trap cleanup EXIT
find "$state" -maxdepth 1 -type f -name '.backup-*.partial' -mmin +1439 -delete

archives() {
  find "$backups" -maxdepth 1 -type f -name '????????T??????Z.dump' -printf '%f\n' | sort -r
}

free_bytes=$(df -PB1 "$state" | awk 'NR==2 {print $4}')
used_percent=$(df -PB1 "$state" | awk 'NR==2 {gsub(/%/,"",$5); print $5}')
if (( free_bytes < limit + 1073741824 || used_percent >= 90 )); then
  reason=disk_space
  exit 1
fi

db() {
  docker compose exec -T db sh -euc "$1"
}

temp=$(mktemp "$state/.backup-XXXXXXXX.partial")
# El límite por archivo acota la temporal. Las copias publicadas permanecen protegidas.
if ! timeout 20m bash -o pipefail -c 'docker compose exec -T db sh -euc '\''pg_dump -Fc -Z 6 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'\'' | head -c 1000000001' > "$temp"; then
  if (( $(stat -c '%s' "$temp") > limit )); then reason=backup_over_limit; fi
  exit 1
fi
bytes=$(stat -c '%s' "$temp")
if (( bytes > limit )); then reason=backup_over_limit; exit 1; fi
if (( bytes == 0 )); then exit 1; fi
reason=validation_failed
db 'pg_restore --list >/dev/null' < "$temp"
db 'pg_restore --file=/dev/null' < "$temp"

# La copia nueva ya se ha validado. Se conserva la última publicada hasta el renombrado atómico.
mapfile -t existing < <(archives)
total=$bytes
keep=1
skip_older=0
for name in "${existing[@]}"; do
  size=$(stat -c '%s' "$backups/$name")
  if (( !skip_older && keep < 3 && total + size <= limit )); then
    total=$((total + size))
    keep=$((keep + 1))
  else
    skip_older=1
    [[ "$name" == "${existing[0]}" ]] || rm -f -- "$backups/$name"
  fi
done
name=$(date -u +%Y%m%dT%H%M%SZ).dump
[[ ! -e "$backups/$name" ]]
mv -- "$temp" "$backups/$name"
temp=""
# Si las dos más recientes no caben juntas, la nueva validada queda como última copia.
if (( ${#existing[@]} )) && [[ -f "$backups/${existing[0]}" ]]; then
  size=$(stat -c '%s' "$backups/${existing[0]}")
  if (( bytes + size > limit )); then rm -f -- "$backups/${existing[0]}"; fi
fi
write_status ok "$bytes"
