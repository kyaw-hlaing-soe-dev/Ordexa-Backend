# Verification strategy

The current npm test command runs Vitest unit and integration files. npm run test:e2e uses vitest.config.e2e.ts. See the [audit](AUDIT.md) for executed counts. Preserve the greeting regression while moving to the requested Jest and Supertest coverage. Track TODO and skipped cases separately.

| Layer                  | Required scenarios                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Unit                   | DTO validation, authorization policy, all legal and illegal transitions, exact MMK totals, duplicate variants, stock reasons and malformed AI output                                                                                                                                                                                                               |
| PostgreSQL integration | Run reviewed migrations against isolated fresh and upgrade fixtures. Assert rollback on the last unavailable item, two confirmations competing for the last unit, same-key replay, conflicting key reuse, concurrent cancel and pack, unique reversal and unchanged terminal orders. Use separate connections and inspect balances, history, movements and outbox. |
| HTTP                   | Login, revocation, expiry, CSRF, invalid and cross-shop IDs, role denial, product validation, safe errors, correlation IDs, pagination and runtime contract matching                                                                                                                                                                                               |
| Telegram               | Invalid secret, duplicate update, duplicate checkout under different updates, customer-only tracking, rate limits, handover and delivery failure after commit                                                                                                                                                                                                      |
| Analyst and Planner    | Mock Monid, AI and storage. Exercise timeouts, rate limits, malicious instructions, absent transcripts, unsupported evidence, budget overflow, seven local days and owner review.                                                                                                                                                                                  |
| Release                | Clean installs, production builds, startup with missing secrets, health, shutdown, migration failure, rollback and isolated backup restore                                                                                                                                                                                                                         |

Use deterministic provider fakes in CI. Reserve approved live checks for staging. Keep secrets and customer data out of fixtures and traces.

## Preorder regression cases

Verify disabled, archived and in-stock variants, invalid quantities, stale prices and renewed consent. Two distinct customers must never read each other's requests. Replay one Telegram update and two updates for the same checkout. Race two conversions and a cancellation on separate connections. Assert at most one NEW order, an accurate terminal state, zero stock movement before confirmation, rollback after an injected link failure and safe notification retries

## Foundation fixtures

Use the two PostgreSQL 17 jobs in .github/workflows/ci.yml as the reproducible sequence. Export APP_ENV=test and identical DIRECT_URL and DATABASE_URL for each separate disposable database on 127.0.0.1. Use a dedicated owner role.

1. On empty ordexa_test run Prisma migrate deploy, db seed twice and npm run test:database. Check migration replay and diff. The script expects exactly the demo records and checks rejected writes, audit rollback and RLS flags.
2. On empty ordexa_upgrade run npm run test:upgrade once. It creates a synthetic auth schema before migration, exercises operator bootstrap and races two revocations. It leaves the fixture for inspection. Never run against a linked project.

The upgrade fixture represents the repository baseline with no previous application migrations. Repeat against an approved clone for any legacy application data. Policy tests operate on trusted inputs. HTTP verification awaits route integration.

## Local end-to-end checks

Create a disposable, empty PostgreSQL database named `ordexa_stack` on 127.0.0.1. Set APP_ENV and NODE_ENV to test and point DATABASE_URL and DIRECT_URL at this database without query parameters. Run `npx prisma migrate deploy` and `npm run test:stack`. CI runs this separately from the foundation, upgrade and dashboard databases. Each run adds isolated fictional shops and keeps their history for inspection.

The suite runs Nest controllers, guards, services, Prisma and SQL triggers. Only the Clerk identity boundary is replaced. It covers authenticated synchronization, role restrictions, other-shop denial, customer CRUD and CSV, inventory movements, checkout replay, order transitions and rollback, dashboard redaction, marketing drafts, Telegram delivery deduplication, MFA checks, administrator actions, limits and settings.

To include the Chrome checks with the sibling frontend installed, run the following from the backend repository with those same test variables.

```sh
ORDEXA_BROWSER_TEST="$PWD/../all-in-one-management-frontend/tests/stack/local.mjs" npm run test:stack
```

This starts a loopback API and Vite on 127.0.0.1 port 5195. The browser receives ephemeral owner and administrator identities. Test-only identity injection is confined to the test modules. Run separately with development Clerk accounts before release.

## Development Supabase preflight

Run `npm run check:hosted` with APP_ENV=development, CLERK_SECRET_KEY, CLERK_AUTHORIZED_PARTIES, SUPABASE_URL, DATABASE_URL and DIRECT_URL. Keep secrets outside Git. The script accepts the standard Supabase direct hostname or a Supavisor pooler username ending in the project reference. Use sslmode=verify-full and configure trusted CA certificates. Keep migration credentials out of the deployed API process.

The check reads Clerk user count without printing it, verifies successful Prisma migration checksums and inspects table privileges with the runtime connection. It expects the restricted privileged backend role described in DEPLOYMENT.md and rejects superusers, schema creators and table owners. It never migrates a project or proves a browser session. Verify the target and backups separately before deployment.

### Hosted role checks

Run the hosted check in a separate operator process. The development API reads DATABASE_URL from its ignored local environment file. Supply DIRECT_URL only to Prisma and the operator check. Both connections require verified TLS. If using a separate operator file, run the following from the backend checkout, substituting its private path.

```sh
node --env-file="$HOME/.config/ordexa-dev/migration.env" --env-file=.env.local --env-file=.env --import tsx scripts/check-hosted.ts
```

The API role bypasses RLS to run tenant-scoped Nest queries, so never expose this connection to the browser. The preflight rejects runtime database or public schema creation, access to Prisma history, and direct application table grants to anon or authenticated. Repeat the browser authorization matrix to test the application boundary. New application tables need explicit runtime grants, RLS and a client privilege review before deployment.
