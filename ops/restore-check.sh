#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
cd -- "$(dirname -- "$0")/.."
archive=${1:?Indica la ruta de una copia .dump}
[[ -s "$archive" ]]
image=$(docker inspect "$(docker compose ps -q db)" --format '{{.Image}}')
container="watcher-pisos-restore-$(date +%s)-$$"
trap 'docker rm -fv "$container" >/dev/null 2>&1 || true' EXIT
docker run -d --name "$container" --network none --cpus .75 --memory 384m \
  -e POSTGRES_HOST_AUTH_METHOD=trust "$image" >/dev/null
for attempt in {1..30}; do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec -i "$container" pg_restore -U postgres -d postgres --no-owner --no-acl --exit-on-error < "$archive"
docker exec "$container" psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -c 'SELECT count(*) AS anuncios_restaurados FROM "Listing";'
state="${WATCHER_STATE_DIR:-$PWD/.watcher-state}"
mkdir -p -m 700 "$state/metrics"
printf '{"at":"%s","status":"ok"}\n' "$(date -u +%FT%TZ)" > "$state/metrics/.restore-status.tmp"
mv -f -- "$state/metrics/.restore-status.tmp" "$state/metrics/restore.json"
