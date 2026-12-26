# Manual orders and private staging

## Release decision

Local verification only. Keep the inventory pilot on its existing images. Do not run the pilot release script against staging. Use synthetic orders until the release checklist has evidence for each item.

## Prepare a private host

1. Create a separate Supabase project, separate runtime and migration roles, a test Clerk instance and a private HTTPS origin behind an access gateway. Restrict sign-in and memberships. Provision the pilot shop and a second test organization. Store secrets only on the protected host. The API serves private evidence from PostgreSQL through authenticated requests. No public bucket or persistent download links are involved.
2. Protect the staging GitHub environment in each repository. Restrict dispatch to reviewed commits and GHCR packages to private access. Configure the frontend staging variable VITE_CLERK_PUBLISHABLE_KEY with a test key. Run each manual staging workflow. Record the four immutable image references and source commits. No job deploys automatically.
3. Use a dedicated release directory separate from production. Install Docker Compose, Node 24, curl and flock. Copy compose.staging.yaml, scripts/staging-release.sh, scripts/staging-preflight.mjs, scripts/staging-reconcile.mjs and scripts/authenticated-smoke into it. Route the private origin to loopback port 8089. Prevent caching API responses, logging bodies or storing authorization headers at the gateway.
4. In protected runtime.env set DATABASE_URL, CLERK_SECRET_KEY and CLERK_AUTHORIZED_PARTIES. In migration.env set DIRECT_URL. Use separate Supabase roles with TLS. Supply unquoted literal values. Set PUBLIC_ORIGIN, PILOT_BUSINESS_ID, STAGING_PROJECT_REF and PRODUCTION_PROJECT_REF from reviewed infrastructure records. The preflight rejects matching references and checks connection hosts and roles. These checks depend on accurate environment records.
5. Provide a fresh BACKUP_PROOF file, SMOKE_HEADER_FILE with a short-lived owner authorization header and a manifest containing API_IMAGE, MIGRATION_IMAGE and WEB_IMAGE pinned by digest. Follow the [customer pilot release phases](CUSTOMER_PILOT.md) for manifest selection and required environment variables. Check readiness, products and orders through the gateway. Rehearse rollback on disposable data. Older order writers can bypass payment checks. Stop writes before rollback and never assert PREVIOUS_SCHEMA_COMPATIBLE=yes without verifying the pair.

## Business rules

Staff use orders/mine and can submit proofs on their pending orders. Managers and owners verify deposits against the receiving account. Record only an account nickname. The API locks each provider reference during submission and verification. Rejection releases the pending claim. Confirmation checks stock and deducts the unrefunded units in the same transaction. Before dispatch, cancellation reverses the original movements. After dispatch only sellable inspected quantities return to stock.

Versioned workflow state is stored on the order. Immutable events record the actor, time and decision. Screenshots are decoded and re-encoded before insertion with the event. There is no abandoned upload stage. Review evidence retention and deletion requirements before using customer data. Legacy orders without a creator are read-only and require owner review. Courier grouping uses normalized names within a shop. Use distinct names for different couriers.

COD collection and shop settlement are separate. Discount allocations use whole MMK and deterministic remainder ordering. Refunds are external transfers. Obtain the quote, request the refund, then record the actual amount and reference. No funds are sent by Ordexa. Inspect stock independently. A full pre-dispatch refund includes delivery by default. Overrides require a reason.

## Acceptance record

- Local checks passed for the build, types, lint, 79 unit tests and three HTTP tests. One Telegram test remains deferred. The orders module contains zero TODO or FIXME markers. The runtime dependency audit reported zero known issues.
- PostgreSQL checks passed for clean migrations, seeding, upgrade, dashboard with 10,000 historical orders, stack and schema drift. Local fixtures covered concurrent payment attempts, staff restrictions, denied cross-shop proof reads, retry, partial refunds and inspected returns. The stack emits a pg concurrent query deprecation warning.
- A disposable local dump restored into a new database in under one second. Aggregate order totals, available units, movement counts, 167 events and 26 evidence records totaling 120,223 bytes matched. This was a small synthetic snapshot. No hosted recovery time or recovery point was established.
- Staging Compose validation, shell syntax and synthetic preflight checks passed. No staging host, real Clerk sessions, image digests, remote restore, rollback rehearsal or alert delivery have been verified.

## Before accepting sales

- [ ] Test two real sessions, staff, manager, owner, revocation and a second shop. Save a two-variant product and verify stock after refresh.
- [ ] Verify private gateway access, image provenance, evidence retention, image readability, backup encryption, restore and actual evidence viewing after restore. Record elapsed recovery time and data loss.
- [ ] Exercise readiness, write failure, error rate and backup age alerts. Verify the operator receives them.
- [ ] Reconcile stock movements, delivered sales, customer debt, courier balances, deposits and completed refunds. Record owner approval, previous image pair and the last manual sale. Stop on any unexplained mismatch or unauthorized access. Never deduct the same sale through a manual adjustment.
- [ ] Keep production activation separate. The current production pilot policy denies orders.
