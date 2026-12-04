#!/usr/bin/env bash
set -Eeuo pipefail
cd -- "$(dirname -- "$0")/.."
state="$PWD/.watcher-state"
mkdir -p -m 700 "$state" "$state/metrics"
umask 077
[[ "$PWD" != *"%"* && "$PWD" != *"'"* && "$PWD" != *$'\n'* ]]
{
  crontab -l 2>/dev/null | sed '/^# BEGIN watcher-pisos$/,/^# END watcher-pisos$/d' || true
  printf '%s\n' '# BEGIN watcher-pisos'
  printf "*/5 * * * * timeout 4m bash '%s/ops/health.sh' >/dev/null 2>&1\n" "$PWD"
  printf "20 3 * * * timeout 25m bash '%s/ops/backup.sh' >/dev/null 2>&1\n" "$PWD"
  printf "10 4 * * 0 timeout 4m bash '%s/ops/cleanup-images.sh' >/dev/null 2>&1\n" "$PWD"
  printf '%s\n' '# END watcher-pisos'
} | crontab -
bash ops/health.sh
