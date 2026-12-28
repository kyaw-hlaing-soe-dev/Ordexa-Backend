# Ordexa delivery sequence

1. P0 foundation, module boundaries, 13 tables, local seeds and migration tests. See [verification](progress-tracker.md).
2. P0 Supabase Auth, MFA, authorization and session compatibility.
3. P0 Super Admin, access, accounts, shops, settings and audit.
4. P0 profiles and employee management.
5. P0 products and inventory.
6. P0 [customers](CUSTOMER_PILOT.md), orders and preorders.
7. P0 AI metering and limits, including Admin controls.
8. P1 Marketing Analyst.
9. P1 Marketing Planner.
10. P1 Telegram Sales Assistant.
11. P1 shop and platform analytics.
12. P0 security, integration and deployment gates.
13. Future billing and subscriptions, pending approval.

## Historical planning notes

The earlier single-shop schedule below is retained for traceability. The sequence above supersedes its dates and priorities.

### Prior plan

Target windows overlap. Use short branches from main and focused Conventional Commits. Each PR identifies contracts, verification and rollback. [Audit](AUDIT.md) records observed baseline behavior.

| Phase and days | Priority and files                                                              | Acceptance                                                                                                                                                                         |
| -------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 · 1–2        | P0 · context, README, AGENTS                                                    | Audit and dependency plan recorded. Await approval, inventory of any existing database and live integration validation.                                                            |
| 2 · 3–5        | P0 · main.ts, config, common, auth, users, health, prisma, scripts, CI          | Verify migration baseline, fail-fast startup, JWT session and revocation, password hashing, CORS, headers, rate limits, Swagger, boundary tests, Jest/Supertest and ESLint parity. |
| 3 · 5–9        | P0 · business-profile, products, customers, inventory, orders, analytics        | Profile and variant CRUD, uploads, audited adjustments, exact snapshots, guarded transitions and concurrent database tests pass.                                                   |
| 4 · 7–11       | P0 · infrastructure/telegram, sales-assistant, notifications, infrastructure/ai | Verified bilingual browsing, recommendations, FAQ, button checkout, tracking and human support. Retry produces one NEW order.                                                      |
| 5 · 6–12       | P1 · infrastructure/monid, marketing-analyst                                    | Validate one approved endpoint, capture dated sources and produce grounded reports. Reject unsupported metrics and injected instructions.                                          |
| 6 · 11–15      | P1 · marketing-planner                                                          | Verify seven-day calendar, content, audience, budget and owner review from saved analysis. Defer scenarios until core gates pass.                                                  |
| 7 · 15–17      | P0 · contracts, tests, analytics                                                | Test the pinned frontend against real HTTP and isolated PostgreSQL. Reconcile dashboard with orders and validate isolation.                                                        |
| 8 · 18–20      | P0 · Dockerfile, Compose, workflows, operations                                 | Prove release locking, migration, restore, rollback, monitoring, security review and owner UAT.                                                                                    |

## Decisions before dependent work

- Assume a single shop and one verified bot, with existing business IDs preserved. Confirm owner provisioning, registration policy, staff permissions and session lifetime.
- Identify any existing database and owners. Agree on sales recognition, order numbering and migration mappings before publishing metrics.
- Choose the AI provider, Monid endpoint, approved spend limits, retention, consent and staging credentials through secure configuration. Live calls are pending.
- Confirm repository rename timing, domain, host access, registry namespace, backup objectives and required branch checks. Existing remote names still use All-In-One-Management.

No implementation phase has passed its acceptance gate. Update this table with commands, results and remaining issues after each phase.

## Structure update

Moved shop, catalog, dashboard, telegram and health under their Ordexa module names. Updated AppModule imports, test paths, package scripts and the local Compose filename. TypeScript, lint, Nest build and Compose configuration validation passed. Vitest ran one greeting test with eight TODOs and six additional HTTP TODOs. The module moves supply structure only. Feature behavior and database integration remain pending.

## Customer preorder scope

Phase 3 adds the [Orders preorder workflow](BUSINESS_RULES.md#customer-preorders), customer binding, durable replay and owner queue. Phase 4 adds Telegram submission, receipts and personal tracking. Phase 7 verifies competing requests and stock reconciliation. Implementation awaits the database, identity and order foundation.

The module dependency test now runs in Vitest. Two tests passed, with eight unit/integration TODOs and six HTTP TODOs. Type checking, lint and formatting passed.

## Phase 2 · Supabase Server setup

Installed `@supabase/server` 1.10.0 and the project skill. The scoped npm override uses the app's NestJS 12 version for the optional adapter peer, which declares NestJS 10 and 11. Revisit the override when the adapter supports 12. The server and adapter imports, local URL and publishable key checks, npm ci dry run, lint and build passed. Vitest passed two tests with eight TODOs. All six HTTP tests remain TODO. npm reported seven audit findings. The full server secret, handler integration and live authentication verification remain pending.

Added the Supabase and Postgres Best Practices skills and verified both entries in the skill lockfile. Verified the direct connection template in the Git-ignored local environment file. A database password is required before activating `DATABASE_URL` or testing the connection. No tests were rerun for this setup change. The last run recorded eight unit/integration TODOs and six HTTP TODOs.

Installed Prisma CLI and Client 7.10.1 and configured the Supabase pooler templates in `.env.local`. Prisma validation, client generation, TypeScript, build and lint passed. Vitest passed two tests with eight unit/integration TODOs and six HTTP TODOs. Supabase MCP reported OAuth authentication and 28 tools. PostgreSQL authentication and database inspection await credentials. The Prisma install reported ten npm audit findings.

## Transactional catalog, inventory, customer and order slice

Added a reviewed additive migration draft for shop categories, warehouses, per-warehouse balances and durable idempotency results. It assigns existing balances and movements to a per-shop default warehouse, adds movement reversal links, and keeps new tables behind RLS. Catalog endpoints now expose categories and variants; inventory exposes balances, warehouses and movements. Stock adjustments and order transitions run in the existing shop transaction, with guarded nonnegative updates, replay-key hashing and conflict detection. Confirmation allocates across warehouses; cancellation restores the original warehouse movements once.

Customers now have scoped detail, create, update and guarded delete operations, search and stable pagination, plus CSV export with spreadsheet-formula escaping. The live frontend directory uses these APIs, search and export, while the `demo` inventory and orders still use their fixtures. Live order actions now use the backend transition endpoint and idempotency keys.

Verified locally: Prisma validate/generate, backend typecheck/build/lint and eight focused unit tests; frontend bundle, changed-file ESLint and nine focused API/order tests. A later full frontend typecheck is blocked by an unrelated unused `live` variable in the already-modified admin directory page. The full frontend suite also has a pre-existing import-boundary test failure in unrelated admin, marketing, performance and sales-assistant files. No database migration or live provider call was run: the configured live database is unavailable. Before release, inspect the target database, apply the migration to an isolated copy, and test competing confirmations, cancellations and adjustments against PostgreSQL.

## Sales Overview release record

The read-only shop endpoints are GET /api/v1/businesses/{businessId}/sales-overview and its /export path. Both require current management access. The report uses one statement per request with an inclusive Yangon date range. The first endpoint pages by 25 entries ordered by timestamp and ID. Export reads the full filtered history in a fresh snapshot. Concurrent writes can change the next page or export. Refresh before reconciling.

Sales include delivery fees and use the original delivery day. Completed refunds revise the original amount, including any fee override. Returned units reduce variant sales by their cumulative discounted share. Cash uses the dates of digital verification, courier settlement and completed refunds. A courier collection stays separate from settlement. Balances cover delivered orders through the end date. Legacy rows without creators or delivery timestamps trigger an incomplete-history warning. No schema change or historical timestamp rewrite was made.

Local verification used PostgreSQL 17 and synthetic shop sessions. Lint, types, build, generated contract comparison, 80 unit tests, 3 API end-to-end tests and the signed-in stack passed. Prisma found no drift. There are zero uppercase TODO or FIXME markers under src, scripts and test. One pre-existing Telegram checkout test remains it.todo. The pg driver emitted a concurrent-query deprecation warning in the stack.

- A 50,000 MMK delivery at 23:59:59 Yangon on January 31 and a 10,000 refund at midnight gave January 40,000 in sales and zero cash refunds. February showed 10,000 in refunds and 500,000,000 in sales from 10,000 other deliveries. Page two matched export rows 26–50 of 10,001. A local rerun took 30 ms for the page after removing the repeated shop join. This synthetic timing excludes realistic product volume.
- The browser fixture reported 75,000 MMK net across two deliveries. Separate checks deny staff reads and cross-shop exports. No live sessions were used.

### Required before rollout

Use the private staging shop with PILOT_BUSINESS_ID, APP_ENV=staging and MANUAL_ORDERS=true. Match the web pilot switches. Confirm the hosted pool accepts the UTC connection option, the session timezone is UTC and historical rows agree with actual local delivery and refund times. Investigate any prior shifted timestamps separately. Recheck real Clerk owner, manager, staff, revoked access and a second tenant. Exercise network failure and large exports under hosted limits. Record image digests, migration status, restore rehearsal and rollback evidence. Have the owner reconcile a day and month to the order book and courier statements. Keep production closed until those checks pass.

Monitor report latency, failures and mismatches without customer data. If totals diverge, authorization fails or essential actions become unreadable, deny both report routes at ingress and restore the previous compatible web/API images. Preserve order and inventory access. Retest before re-enabling.

## Telegram multi-tenant implementation (2026-12-28)

Implemented platform bot links/health, durable shop routing, staff menu/intake, partial search/custom items, direct order confirmation and Add Product. See [progress tracker](progress-tracker.md#2026-12-28---multi-tenant-telegram-staff-assistant) for checks, zero code/test TODO counts and five rollout gates. This supersedes the historical single-shop Telegram environment assumption.
