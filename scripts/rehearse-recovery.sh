#!/usr/bin/env bash
# Run only against disposable local stack fixtures. No source writes.
set -euo pipefail
umask 077
[[ ${APP_ENV:-} == test && ${PGHOST:-} == 127.0.0.1 && ${PGDATABASE:-} == ordexa_stack ]] || exit 2
: "${PGPORT:?}" "${PGUSER:?}"
work=$(mktemp -d)
trap 'rm -f "$work/key" "$work/recipient" "$work/snapshot.age" "$work/$PGDATABASE" "$work/$target"; rmdir "$work"' EXIT
target=ordexa_restore_$(date +%s)_$$
age-keygen -o "$work/key" 2>/dev/null
age-keygen -y "$work/key" >"$work/recipient"
pg_dump --no-password -Fc | age -R "$work/recipient" >"$work/snapshot.age"
createdb --no-password -T template0 "$target"
age -d -i "$work/key" "$work/snapshot.age" | pg_restore --no-password --exit-on-error --single-transaction -d "$target"
for database in "$PGDATABASE" "$target"; do
  psql --no-password -XAt -v ON_ERROR_STOP=1 -d "$database" >"$work/$database" <<'SQL'
SELECT format('SELECT %L, count(*) FROM public.%I;',tablename,tablename)
FROM pg_tables WHERE schemaname='public' ORDER BY tablename
\gexec
SELECT migration_name,checksum FROM _prisma_migrations ORDER BY 1;
SELECT tablename,rowsecurity FROM pg_tables WHERE schemaname='public' ORDER BY 1;
SELECT conname,pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY 1,2;
SELECT table_name,grantee,privilege_type FROM information_schema.table_privileges WHERE table_schema='public' ORDER BY 1,2,3;
SELECT business_id,variant_id,warehouse_id,available,revision FROM inventory ORDER BY 1,2,3;
SELECT business_id,variant_id,warehouse_id,sum(delta) FROM stock_movements GROUP BY 1,2,3 ORDER BY 1,2,3;
SELECT business_id,id,user_id,role,status FROM business_members ORDER BY 1,2;
SELECT business_id,id,total FROM orders ORDER BY 1,2;
SQL
done
cmp "$work/$PGDATABASE" "$work/$target"
echo "Verified $target in ${SECONDS}s"
