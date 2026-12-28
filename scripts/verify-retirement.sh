#!/usr/bin/env bash
# Verify an encrypted, full pre-retirement archive. Never modify the source.
set -euo pipefail
umask 077
[[ ${APP_ENV:-} == test && ${PGHOST:-} == 127.0.0.1 && ${PGDATABASE:-} == ordexa_stack ]] || exit 2
: "${PGUSER:?}" "${PGPORT:?}" "${ARCHIVE_KEY:?}" "${ARCHIVE_DIR:?}"
[[ $ARCHIVE_DIR == /* && $ARCHIVE_DIR != "$PWD"* && -f $ARCHIVE_KEY ]] || exit 2
mkdir -m 700 "$ARCHIVE_DIR"
target=ordexa_restore_$(date +%s)_$$
manifest() {
  psql -XAt -w -v ON_ERROR_STOP=1 -d "$1" <<'SQL'
SET TIME ZONE 'UTC';
DO $$ BEGIN
 IF EXISTS (SELECT FROM ai_jobs WHERE status IN ('QUEUED','RUNNING')) THEN
   RAISE EXCEPTION 'Drain pending jobs before retirement';
 END IF;
END $$;
SELECT migration_name,checksum FROM _prisma_migrations ORDER BY 1;
SELECT conname,pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY 1,2;
SELECT tablename,rowsecurity FROM pg_tables WHERE schemaname='public' ORDER BY 1;
SELECT format('SELECT %L,count(*) FROM public.%I',tablename,tablename)
FROM pg_tables WHERE schemaname='public' ORDER BY tablename
\gexec
SELECT format('SELECT %L,business_id,count(*),encode(sha256(convert_to(string_agg(encode(sha256(convert_to(to_jsonb(t)::text,''UTF8'')),''hex''),'''' ORDER BY id),''UTF8'')),''hex'') FROM public.%I t GROUP BY business_id ORDER BY business_id',name,name)
FROM unnest(ARRAY['ai_jobs','marketing_evidence','saved_marketing_plans','performance_snapshots']) name
\gexec
SQL
}
manifest "$PGDATABASE" >"$ARCHIVE_DIR/source"
age-keygen -y "$ARCHIVE_KEY" >"$ARCHIVE_DIR/recipient"
pg_dump -w -Fc | age -R "$ARCHIVE_DIR/recipient" >"$ARCHIVE_DIR/snapshot.age"
createdb -w -T template0 "$target"
age -d -i "$ARCHIVE_KEY" "$ARCHIVE_DIR/snapshot.age" | pg_restore -w --exit-on-error --single-transaction -d "$target"
manifest "$target" >"$ARCHIVE_DIR/restored"
manifest "$PGDATABASE" >"$ARCHIVE_DIR/recheck"
cmp "$ARCHIVE_DIR/source" "$ARCHIVE_DIR/restored"
cmp "$ARCHIVE_DIR/source" "$ARCHIVE_DIR/recheck"
printf '%s\n' "$target" >"$ARCHIVE_DIR/verified-clone"
echo "Archive matched restored copy and source. Disposable clone: $target"
