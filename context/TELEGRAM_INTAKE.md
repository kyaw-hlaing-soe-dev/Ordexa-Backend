# Guided Telegram order intake

The owner must configure credentials on the backend, restart the API, check the connection and enable intake in Telegram Bot settings. The existing private seller-chat pairing remains required. Pair once from Orders > Telegram; all subsequent customer details and order confirmation happen in Telegram. Unpaired, revoked, group and mismatched-sender updates cannot create orders.

Send `/start` to enter customer name, phone, then item lines such as `BOOK-BLUE x 2` or `sku=BOOK-BLUE qty=2`. Exact product names work only when they identify a single variant; use a SKU for ambiguous names. All lines must match catalog products with positive prices. Send an address or `/skip`. The summary shows catalog prices and total in MMK with **Confirm Order**, **Edit** and **Cancel**. Edit re-collects all fields. `/cancel` clears intake and `/restart` starts over. Idle greetings and fragments create neither orders nor web drafts.

Sales Assistant stores a versioned JSON session in the existing backend-only `TelegramSeller.messages` buffer. Its unique business/chat pairing scopes the session. No migration is needed. Existing saved web drafts remain readable and removable. Legacy in-progress raw buffers are not interpreted as sessions. Starting intake replaces that buffer. Sessions expire after 24 hours and are cleared on the next update; there is no background retention sweep. Cancellation, disconnect and successful confirmation clear active customer details.

Each summary has a random identity used in its callback buttons and the Orders key `telegram:session:<uuid>`. Edits and restarts invalidate old buttons. The existing shop advisory lock serializes receipt deduplication, session transitions and checkout across API replicas. Orders owns confirmed order creation, history/events and Inventory deductions in the same transaction as the receipt and session clear. An order failure rolls everything back and retains the review for retry. Prices are checked against the accepted quote; a changed price requires editing and reviewing again. Blank address is allowed for this intake. Existing cash-on-delivery shop restrictions and zero delivery fee remain in place.

Both webhook and polling call the same receiver. Webhook secret comparison is unchanged. Polling requests `message` and `callback_query`. When registering a webhook with an explicit `allowed_updates` list, include both event types. Telegram requests, callback acknowledgements and replies run after the database transaction. Failed reply delivery never repeats order or stock writes, but delivery is best effort: there is no durable reply outbox or recovery of a lost final confirmation message.

Configure `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BUSINESS_ID` and (in webhook mode) `TELEGRAM_WEBHOOK_SECRET` in backend environment configuration. Development polling still uses `TELEGRAM_POLLING=true`; production polling remains disabled. The configuration response retains `acceptsToken` but always returns false. Browser-supplied token installation is disabled. No credential is returned in configuration, replies, callback data or logs.

Verification and remaining rollout checks are recorded in [progress tracker](progress-tracker.md). Telegram button/acknowledgement semantics were checked against the [official Bot API](https://core.telegram.org/bots/api#inlinekeyboardbutton).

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
