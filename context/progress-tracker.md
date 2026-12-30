# Foundation verification · 15 December 2026

Branch feat/admin-foundation. Phase 1 covers module boundaries, admission predicates, identity, grants, settings, businesses, memberships, profiles, audit and status history. No private controllers shipped. GET / and the existing OpenAPI snapshot remain unchanged.

| Check                         | Result                                                                                                                                                                                                                                                                     |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Supabase read-only inventory  | Project URL matched local configuration. PostgreSQL 17.12, no public relations or routines, no Auth users, no Prisma history table and no Supabase migrations. Auth columns needed for bootstrap exist. No remote changes.                                                 |
| Local PostgreSQL 17.12        | Prisma 7.10.1 validation, generation, fresh deploy, second deploy with no pending migrations and empty drift diff passed. First bootstrap trigger check corrected before repeat on fresh database.                                                                         |
| Repeat seeds                  | Two executions produced seven users, one Super Admin, two independent shops and profiles, six memberships, two settings and three audit entries.                                                                                                                           |
| Database checks               | RLS flags on 13 tables, invalid cross-shop actor references, rejected unauthorized grants and last-admin changes, immutable audit, status history and rollback passed. Synthetic Auth upgrade, missing MFA rejection, one-time bootstrap and competing revocations passed. |
| Recovery                      | Stopped the local test cluster, archived its data directory and restored separately on another port. Database assertions and migration status passed. Both local servers stopped.                                                                                          |
| Clean archive on Node 26.13.0 | npm ci, Nest production build, typecheck, lint and npm test passed. Four Vitest tests passed and eight remain TODO. npm run test:e2e discovered six TODOs and ran zero assertions. Regenerated OpenAPI matched the tracked file.                                           |

## Remaining gates

- Verify pooled runtime and direct migration credentials through Prisma on hosted staging. Local configuration lacked both URLs. Recheck grants, RLS as actual client roles, backup, restore and operator permissions there.
- Wire Supabase verification, MFA guards, account and membership lookups, operation permissions and registration DTOs in phase 2. Exercise private routes, revocation, spoofed claims and suspension via HTTP. Phase 3 adds admin use cases and response contracts. No public registration or administrative endpoint is active.
- No legacy application schema was available for upgrade testing. CI on Node 24, Docker image and remote release checks remain unverified. Review npm lifecycle warnings for Prisma engines, esbuild and fsevents before release.

## Shop dashboard · 15 December 2026

Branch feat/shop-dashboard-backend adds the read-only shop dashboard and eight tenant-scoped tables. The dashboard checks a Supabase access token and rechecks the account, shop and membership in the same repeatable-read snapshot as the aggregates. Public registration, login, logout, MFA administration, shop write workflows and frontend integration remain pending.

Local Node 26.13.0 verification passed Prisma generation, deployment over the foundation and on a fresh database, migration diff, existing foundation and synthetic upgrade checks, typecheck, lint, Nest build and OpenAPI regeneration. Vitest passed 9 tests with 8 TODOs. HTTP E2E passed 3 tests with 5 TODOs. The compiled application served GET / and returned 401 for an anonymous dashboard read.

The separate PostgreSQL and HTTP integration suite exercised empty and populated shops, exact MMK, role redaction, cross-shop references, immutable item prices, negative stock, suspensions and bounded results with 10,000 historical orders. Supabase Auth was simulated. Hosted staging credentials, real identity verification, Node 24 CI, real-world latency and deployment remain unverified.

## Administration, profile and employee APIs · 16 December 2026

Added guarded `/api/v1/admin` reads and Super Admin operations for accounts, businesses, grants, audit history, versioned settings and per-business AI request limits. Account/business status changes, admin grants/revocations, and AI limits record durable audit and status history. Platform administration requires the verified Clerk session's recent second-factor claim, and the final active Super Admin cannot be suspended or revoked. AI usage reports bounded job request/failure counts without inventing token or cost data. Business profile reads/writes are member/owner scoped and audited. Owner-only employee routes list members, synchronize supported role changes through Clerk, and manage local membership suspension with business audit entries.

`npm run typecheck`, targeted Oxlint, `nest build`, and 24 focused Vitest tests passed. The focused set includes admin persistence mapping, quota/audit behavior, Clerk adapter, workspace sync and employee role/audit behavior. The backend module-boundary test still reports the existing `inventory` index/controller import cycle. OpenAPI snapshots and authenticated PostgreSQL/Clerk HTTP tests remain pending; no live provider verification was performed.

## Marketing, AI usage, Telegram and performance foundation · 16 December 2026

Added an additive RLS-enabled migration for fail-closed monthly AI request quotas, durable job records and lifecycle operations, dated marketing evidence, saved draft plans, secret-free Telegram configuration and receipt-only webhook storage, plus tenant-scoped performance snapshots. Authenticated endpoints now read/save draft plans, expose Telegram configuration without secrets, accept webhook receipts only with the configured shared secret, and return imported performance snapshots or an explicit unavailable status. The performance API always marks data `not_verified`; no provider calls, source collectors, job worker, Telegram processing, admin quota controls or live credential checks were added.

Prisma schema validation/generation, backend typecheck, Nest build and Oxlint passed. Eleven focused backend unit tests passed. OpenAPI generation was updated for the additive routes. The boundary test still reports the existing `inventory` index/controller cycle in the concurrently modified workspace. No migration was applied to a database. Telegram credentials remain blank in `.env.example`.

## Remaining gates

- Review and apply the additive migration only after checking the actual target schema and RLS/runtime-role behavior. Exercise the new authenticated APIs against isolated PostgreSQL, including simultaneous quota reservations and cross-business denial.
- Add platform-admin quota controls, a durable worker and output/evidence persistence before enabling AI use. Decide request/retention policy and validate source provenance.
- Configure and verify Telegram bot ownership/webhook registration before processing customer updates. Current webhook receipts do not retain payloads or create conversations/orders.
- Add a provider import/sync flow and verify it before representing imported performance metrics as provider-backed. Current route returns no data until snapshots are imported and always marks values unverified.

## 2026-12-22 — Stack verification

Local checks passed for type checking, lint, build, 51 Vitest cases, 3 HTTP cases, seeded foundation with zero Prisma drift, upgrade, 10,000-order dashboard and the new PostgreSQL suite with Chrome. Ten previous TODO-only files are consolidated in the database suite. One Telegram checkout TODO remains. The webhook accepts receipts only. A pg concurrent-query deprecation warning remains.

Verified the new organization ID field and admin trigger context against five migrations. The session, health and previously published workspace routes are documented in OpenAPI. Full CRUD and admin contract coverage remains incomplete. Live Clerk and hosted Supabase runtime-role verification remain pending. No production changes.

## 2026-12-22 — Hosted integration preparation

64 Vitest cases, 3 HTTP cases, lint, typecheck, build and the local PostgreSQL/Chrome stack passed. One Telegram checkout TODO remains. The API now validates Clerk settings on startup. Local development scripts load ignored .env.local. Marketing and Telegram roles follow AUTHORIZATION.md. Simultaneous first-month requests now create one period and enforce the last available AI quota slot. A local provider failure was simulated without external calls.

The hosted preflight reported BLOCKED for configuration, Clerk access, migration history and runtime permissions. The read-only queries were exercised against local PostgreSQL and rejected the elevated test role as intended. Both MCP login attempts failed during OAuth discovery. No remote schema, account or deployment was changed.

## 2026-12-23 — Hosted development verification

Clerk and Supabase MCP connected. The empty development database received five application migrations and one trigger search path migration through Prisma. The initial foundation attempt lacked database CREATE and rolled back. Verified no application tables remained, resolved that attempt, deployed and revoked temporary CREATE. The hosted check passed migration checksums, Clerk access and runtime restrictions. All 32 application tables and Prisma history have RLS. Both direct anon and authenticated product reads returned SQLSTATE 42501.

The Chrome permission matrix passed all 36 results using development Clerk sessions and local Nest against Supabase. A fresh test admin ticket required a second factor and verified TOTP before admin access. Supabase confirmed two shops, five memberships and one development platform admin. A delivered two-unit order matched its customer, 50,000 MMK total, stock delta of -2 and eight remaining units.

Passed 64 backend tests, lint, typecheck and build. Supabase flags policy-free RLS by design since only Nest accesses these tables. Review unindexed foreign keys and unused indexes against representative traffic. Development only. No production deployment, backup restoration test or production identity verification.

## 2026-12-23 — Core release rehearsal

Passed 66 unit tests, three HTTP tests, PostgreSQL integration, typecheck, lint, build, Compose validation and image build. Telegram checkout remains an excluded TODO. The PostgreSQL 17 CI rehearsal passed duplicate seed, foundation, zero drift, 10,000-order dashboard and upgrade tests including competing revocations. Local stack checks covered concurrent stock claims, duplicate commands, rollback, shop isolation and protected administrator changes.

The running API container returned healthy database readiness, allowed the configured origin and omitted CORS approval for a foreign origin. The proxy served deep links and returned 429 above a reduced test rate. Hosted Clerk and Supabase tests confirmed admin MFA, profile writes, four suspension and activation audit updates, membership role changes and cross-shop denial. The dedicated fixtures were returned to active status.

A public-schema age-encrypted export restored into an isolated PostgreSQL 17 container. The second snapshot matched all 33 table counts, six applied migration checksums, 98 constraints, RLS coverage, runtime reads and anonymous denial. The first snapshot preceded creation of the recovery shop. This is a local rehearsal. Provider retention, point-in-time recovery and off-site recovery remain unverified. The hosted orders plan used the business and creation-date index. There is insufficient traffic to justify changing the remaining foreign-key indexes. A pg deprecation warning still originates in the Prisma transaction adapter. Recheck it before upgrading pg.

The new operations document request schemas, authentication and command headers. Response schemas still need domain-level typing. No production changes or external alert configuration.

## 2026-12-27 — Seven-day shop trial

New shops created when a verified Clerk organization owner syncs receive a server-recorded seven-day trial. The API guard denies business-scoped requests at expiry, while session sync continues to return the expiry so the frontend can show the renewal screen. Added the nullable dates with an additive migration, regenerated Prisma Client and the backend OpenAPI artifact. No tests or local database migration were run. Renewal and payment processing remain manual; production Clerk signup configuration is not available in this workspace.

## 2026-12-27 — Access guard and employee invitations

The session guard now rejects malformed or ambiguous business route parameters before tenant lookup. Trial date helpers live in the common layer so the auth guard does not create an auth-to-memberships dependency cycle.

Owner-only employee invitation endpoints create, list and revoke Clerk organization invitations. Pending invites are duplicate-checked by normalized email; invite/revoke actions write business audit events. Acceptance stays with Clerk and the existing authenticated sync creates the local membership. Published the request/response operations in OpenAPI and synchronized the frontend generated schema.

Verified backend lint, typecheck, 108 Vitest tests and Nest build. Frontend lint, format check, typecheck, 102 Vitest tests and production build passed. Real Clerk invite email, acceptance and revocation were not exercised. The workspace currently has no Ordexa production or staging Clerk instance.

## 2026-12-26 — Telegram OrderIntakePort wiring

Replaced the stub intake with an Orders-owned `OrderIntakeAdapter` behind `ORDER_INTAKE_PORT`. `TelegramConfigService.receiveWebhook` claims the `telegram_webhook_receipts` row first, anchors idempotency to `telegram:<receipt-uuid>`, and runs confirmation, history/event and Inventory deduction in one transaction. Catalog variant IDs and SKUs resolve inside that transaction; custom items and unconfirmed messages stay rejected. `TELEGRAM_DIAGNOSTIC_ECHO` stays off by default and the webhook secret header check is unchanged.

Checks: `npm run typecheck`, `npm run lint`, `npm run build`, `npm test` (28 files, 98 passed), `npm run test:e2e` (3 passed, 1 skipped, 1 todo) and `test/integration/boundaries.spec.ts` passed. The rerun of `npm run lint` reports two array-sort comparator warnings in `test/integration/stack.ts`. Live local PostgreSQL verification with the secret header returned `202 {"data":{"received":true,"duplicate":false,"processed":true,"orderId":"..."}}`, duplicate redelivery returned `duplicate:true, processed:true` with the same order, `/start` and missing `CONFIRM` stayed `processed:false`, and insufficient stock kept the receipt with `processed:false` and no stock/order writes. Inventory went 10 → 8 with one `-2` `Order confirmed` movement. All temporary fixture rows were removed and append-only triggers re-enabled. Uppercase TODO comments in `src/` and `test/`: 0; one `it.todo` remains in `test/e2e/sales-assistant.e2e-spec.ts`.

Remaining issues: no schema changes, so custom catalog-free items (`OrderItem.variantId` is required), a dedicated bot/system actor FK, and a stored `TELEGRAM` order channel are still open; intake attributes system actions to an active OWNER/MANAGER member. Telegram sender-to-owner linking, persistent per-sender cart/confirmation state, status notifications and actual Telegram webhook registration (bot currently has `url: ""`) are not implemented. No production changes or hosted database changes.

## 2026-12-27 — Production roadmap status

| Roadmap phase | Local implementation status | Remaining gate |
|---|---|---|
| 1 · Access and demo removal | Production access gates are in the frontend; backend session, membership and trial enforcement remain active. | Verify production Clerk configuration and real account recovery/session behavior. |
| 2 · Shop setup and authorization | Business identity profile, tenant-scoped member roles, owner-only Clerk invitations and an audited shop settings workflow now cover payment methods, delivery enablement/fee, default warehouse and order prefix. New orders honor allowed payment methods and the prefix. | Verify provider invitation lifecycle in staging; owner and employee settings behavior still needs hosted acceptance. |
| 3 · API and real data | OpenAPI invitation contract is synchronized; local contract, API and database coverage exists. | Complete hosted authenticated workflow verification and remaining response-contract typing. |
| 4–6 · Operations, finance and reporting | Product, stock, customer, order, payment/refund and reporting services are present with transactional and local database coverage. | Real merchant reconciliation and hosted provider/data verification are not complete. |
| 7 · UI and responsive behavior | Frontend local bilingual viewport coverage is recorded in its tracker. | Physical-device, zoom and print validation remain pending. |
| 8 · Security | Tenant guards, role checks, request validation, security headers, CORS restrictions, audit events and local PostgreSQL RLS denial checks are implemented/documented. | Verify production MFA, runtime database role, provider configuration, vulnerability posture and hosted tenant isolation. |
| 9 · Hosted staging | Compose images, deployment workflow and hosted development integration have been exercised historically. | Current staging domain and release deployment are not verified; no production Clerk/Supabase credentials are present. |
| 10 · Production QA | Unit, HTTP, PostgreSQL concurrency, rollback and recovery scenarios are documented above. | Hosted end-to-end and load acceptance targets remain open. |
| 11 · Monitoring and recovery | A local encrypted export/restore rehearsal is documented above; health and telemetry wiring exist. | Nest Observe is not linked; provider backup retention/PITR, off-site backup alerts and production restore rehearsal are unverified. |
| 12 · Production and pilot | No production database migration or deployment is recorded. | Requires real provider/hosting configuration, owner shop data setup, monitored deployment and the seven-day owner pilot. |

Current local checks for the invitation and authorization changes: lint, typecheck, 108 Vitest tests and Nest build passed. Frontend checks passed with 104 Vitest tests and a 783.64 kB main chunk warning. These are local results, not hosted or production acceptance.

## 2026-12-27 — Shop operations settings

Added owner-only audited settings persistence on the existing business profile JSON record, with tenant validation for default warehouse selection. Supported payment methods and delivery enablement are enforced when creating manual and Telegram orders; configured prefixes are used in new order numbers. The frontend settings page is bilingual, saves the selected methods, delivery fee, warehouse and prefix, and uses the saved fee/payment options for new manual orders. MMK and Asia/Yangon remain fixed; display language stays a per-user preference.

Checks: backend lint, typecheck and 112 Vitest tests passed. Frontend format check, typecheck, lint, 106 Vitest tests and production build passed. Frontend and backend OpenAPI contracts match. Hosted settings, role and order flows remain unverified.

## 2026-12-27 — Nest watch startup

The Nest CLI watch runner was spawning `dist/main` even though TypeScript emits `dist/main.js`. Set the CLI entry file to `main.js` and corrected `start:prod`. Runtime startup also exposed that AdminModule could resolve SessionAuthGuard but not its PrismaService dependency; AuthModule now re-exports PrismaModule. `PORT=0 npm run start:dev` compiled, initialized all modules, mapped routes and reached successful Nest application startup. The process was stopped after verification. No hosted service was changed.

## 2026-12-27 — Local PostgreSQL and release checks

Started a separate PostgreSQL 17 Compose project on `127.0.0.1:5433` because port 5432 was already occupied. Applied all 11 migrations to its fresh local volume. The ignored `.env.local` now selects this local database; the ordinary `npm run start:dev` command started Nest successfully and `/health/ready` returned HTTP 200 with the database check `ok`. No hosted database was changed or copied.

Current local checks: lint, typecheck, 112 Vitest tests, 3 HTTP tests passed (1 skipped file and 1 TODO remain), Nest build, generated OpenAPI drift check, and `git diff --check`. The analytics HTTP fixture now supplies the authorized business row required by the current tenant guard. Backend production dependency audit found zero known vulnerabilities.

Production gates remain open: only the Ordexa development Clerk instance is connected, no Ordexa production Clerk instance or hosted staging domain is configured, and hosted tenant/workflow verification, provider backup/PITR, external alert delivery, rollback, and the owner pilot have no current evidence. The connected development provider still has public signup and does not require MFA; it is not a production configuration.

## 2026-12-27 — Local release image rehearsal

`bash -n` passed for staging release, recovery, and monitoring scripts; the staging reconciliation test and mocked pilot rollback/release rehearsal passed. Built the backend runtime, migration, and customer-expansion images plus the frontend pilot image locally. Prisma's initial Docker build warned that OpenSSL was not detected; the backend build stage now installs OpenSSL before Prisma generation. Rebuilt without that warning. In an isolated local Docker stack, backend readiness and frontend `/health` returned 200, a workspace deep link returned the SPA, and the proxied anonymous `/api/v1/auth/me` returned 401. Temporary smoke containers were stopped; local app and Postgres remain running.

These are local image and release-script checks. Deployment is still blocked: GitHub CLI is not authenticated here, so the GitHub Actions staging environment, host/domain, and SSH deploy settings cannot be verified. The Clerk app available to this workspace has only a development instance. No production or hosted database was changed. Hosted backup/PITR, external alerts, rollback, load acceptance, and the owner pilot remain unverified.

## 2026-12-27 — Render service blueprint

Added `render.yaml` with independent staging and production Docker services, readiness probes, disabled automatic deployment, and secret-store prompts for each environment's Clerk, database, authorized-origin and pilot-shop values. Documented the backup and controlled migration gates. The blueprint was not applied to Render; service URLs, provider environment values, hosted database recovery, production Clerk, alerting, rollback and pilot acceptance remain unverified.

## 2026-12-27 � Docker build setup

Retained Node 24 and the runtime, migration and customer-expansion images. Split dependency installation from application compilation for caching, named the runtime target, and included CA certificates/OpenSSL in the runtime base. Added image liveness probing and Compose init support while preserving the existing Telegram environment edits. Expanded build-context exclusions and documented build/run commands and separate migration handling in DEPLOYMENT.md.

Checks: `npm.cmd run build` passed (Prisma generation and Nest compilation); `docker compose config --quiet` passed; `git diff --check` passed. A case-insensitive scan under src, scripts and test, excluding generated code, found zero TODO/FIXME or `.skip(` markers. No tests were added or run for this container-only change.

Remaining issues: Docker CLI is installed, but the Docker Desktop Linux engine pipe is unavailable, including outside the sandbox. Image builds, container startup, health probes and shutdown remain unverified in this session. Start Docker Desktop in Linux-container mode and run the documented build commands. No migrations or deployment were performed.

## 2026-12-27 � Local teammate backend/database startup

Clarified that the goal is running this checkout locally, rather than sharing a remote database. Installed the missing WSL component and started Docker Desktop's Linux engine. Added POSTGRES_PORT configuration to Compose; the ignored local .env uses port 5433 because a separate native PostgreSQL already occupies 5432. Preserved that service. Created the new odexabackend_shop-data Docker volume, verified zero public tables, then applied all 12 existing migrations successfully. No teammate data was imported. Created the missing ignored .env.local placeholder needed by the existing start script.

Checks: Compose configuration validation and git diff --check passed; database container is healthy on 127.0.0.1:5433; migration history contains 12 successful entries. npm.cmd run start:dev built successfully and remains running on port 3000. GET /health/live and /health/ready returned 200 (database check ok); anonymous GET /api/v1/auth/me returned 401. No unit tests were rerun for this local setup; the previous scan found zero TODO/FIXME or .skip( markers under src, scripts and test excluding generated code.

Remaining issues: actual Clerk frontend sign-in and business workflows were not exercised. The database contains schema only, not the teammate's records. Docker Desktop must remain running; use docker compose up -d db and npm.cmd run start:dev for later sessions. Runtime-image verification from the earlier container change remains separate and unverified.

## 2026-12-27 � Local Clerk credential check

Verified the effective backend CLERK_SECRET_KEY against Clerk's official GET /v1/jwks endpoint without printing the credential or retrieving customer records. Clerk returned HTTP 401 with clerk_key_invalid. The earlier startup check verified only the sk_test_ prefix, not provider acceptance. No authentication code or credentials were changed.

Remaining blocker: replace the ignored .env secret with a valid development secret from the same Clerk application/instance as the frontend publishable key, then restart the backend and retry frontend sign-in/auth sync. A valid replacement is not available to this session. No tests were rerun; TODO counts are unchanged from the preceding local setup record.

## 2026-12-27 — CI RLS fixture count

Updated the foundation integration check from 34 to 36 public RLS-enabled tables. Migration `20261230000000_telegram_drafts` adds `telegram_sellers` and `telegram_drafts`, both with RLS enabled; no schema or migration changes were needed.

Checks: `npm.cmd run build` and `git diff --check` passed; the case-insensitive TODO/FIXME/`.skip(` scan under `src`, `scripts` and `test` (excluding generated code) found zero markers. The database integration test was not run locally because no isolated `.env.test.local` target is configured and the Docker Desktop Linux engine is unavailable; the existing native PostgreSQL was not used. [PR CI run 76](https://github.com/kyaw-hlaing-soe-dev/Ordexa-Backend/actions/runs/52074870469) passed, including the database integration job.

Remaining issue: local execution against a disposable PostgreSQL test database remains unavailable; no issue remains with the CI assertion.

## 2026-12-27 ? Guided Telegram checkout

Implemented durable paired-chat name/phone/items/optional-address intake, inline review/edit/cancel, catalog SKU and unambiguous-name matching, session-based idempotency and direct confirmed order creation through Orders. Receipts, session clearing, order/history and inventory writes share the transaction. Backend-only credentials, existing webhook verification and development polling are preserved; browser token installation is disabled. No schema migration or frontend changes. See [flow and rollout notes](TELEGRAM_INTAKE.md).

Checks: typecheck and Nest build with Prisma generation passed. Backend Vitest: 118 tests in 33 files passed with `npm.cmd test -- --exclude ".tmp/**"`. The unfiltered command also passed those tests but failed nine unrelated Playwright suites in the pre-existing `.tmp/ordexa-frontend` checkout because `@playwright/test` is unavailable. HTTP/polling suite: 5 tests in 2 files passed after replacing the obsolete grouping-keyboard assertion. OpenAPI generation passed; the webhook description and `processed` response schema reflect guided intake. TODO/FIXME/skip marker count under src, scripts and test excluding generated code: 0. No new pending tests.

Remaining checks: live Telegram webhook registration with callback updates, real polling/inline-button UAT, isolated PostgreSQL concurrent confirms and rollback, and a final deployed bootstrap. Unit fixtures verify session replay/failure retention and the shared transaction argument, not live database locking. Existing seller pairing is still required. Reply delivery remains best effort without an outbox; expired-session data is purged lazily. No deployment or live orders were created.

Final checks on 2026-12-27: `npm.cmd run typecheck`, `npm.cmd run build`, `npm.cmd run lint`, OpenAPI generation and `git diff --check` passed. Focused unit tests passed (15 tests across 2 files); `npm.cmd run test:e2e -- test/e2e/sales-assistant.e2e-spec.ts` passed (2 tests). Live Telegram and isolated PostgreSQL checks remain outstanding as listed above.

## 2026-12-28 - Multi-tenant Telegram staff assistant

Branch: feat/telegram-multitenant. No new dependencies, provider credentials or live data changes.

Phase 1 - routing/access: added persistent chat-to-shop routing, scoped menus, shared platform bot configuration/link/health, current member checks, single-use pairing compatibility and global receipt deduplication. Verified via routing/session tests and authenticated HTTP tests (unauthenticated and cross-shop denials, staff reads, owner-only writes, webhook secret). TODO/FIXME markers: 0. Remaining: live membership revocation and concurrent PostgreSQL delivery verification.

Phase 2 - flows/transactions: menu-only start, partial catalog search with buttons, custom lines, direct confirmed intake, product creation/opening stock, recent order status, stale-menu rejection and durable reply replay. Custom refund lines use immutable order-item IDs; Inventory owns all stock writes. Final npm test: 34 files, 128 tests passed; no skipped or TODO tests. Initial npm test also discovered nine unrelated Playwright suites under .tmp/ordexa-frontend; Vitest discovery was corrected to src/ and test/. A shared-menu mutation caught during testing was fixed by cloning the response before adding tenant callback scope. Remaining: real database rollback/concurrency and consumer validation for custom lines.

Phase 3 - contracts/deployment: exact routes/DTOs and configuration response shapes in TELEGRAM_INTAKE.md; generated contracts/openapi.json updated. npm run typecheck, npm run build (including Prisma generate), npm run lint and npm run test:e2e passed; e2e/HTTP transport suite: 3 files, 9 tests, zero skipped/TODO. git diff --check passed. Uppercase TODO/FIXME and it.todo/test.todo scan under src/scripts/test (excluding generated sources) returned zero matches. OpenAPI generation passed outside the sandbox after tsx's sandboxed OS-user lookup failed. Observe is already linked; no keys were read or changed.

Deployment remains gated on five items: (1) inspect/backup/rehearse and apply migration 20261228000000_telegram_chat_routing; (2) PostgreSQL concurrency, rollback and tenant-isolation verification; (3) live HTTPS webhook registration/delivery and local polling smoke test; (4) agree and implement saved-reply/session retention maintenance; (5) verify custom-item rendering/refund keys against the consuming web UI. The loopback-only, read-only catalog inspection failed because the configured database was unavailable. No migration, reset, provider registration, production deployment or remote PR publication was performed. Backend mocked tests do not establish these live properties.

## Local retirement and architecture pass

Baseline a0170c4 had 128 unit tests. Paired backend 84459d6 and frontend 77cc2b9 passed local checkout with a simulated identity and Telegram transport. The updated suite has 125 backend unit tests and 9 HTTP tests after retiring old feature tests and adding payment and refund coverage. Type checks, lint, build and changed TypeScript formatting passed. Tracked source TODO count was zero. See [recovery](RETIREMENT.md). The local pg client still warns about concurrent queries on one connection. Treat single-run timings as diagnostics.
