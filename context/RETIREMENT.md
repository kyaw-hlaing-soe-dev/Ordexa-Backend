# Marketing and Performance retirement

## Release gate

The local API no longer serves Marketing Planner plans or Performance snapshots. The analyst and planner job producers have been removed. Check external callers and any old workers before releasing. Coordinate the frontend and API versions because old clients can still send obsolete settings. Keep the versioned settings, audit records, Telegram data, monthly usage counters and business quotas.

The original migration also creates Telegram tables. Leave it unchanged. The forward migration takes exclusive locks and refuses to drop any populated retired table. Do the preflight before Prisma deploy. A failed deploy may require Prisma migration resolution after reviewing the transaction rollback.

## Local restoration drill

Use an isolated pre-retirement PostgreSQL cluster with synthetic records. Stop writes and drain jobs first. Use a protected key outside Git and an unused absolute archive directory in a private location. Set PGHOST to 127.0.0.1, PGDATABASE to ordexa_stack, APP_ENV to test, PGPORT and PGUSER to the fixture connection, and use local password configuration. Set ARCHIVE_KEY to the age identity file and ARCHIVE_DIR to the new directory. Run `bash scripts/verify-retirement.sh` from the backend.

The script backs up the full database and restores it to a fresh local database. It compares table counts, migration checksums, foreign keys, RLS flags and per-shop content hashes for all four retired tables. It repeats the source check after restoration. A failure leaves the source unchanged. Treat the manifest and restore database as sensitive. Restrict access, store the decryption key separately from the archive and remove disposable copies after the approved retention period.

## Controlled upgrade and rollback

1. Verify the restored records and their business, member and job references. Check tenant denial. Stop on missing data, new writes, pending work, unexpected dependencies or a failed restore.
2. On a disposable copy, verify the populated migration refuses to run. After verification, evacuate marketing evidence before AI jobs, then saved marketing plans and performance snapshots within one controlled transaction. Verify all four are empty. Never cascade deletes. Rehearse Prisma migrate deploy, schema comparison and application checks on this copy.
3. Use a separate reviewed change window for real data. The local helper intentionally rejects hosted connections. The release operator must verify a fresh backup, freeze writers, reconcile the final manifest under lock and authorize evacuation for that target. No automated data purge is included.
4. Before removal, roll back paired application changes in reverse order. After removal, restore the archive separately, recover the four tables and their types, indexes, restrictions and row security via a reviewed forward repair, and reconcile newer records. Verify tenant isolation and balances before resuming compatible services. Keep newer shop data intact.

## Local evidence

The drill used two shops and ten retired records across four tables. The encrypted restore matched. The migration blocked populated data and succeeded on the evacuated clone. A fresh install, seeded database checks, schema comparison, dashboard, upgrade, stack and browser checkout passed locally. Hosted clients, production data and live Telegram delivery remain unverified.
