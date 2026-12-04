#!/usr/bin/env bash
set -Eeuo pipefail
cd -- "$(dirname -- "$0")/.."
state="$PWD/.watcher-state"
umask 077
mkdir -p -m 700 "$state"
exec 9>"$state/cleanup-images.lock"
flock -n 9 || exit 0
current=$(sed -nE 's/^WATCHER_VERSION=([a-f0-9]{7,40})$/\1/p' .env)
[[ -n "$current" ]] || exit 0
# Solo imágenes versionadas de esta aplicación. Docker protege las imágenes en uso.
keep_previous=2
while read -r tag; do
  [[ "$tag" =~ ^[a-f0-9]{7,40}$ && "$tag" != "$current" ]] || continue
  if (( keep_previous )); then
    keep_previous=$((keep_previous - 1))
    continue
  fi
  docker image rm "watcher-pisos-app:$tag" >/dev/null 2>&1 || true
done < <(docker image ls watcher-pisos-app --format '{{.CreatedAt}} {{.Tag}}' | sort -r | awk '{print $NF}')
