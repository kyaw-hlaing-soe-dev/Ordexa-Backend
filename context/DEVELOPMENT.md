# Backend development

Use Node 24 (pinned in `.nvmrc`) to match CI and the npm lockfile. Run from this repository. The dev scripts build once before starting watch mode, then preserve `dist` during watch rebuilds. This keeps the Nest watcher from launching a child while its entry file has been removed.

```sh
npm ci
cp -n .env.example .env
docker compose up -d db
npm run start:dev
```

Use local-only credentials. The API listens on port 3000 by default. `GET /health/live` reports process liveness, while `GET /health/ready` also checks PostgreSQL. Nest requires a valid `DATABASE_URL` during startup. Local containers are described in [deployment](DEPLOYMENT.md). Inspect any existing data before migration work.

Authenticated API requests require server-side `CLERK_SECRET_KEY` and a comma-separated `CLERK_AUTHORIZED_PARTIES` allowlist. Keep them out of source control and client bundles. The focused Clerk verification tests use mocks and need no live Clerk or Supabase credentials; authenticated requests remain unavailable until real deployment configuration is supplied.

When a verified Clerk organization owner first syncs, the backend provisions the shop and records a seven-day trial. Business-scoped API requests are denied after `trial_ends_at`; existing shops with no trial end date remain available. Trial renewal is manual until billing is implemented. Apply the additive `businesses.trial_started_at` and `businesses.trial_ends_at` migration before trying a new owner signup locally.

For Supabase, set `DATABASE_URL` to the transaction-mode pooler on port 6543 and `DIRECT_URL` to the session-mode pooler on port 5432 in the ignored `.env.local`. Percent-encode the password in both URLs. Prisma CLI prefers `DIRECT_URL` and falls back to `DATABASE_URL` for local PostgreSQL. Exported environment variables take precedence over `.env.local`, which takes precedence over `.env`. Run `npx prisma validate` to validate the schema and `npx prisma generate` to regenerate the client after schema changes.

Live database credentials are not configured in this checkout: the ignored `.env` and `.env.local` do not set `DATABASE_URL` or `DIRECT_URL`, and `SUPABASE_SECRET_KEY` is unset. `.env.example` only contains the loopback Compose sample. Schema validation and client generation work offline, but live migrations, database integration checks, and live readiness have not been verified. Obtain the actual values from the authorized project owner and supply them through ignored local configuration or the deployment secret store; do not use sample values for a live project.

```sh
npm run lint
npx --no-install tsc --noEmit --incremental false
npm test
npm run test:e2e
npm run build
node --import tsx scripts/generate-openapi.ts
git diff --exit-code -- contracts/openapi.json
```

The generator currently writes a fixed greeting document. Review [compatibility](API_SPEC.md) before replacing it. See [testing](TESTING.md) for pending coverage and [GitHub Flow](GIT_WORKFLOW.md) for review.

## Environment selection

### Docker database on a computer with PostgreSQL installed

If port 5432 is occupied, set `POSTGRES_PORT=5433` in the ignored `.env` and use `DATABASE_URL=postgresql://shop:shop_dev@localhost:5433/shop` with the local example password (or match your configured `POSTGRES_PASSWORD`). Start only the database with `docker compose up -d db`, check it with `docker compose ps db`, then start the backend with `npm run start:dev`. On Windows PowerShell with script execution disabled, use `npm.cmd` instead of `npm`.

This database is local to your computer; it does not copy your teammate's records. Apply the repository's migrations to a verified empty local database before using business endpoints. Existing data requires inspection first. Clerk authentication uses the server-side development key and exact frontend origins from the ignored environment configuration.

| APP_ENV    | Configuration                                                      | Purpose                                           |
| ---------- | ------------------------------------------------------------------ | ------------------------------------------------- |
| local      | Export variables or use ignored .env.local and .env for Prisma CLI | Disposable loopback ordexa_dev                    |
| test       | Export variables or use .env.test.local for Prisma CLI             | Dedicated ordexa_test and ordexa_upgrade fixtures |
| staging    | Inject platform secrets, separate Supabase project                 | Migration and recovery rehearsal                  |
| production | Inject platform secrets, separate Supabase project                 | Locked release job only                           |

Export APP_ENV before invoking tools. Runtime and operator scripts read the process environment. The CLI requires DIRECT_URL for remote operations. Keep both URLs on the same database. Never put provider credentials into client variables. Import PrismaModule only into database consumers.

For a verified empty local ordexa_dev database, export APP_ENV=local and DATABASE_URL with a loopback host and no query options. Run `npx prisma migrate deploy` then `npx prisma db seed`. The sample identities are synthetic and cannot log in to Supabase. Preserve the existing Compose shop database separately. See [testing](TESTING.md) for disposable fixtures.

Administrative writes use one READ COMMITTED transaction. After authorization set ordexa.admin_id, ordexa.request_id and a sanitized ordexa.reason with parameterized transaction-local set_config calls. Use the platform grant UUID as actor. The trigger records grant writes, settings versions and account/shop transitions. Settings audit stores key and version only. Other future admin writes require explicit audited contracts. These session values are trusted server input and do not authenticate a user.

## Testing the shop dashboard

Nest uses DATABASE_URL at startup. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in the backend environment for real reads. Use a trusted database connection with access to the tables under RLS. Verify that the logged-in Supabase subject maps to an active account with membership of the requested shop. No frontend secret is required.

For the isolated integration suite, use an empty disposable database named ordexa_dashboard on 127.0.0.1. Export APP_ENV=test and set DATABASE_URL and DIRECT_URL to that same database without query parameters. Run the following from the backend root.

```sh
npx prisma migrate deploy
npm run test:dashboard
```

This test creates fictional shops, users and 10,000 historical orders per run. It leaves records in the disposable database and simulates only the Auth service. CI uses separate PostgreSQL databases for this suite, the foundation checks and the upgrade checks. Never point tests at a shared environment.
