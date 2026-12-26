#!/usr/bin/env bash
# Schedule every minute on the release host. Use the service manager's failure alert.
set -euo pipefail
: "${PILOT_BUSINESS_ID:?}" "${PUBLIC_ORIGIN:?}" "${BACKUP_PROOF:?}"
[[ $PUBLIC_ORIGIN == https://* && -s "$BACKUP_PROOF" ]]
[[ -n $(find "$BACKUP_PROOF" -type f -mmin -1440 -print -quit) ]] || { echo "Stale backup" >&2; exit 1; }
curl -fsS --max-time 10 http://127.0.0.1:8088/health >/dev/null
status=$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "$PUBLIC_ORIGIN/api/v1/businesses/$PILOT_BUSINESS_ID/products")
[[ $status == 401 ]] || { echo "Unexpected inventory response $status" >&2; exit 1; }
container=$(docker ps --filter label=com.docker.compose.project=ordexa-pilot --filter label=com.docker.compose.service=backend --format '{{.ID}}')
[[ -n $container && $(docker inspect --format '{{.State.Health.Status}}' "$container") == healthy ]] || { echo 'API readiness failed' >&2; exit 1; }
