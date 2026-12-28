# Local login check - 2026-12-28

The local backend readiness endpoint returned 503 with `Database is unavailable`. Its database target is localhost:5433.

Started Docker Desktop and the existing Compose `db` service. `GET http://localhost:3000/health/ready` then returned 200 with database `ok`. No schema, account, membership or application code changes were made.

Checks: service startup succeeded; backend/database readiness passed. A scan of src, scripts and test found zero TODO, FIXME, it.todo or test.todo markers. Automated tests were not rerun for service startup.

Remaining: retry authenticated login in the local frontend. Readiness does not verify the user's Clerk session or shop membership.

## Telegram recovery

Read-only Telegram checks confirmed a valid token, polling enabled, no registered webhook and three pending updates. The local database lacked telegram_chats and migration 20261228000000_telegram_chat_routing. Created a custom-format backup inside the database container at /tmp/ordexa-before-telegram-routing.dump, verified its archive listing, restored it into the separate ordexa_telegram_rehearsal_20261228 database, and successfully applied the migration SQL there in one transaction. The backup and rehearsal database remain local.

Applied the sole pending migration with Prisma migrate deploy, explicitly targeting the configured localhost:5433 runtime database. Verified telegram_chats exists, backend readiness is 200, and Telegram pending updates dropped from three to zero. No application code changes or automated test reruns; TODO counts remain those above. Remaining: user confirmation of bot replies and a paired shop flow; hosted delivery remains untested.

## Branch validation

The user subsequently confirmed the bot works locally. Before pushing feat/telegram-multitenant, typecheck, lint, build, 128 unit/integration tests and 9 HTTP tests passed. git diff --check passed. Hosted migration/delivery and a complete paired order/product workflow remain unverified.
