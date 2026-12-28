# Ordexa backend audit

Reviewed on 12 December 2026 at `73de775` against frontend `06cd157`. Both repositories started clean on main. [Tasks](TASKS.md) tracks proposed implementation.

## Runtime and persistence

NestFactory starts the Express application with Observe instrumentation. AppModule imports nine feature modules. The only implemented controller serves the starter greeting at GET /. The versioned API, health handler, authenticated routes, bot, data access and AI integrations are pending. A scan found 113 source files marked as scaffolds, including order transitions, session guard and webhook handling. Module names describe intent.

Prisma declares a client generator and PostgreSQL datasource. The migration directory contains a keeper file, seed files are scaffolds and the manifest lacks Prisma. Local configuration had no database URL and Docker was unavailable. The contents of any existing database are unknown. [Database inspection](DATABASE_DESIGN.md) is a prerequisite for concrete schema changes.

## Disposition

| Decision | Evidence and next action                                                                                                                                                                                                                                      |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| KEEP     | NestJS 12 ESM bootstrap, TypeScript, npm lock, module entry points, Supertest dependency, starter route regression test, CI scaffolding and non-root multi-stage runtime. Preserve GET / while clients are inventoried.                                       |
| REFACTOR | Harden main.ts and config, review Observe redaction, turn module shells into tested use cases, add health checks, shutdown hooks and explicit service exports. Strict mode currently exempts property initialization.                                         |
| MOVE     | Map shop to business-profile, catalog to products, dashboard to analytics, Telegram conversations to sales-assistant and health into modules. Keep transport clients in infrastructure. Move one responsibility per reviewed change.                          |
| REPLACE  | Replace the literal JSON generator with Swagger derived from runtime DTOs. Replace empty policies, repositories and TODO tests with exercised implementations. Introduce requested Jest and ESLint checks with parity tests before retiring Vitest or Oxlint. |
| REMOVE   | Retire obsolete README links and starter deployment guidance. Review unused scaffolds, the stale test/ script path and Mau deployment tooling before any code or dependency removal.                                                                          |
| CREATE   | Users and JWT sessions, customer ownership, PostgreSQL migrations, transactional shop workflows, grammY, one AI provider port, Monid, Cloudinary, three bounded AI features and production delivery.                                                          |

## Risk register

| Priority | Observation                                                                                                                                                                                                        | Gate                                                                                                                                                                    |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0       | No enforced auth, authorization, input validation, throttling, request IDs, redaction or webhook verification. The example Compose password has a development fallback.                                            | Fail closed on invalid configuration. Restrict origins, apply headers, authorize every record and verify sanitized errors and telemetry before connecting private data. |
| P0       | Order, stock and event files contain no transactional logic.                                                                                                                                                       | Exercise competing connections, duplicate updates and rollback against isolated PostgreSQL.                                                                             |
| P0       | Frontend expects six paths under /api/v1. Backend exports a static one-path document.                                                                                                                              | Verify runtime DTOs against both clients and preserve existing responses during adoption.                                                                               |
| P1       | Backend api and frontend backend upstream use different Docker networks and names. No production Compose, release lock, migration job, restore rehearsal or automatic recovery.                                    | Rehearse the [deployment plan](DEPLOYMENT.md) in staging.                                                                                                               |
| P1       | npm lock audit reported seven affected packages, two high, one moderate and four low. The two high findings involve tmp and undici via development tooling under @nestjs/mau. Production-only audit reported zero. | Evaluate compatible patches, inspect Mau usage and rerun both audits. Review major changes separately.                                                                  |

## Verification

With installed dependencies and Node 26.13.0, npm run lint, TypeScript no-emit and npm run build passed. CI targets Node 24. The only passing Vitest test checks the starter greeting. Eight unit/integration TODOs and six HTTP TODOs executed zero business assertions. A static scan of 140 source TS files resolved 24 local edges with zero cycles. This excludes runtime Nest injection and computed imports. CI has no module dependency gate. Docker image, live database, provider calls, remote branch rules and deployment remain unverified.

## 2026-12-26 update — Telegram intake adapter

Current checks, TODO counts and remaining issues for the Orders-owned `ORDER_INTAKE_PORT` adapter and webhook processing are recorded in [progress-tracker](progress-tracker.md#2026-12-26--telegram-orderintakeport-wiring). Verified `npm run typecheck`, `npm run lint`, `npm run build`, 98 Vitest tests and 3 passing HTTP tests, plus a live local PostgreSQL webhook delivery showing `processed: true`, one `CONFIRMED` order and one `-2` stock movement; temporary fixture rows were removed. Remaining unverified items are real Telegram webhook registration, sender-to-owner authorization, custom catalog-free items, a dedicated bot actor, status notifications and production/hosted database checks.

## 2026-12-28 update - multi-tenant Telegram

Local implementation and verification are recorded in [progress tracker](progress-tracker.md#2026-12-28---multi-tenant-telegram-staff-assistant). Typecheck/build/lint, 128 unit/integration tests and 9 HTTP/transport tests pass. Migration and live provider/database gates remain open; see [Telegram contract and deployment notes](TELEGRAM_INTAKE.md).
