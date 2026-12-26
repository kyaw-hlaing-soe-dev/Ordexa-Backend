# Customer pilot

The release is local only. Use synthetic data until the private environment passes the checks below. Keep live shops on their current release.

## Prepare the private host

Follow [private staging](MANUAL_ORDERS.md) for the gateway, protected release directory, Clerk test instance, separate Supabase project and restricted runtime and migration roles. Keep the owner header in a protected file outside source control. Export SMOKE_HEADER_FILE with its path and BACKUP_PROOF with the path of a backup record less than an hour old. Confirm the backup is restorable. Capture the reviewed commits and immutable web, API, expansion and full migration image digests. Do not log names, addresses, phone searches, bodies, cookies or authorization headers.

## Roll out in order

1. Pin API_IMAGE and WEB_IMAGE to the new pair in both manifests. In expand.images set MIGRATION_IMAGE to the expansion digest. Export EXPANSION_MIGRATION_IMAGE with the identical reference. Run `CUSTOMER_RELEASE_PHASE=expand ./staging-release.sh expand.images`. The original phone uniqueness constraint still applies. Verify ordinary checkout and profile editing before activation.
2. Confirm every writer uses an explicit customer selection or creates a separate profile. Drain old jobs, disable legacy imports and schedule a maintenance window. Refresh the backup and owner header. In activate.images pin MIGRATION_IMAGE to the full migration digest. Run `CUSTOMER_RELEASE_PHASE=activate SHARED_PHONE_WRITERS_READY=yes ./staging-release.sh activate.images`. This stops the web and API before the migration. Check for other writers independently.
3. For later compatible releases use the full migration image with CUSTOMER_RELEASE_PHASE=steady and SHARED_PHONE_WRITERS_READY=yes. The script checks readiness, authenticated access and reconciliation. Review failures before reopening access.

Leave PREVIOUS_SCHEMA_COMPATIBLE unset unless the prior pair passed a rollback rehearsal against the resulting schema. If migration or smoke checks fail, suspend writes and inspect migration state. Use a tested compatible pair or fix forward. Never restore a phone-only writer or recreate a unique phone index over shared profiles. Rehearse a restore in an isolated database and reconcile intervening transactions before any cutover.

## Acceptance

- Check two shops, owner, manager and staff sessions. Staff may look up a customer at checkout. Confirm denial of unrestricted browsing, export and correction. Check Myanmar digits and both local and international phone formats.
- Create two customers sharing a phone. Select each explicitly. Switch saved addresses, change the default and try one-time delivery. Confirm historical orders retain their original buyer information.
- Preview a single reassignment and a merge. Check the chosen fields, reasons and audit entries. Confirm a stale preview fails after an intervening edit and a repeated submission cannot transfer twice.
- Reconcile an actual pilot day and month with the owner before wider rollout. Separate net purchases, collected COD, verified digital payments and completed refunds. Investigate missing history. Monitor access denials, correction conflicts, failed requests and reconciliation mismatches without recording personal data.

Local verification used PostgreSQL and browser fixtures. A disposable restore matched counts and checksums for 83 customers, 70,217 orders, 444 order events, 10 business audit records and 136 inventory records. Local image checks verified the two migration targets. Hosted credentials, private routing, remote backups, rollback, alerts and real owner reconciliation remain unverified.
