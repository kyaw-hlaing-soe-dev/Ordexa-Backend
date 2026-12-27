# Telegram order drafts for local development

1. Point the API at the local development database. Run `npx prisma migrate deploy` against that database to install the seller and draft tables. The integration checks use a separate disposable database.
2. Use a dedicated Telegram test bot with no webhook and one polling process. In the backend's ignored `.env.local`, set `TELEGRAM_POLLING=true`, `TELEGRAM_BUSINESS_ID` to the shop UUID from the signed-in URL, and `APP_ENV=development`. Set `TELEGRAM_BOT_TOKEN` there for persistence or leave it unset to enter a fresh token in Telegram Bot for this API session. Keep the token on the server. Local polling uses an outbound internet connection. Leave the hosted pilot restrictions off for this development workflow.
3. Restart the API with `npm run start:dev`. In the signed-in web workspace the owner opens Telegram Bot, checks the connection, enables intake and pairs their account. Other sellers open Orders → Telegram → Get pairing code and sends the displayed command privately to the bot within five minutes.
4. Forward one customer's text messages or captions. For example send `Name: Su Su`, `Phone: 09123456789`, `Address: Yangon`, and `sku=WEB123 qty=2`. Tap Done to save one draft or Cancel to clear the current group. Groups accept up to 20 messages and 12,000 characters. The inbox shows the oldest 50 drafts first.
5. Open the draft in Orders. Verify the customer, delivery address, quantities and catalogue prices. Submit for approval. The API rechecks prices, removes the draft and creates a pending order in one transaction. The existing manager or owner confirmation step handles inventory and payment rules. Disconnect clears unfinished messages. Submitted or discarded drafts leave the inbox.

Local checks cover the polling protocol using simulated responses, PostgreSQL receipt and draft transactions, seller isolation, cancellation, concurrent retry and web review. Live Telegram delivery needs a configured bot. The scan of src, test and scripts found zero uppercase TODO or FIXME markers.

## Historical audit from 24 December 2026

Branch: `feat/telegramwebhook`. Partial implementation; webhook remains receipt-only.

## Audit and scope

`content/` does not exist. Reviewed AGENTS.md and the audit, tasks, architecture,
boundaries, business rules, development, database design and API specification in
`context/`. The requested seller intake supersedes the older customer checkout
design, but implementation is constrained by the explicit schema/module edit ban.

Extended the existing `services/telegram-customer.service.ts` scaffold in Sales
Assistant with deterministic customer parsing and paste-key generation. Added only
`tests/telegram-customer.spec.ts` and this audit note. No dependency changes.

Existing integration candidates inspected: TelegramWebhookController,
TelegramConfigService, Orders' shop-orders functions, CatalogService, public module
indexes, Memberships authorization, Telegram client, notification listener, shared
idempotency helper and Prisma schema. The Telegram client, bot services, Orders
service and notification listener are scaffolds. There is no implemented order
event delivery pipeline to reuse. CatalogService supports scoped listing and
idempotent product creation with opening stock through Inventory.

## Completed phase: parsing and key generation

English/Burmese labels, Burmese digits, multiline addresses and Myanmar phone
fallback are supported. Missing/ambiguous required fields are rejected. Paste keys
include shop, sender and the entire normalized message, not Telegram update IDs.
Whitespace and line-ending differences normalize consistently. No customer data
is logged. Keys are not persisted yet and do not alone prevent duplicate orders.

Validation: focused Vitest run passed 8 tests across 2 files, with 0 skipped/TODO
tests. Prisma generation and Nest build passed. Initial lint identified one
unnecessary regex escape, subsequently removed; final lint and diff whitespace
checks passed, and the focused 8 tests passed again. Static uppercase TODO scan of
`src/` and `test/` found 0 occurrences; this is not a count of unimplemented
scaffolds. No database or live Telegram verification was performed.

## Integration phase: awaiting scope approval

Required extensions for review before implementation:

- A verified Telegram sender-to-owner/shop binding with current membership checks;
  no such identity field or public binding contract exists today.
- Durable per-sender session and update-processing state. Receipt-only insertion
  before processing would otherwise lose retries after a failed update.
- An Orders-owned confirmed-create contract that shares the Inventory transaction
  with initial history, idempotency and notification intent.
- Custom order items with optional catalog reference and snapshot name/price.
  Currently OrderItem requires a variant foreign key.
- A stored TELEGRAM_BOT channel. Order currently has no channel field.
- Additive status support and reviewed compatibility for PACKING and
  OUT_FOR_DELIVERY; the existing enum is NEW/CONFIRMED/PACKED/DELIVERED/CANCELLED.
- Committed notification delivery using the existing outbox/listener scaffolds,
  with delivery retries outside order transactions.

These require schema and owning-module implementation beyond export wiring;
approval was requested before editing them. Schema and unrelated modules remain
unchanged. Remaining flow work: authorization/linking, product search/buttons,
custom items, quantity/cart state, save/retry, quick product creation and status
notifications. Do not enable this partial code as a completed bot.

Team decisions: verify bilingual label/phone examples with real anonymized input;
agree on retention and explicit repeat-order behavior for identical pastes; review
the enum compatibility and migration against an isolated database before rollout.
