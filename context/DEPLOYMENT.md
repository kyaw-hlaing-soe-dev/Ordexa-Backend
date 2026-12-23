# Deployment and recovery plan

The current compose.yaml is for local development. It runs api on port 3000 and PostgreSQL 17 on loopback with the shop-data volume. Set private development credentials through local configuration. The image builds on Node 24, prunes dev dependencies and runs as node. The entrypoint currently executes the command directly. The v* workflow uploads an image archive. Production rollout is pending.

## Proposed production owner

Use Supabase PostgreSQL for production and keep Compose PostgreSQL local. Keep local stacks distinct. Use an Ubuntu VPS with DNS, host Nginx, Let's Encrypt renewal and restricted SSH. Expose HTTPS and the HTTP redirect. Bind application upstreams to loopback or a private network. Route /api/ to api:3000 and other traffic to frontend. Restrict database connections to trusted server and migration jobs. Provision strong runtime credentials outside Git, logs and image layers.

```mermaid
flowchart LR
  PR[PR in either repo] --> CI[Locked install and required checks]
  CI --> Review[Reviewed merge to protected main]
  Review --> Image[GHCR image by SHA]
  Image --> SSH[Dedicated deploy user]
  SSH --> Lock[Shared VPS deployment lock]
  Lock --> Migration[Backup check and migration job]
  Migration --> Update[Compose update]
  Update --> Verify{Readiness and smoke checks}
  Verify -->|pass| Record[Record working image pair]
  Verify -->|fail| Restore[Restore prior compatible image pair]
```

1. Require PR formatting, lint, boundary checks, typecheck, real tests, contract diff and production builds. Protect main and request a reviewer where available. Verify repository rules remotely before release.
2. Publish immutable SHA tags and record digests for each component. Pin SSH host identity. Restrict the deployment account to the reviewed release command. Use one host-side lock across both repositories, with per-workflow concurrency as an additional guard.
3. Read the latest working image pair under lock. Change only the requested component. Verify encrypted off-site backup freshness. Run the reviewed Prisma migration once using an image containing the pinned migration tools. Stop on drift or failure. Prefer backward-compatible expansion.
4. Check graceful shutdown, container probes, API readiness including database access, frontend deep links, HTTPS and a session smoke test. Record the new pair only on success. Monitor error rates, latency, database health, delivery backlog and AI cost without private payloads.
5. On failure restore the previous compatible images and recheck probes. Escalate incompatible schema recovery for explicit review. Rehearse off-site restores into an isolated environment and record recovery time, retention and acceptable data loss before launch.

Image build, SSH, migrations, backup automation and rollback remain acceptance gates.

## Foundation release gate

Inspect the target project again and check both Supabase and Prisma migration histories. Run migrations only from a locked job with dev tools installed. Keep DIRECT_URL out of the web process. Use TLS with verified server certificates, restrict the runtime role to necessary operations, and disallow DDL, TRUNCATE and trigger control. RLS denies ordinary client access. The trusted backend requires table owner or BYPASSRLS access with explicit grants and tenant-scoped reads. Treat database credentials as privileged. Never expose generic SQL or grant client roles access to privileged RPCs.

Before changing populated data, confirm provider backup coverage, restore an encrypted backup to an isolated project, compare object inventory, row counts, grants, constraints and migration checksums, and test identity mapping and tenant isolation. Record restore duration and recovery point. Stop on any differences. A local test restore does not verify Supabase recovery. Baseline existing application tables separately with explicit review.

For a new environment only, run `npm run admin:bootstrap -- <clerk-user-id>` from a restricted operator process with DIRECT_URL and the correct Clerk secret. Verify identity ownership out of band. The script checks the verified primary email, MFA enrollment and account status, serializes bootstrap and refuses existing grant history. Platform endpoints require an active Clerk session with second-factor verification less than 15 minutes old and a current database grant. The legacy Supabase Auth fixture is restricted to the loopback upgrade test.

## Recovery rehearsal

Keep provider backup retention and point-in-time recovery checks separate from application-level export testing. Use `scripts/backup-development.sh` with an age public RECIPIENTS file and a unique ARCHIVE destination. From a restricted operator machine, supply PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD, PGSSLMODE=verify-full and PGSSLROOTCERT for the session pooler. Use a validated age recipient file and a unique output location. Store the decryption identity separately from the encrypted archive in production.

```bash
set -eo pipefail
umask 077
pg_dump --format=custom --schema=public | age -R "$RECIPIENTS" -o "$ARCHIVE"
age -d -i "$IDENTITY" "$ARCHIVE" | pg_restore --list
```

Restore only into a newly provisioned isolated database. Provision matching non-login role names for grants and ownership, including provider roles. Use matching PostgreSQL client tools. Replay the public schema with ownership and privileges in one transaction, handling the pre-existing empty public schema. Never use a destructive restore against the source. Check every table count, migration checksums, constraints, RLS, grants, tenant joins and order totals against the export snapshot. Record duration and recovery point. This export excludes Clerk, provider settings, storage objects and database roles.

## Release checklist

- Supply separate production Clerk and PostgreSQL credentials through the deployment secret store. Limit CLERK_AUTHORIZED_PARTIES to exact public HTTPS origins. Keep Nest on a private network accessible only through the proxy.
- Require green CI and immutable frontend and backend image digests. Take a verified backup before deploying reviewed migrations from the session connection. Start the API with only the runtime connection.
- Probe /health/live and /health/ready, then test sign-in, tenant isolation and a deep link over TLS. Record deployed digests. Monitor uptime, readiness, 401/403 and 429 counts, 5xx rates and latency without recording tokens, queries or bodies.
- On a failed smoke test, revert both image digests if schema-compatible. Stop for recovery review if incompatible. Never automatically reset the database.
