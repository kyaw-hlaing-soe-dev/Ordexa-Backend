#!/usr/bin/env bash
# Run in the protected host release directory. No secrets in release manifests.
set -euo pipefail
umask 077
exec 9>.staging.lock
flock -n 9
candidate=${1:?Supply a release manifest}
: "${PILOT_BUSINESS_ID:?}" "${PUBLIC_ORIGIN:?}" "${BACKUP_PROOF:?}"
[[ $PUBLIC_ORIGIN == https://* && -s "$BACKUP_PROOF" ]]
[[ -n $(find "$BACKUP_PROOF" -type f -mmin -60 -print -quit) ]]
[[ -x ./authenticated-smoke && -s runtime.env && -s migration.env ]]
if grep -Eq '^DIRECT_URL=' runtime.env; then exit 2; fi
[[ -s ./staging-reconcile.mjs && -s "${SMOKE_HEADER_FILE:?}" ]]
node ./staging-preflight.mjs
load_pair(){
  local file=$1 field image
  for field in API_IMAGE WEB_IMAGE MIGRATION_IMAGE; do
    image=$(sed -n "s/^$field=//p" "$file")
    [[ $image =~ ^[a-z0-9./:_-]+@sha256:[a-f0-9]{64}$ ]] || return 1
    export "$field=$image"
  done
}
compose(){ docker compose -p ordexa-staging -f compose.staging.yaml "$@"; }
start_pair(){
  compose up -d --wait --wait-timeout 120 backend web &&
  curl -fsS --max-time 10 "$PUBLIC_ORIGIN/businesses/$PILOT_BUSINESS_ID/products" >/dev/null &&
  ./authenticated-smoke "$PUBLIC_ORIGIN" "$PILOT_BUSINESS_ID" &&
  curl -fsS --max-time 15 -H "@$SMOKE_HEADER_FILE" "$PUBLIC_ORIGIN/api/v1/businesses/$PILOT_BUSINESS_ID/orders" |
    node -e 'let s="";process.stdin.on("data",b=>s+=b).on("end",()=>{if(!Array.isArray(JSON.parse(s).data))process.exit(1)})' &&
  node ./staging-reconcile.mjs
}
load_pair "$candidate"
compose --profile migration pull
# Release the compatibility pair with the expansion-only migration image first.
# Require an explicit maintenance window before applying the shared-number migration.
case "${CUSTOMER_RELEASE_PHASE:-}" in
  expand) [[ "${EXPANSION_MIGRATION_IMAGE:?}" == "$MIGRATION_IMAGE" ]] ;;
  activate)
    [[ -s current.images && "${SHARED_PHONE_WRITERS_READY:-}" == yes ]]
    compose stop web backend
    ;;
  steady) [[ -s current.images && "${SHARED_PHONE_WRITERS_READY:-}" == yes ]] ;;
  *) echo "Choose expand, activate or steady for customer rollout." >&2; exit 2 ;;
esac
compose run --rm migrate
if ! start_pair; then
  echo "Release failed. Rollback requires an explicitly compatible previous pair." >&2
  if [[ -s current.images && ${PREVIOUS_SCHEMA_COMPATIBLE:-} == yes ]]; then
    load_pair current.images
    start_pair
  else
    compose stop web backend
  fi
  exit 1
fi
[[ ! -f current.images ]] || cp current.images previous.images
printf 'API_IMAGE=%s\nWEB_IMAGE=%s\nMIGRATION_IMAGE=%s\n' "$API_IMAGE" "$WEB_IMAGE" "$MIGRATION_IMAGE" >next.images
mv next.images current.images
