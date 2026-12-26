#!/usr/bin/env bash
# Dry-run failure injection for the release script. No Docker or network access.
set -euo pipefail
root=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
cd "$work"
trap 'rm -f "$work"/{docker,curl,flock,authenticated-smoke,runtime.env,migration.env,current.images,previous.images,backup,candidate,log,.pilot.lock}; rmdir "$work"' EXIT
export PATH="$work:$PATH" PILOT_BUSINESS_ID=fixture PUBLIC_ORIGIN=https://example.invalid BACKUP_PROOF="$work/backup"
printf 'verified\n' >backup
printf 'DATABASE_URL=fixture\n' >runtime.env
printf 'DIRECT_URL=fixture\n' >migration.env
for field in API_IMAGE WEB_IMAGE MIGRATION_IMAGE; do
  printf '%s=old@sha256:%064d\n' "$field" 0 >>current.images
  printf '%s=new@sha256:%064d\n' "$field" 1 >>candidate
done
cat >docker <<'MOCK'
#!/usr/bin/env bash
echo "${API_IMAGE%@*} $*" >>log
if [[ $* == *'run --rm migrate'* && ${FAIL_STEP:-} == migrate ]]; then exit 1; fi
MOCK
cat >authenticated-smoke <<'MOCK'
#!/usr/bin/env bash
echo "${API_IMAGE%@*} smoke" >>log
[[ $API_IMAGE == old@* || ${FAIL_STEP:-} != smoke ]]
MOCK
printf '#!/bin/sh\nexit 0\n' >curl
cp curl flock
chmod +x docker authenticated-smoke curl flock
export FAIL_STEP=migrate
if bash "$root/pilot-release.sh" candidate; then exit 1; fi
! grep -q 'up -d' log || exit 1
export FAIL_STEP=smoke PREVIOUS_SCHEMA_COMPATIBLE=yes
if bash "$root/pilot-release.sh" candidate; then exit 1; fi
grep -q '^old smoke' log
grep -q '^API_IMAGE=old' current.images
export PREVIOUS_SCHEMA_COMPATIBLE=no
if bash "$root/pilot-release.sh" candidate; then exit 1; fi
grep -q 'stop web' log
unset FAIL_STEP
bash "$root/pilot-release.sh" candidate
cmp current.images candidate
grep -q '^API_IMAGE=old' previous.images
echo 'Release dry run passed'
