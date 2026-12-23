#!/usr/bin/env bash
# Export the application schema with grants, ownership and data. Keep the identity offline.
set -euo pipefail
umask 077
: "${PGHOST:?Set the verified session pooler host}"
: "${PGUSER:?Set the development migration role}"
: "${PGSSLROOTCERT:?Set the trusted CA file}"
: "${RECIPIENTS:?Set an age public recipient file}"
: "${ARCHIVE:?Set a unique destination}"
export PGSSLMODE=verify-full PGPORT=5432 PGDATABASE=postgres
if [[ "$PGHOST" != *.pooler.supabase.com || "$PGUSER" != ordexa_migrate.* ]]; then
  echo "Expected the development migration session pooler" >&2
  exit 1
fi
temporary=$(mktemp "${ARCHIVE}.XXXXXX")
trap 'rm -f "$temporary"' EXIT
pg_dump --no-password --format=custom --schema=public | age -R "$RECIPIENTS" >"$temporary"
ln "$temporary" "$ARCHIVE"
