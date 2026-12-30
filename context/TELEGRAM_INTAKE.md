# Multi-tenant Telegram sales assistant

One platform bot serves all enabled shops. TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET live only in backend environment configuration. No endpoint returns credentials; browser token installation remains rejected. Shop IDs in public links select a shop and never grant membership.

## Staff identity and routing

An authenticated member obtains a five-minute, single-use pairing code from POST /api/v1/businesses/:businessId/telegram/pair (201; response data: {code: string, expires: ISO timestamp}). Send /pair <code> or /start <code> in a private Telegram chat. Pair each shop membership separately. The existing DELETE on that same path disconnects the membership (200; data: {disconnected: true}). These routes are unchanged.

/start shop_<business UUID> durably selects the shop in telegram_chats. /start uses that binding (or the optional deprecated TELEGRAM_BUSINESS_ID fallback). With neither, the bot asks for a shop link/pairing code. The menu includes guided actions and Start order for forwarded messages. Only paired active members of an active, enabled shop with an unexpired trial can perform staff actions. An unpaired visitor can select a shop and sees pairing instructions and the menu; a public link does not authorize order creation, catalog writes or order history. This remains a seller/staff assistant, not anonymous customer checkout.

Changing shops clears prior member sessions for the chat. Menu callbacks carry the shop ID; item and summary callbacks carry a session UUID. Old shop menus, expired sessions, replaced search results and old summaries cannot write into a new flow. Sessions expire after 24 hours. Greetings and random text outside an active flow create no drafts or orders. Groups, forwarded commands and sender/chat mismatches cannot enter staff flows.

## Forwarded drafts

Select Start order in a paired private chat. Forward text, captions and Telegram photos for one buyer, then select Done. A group accepts up to 30 text entries, 16,000 characters and six photos. An unfinished group expires after 24 hours on the next interaction. Cancel clears the group. Done saves one member-scoped draft. Review in Orders → Telegram Inbox and submit for approval. Stock changes only on confirmation.

Apply migration `20270101000000_forwarded_images` before starting the upgraded API. The inbox exposes only image IDs. The draft owner can fetch a preview, which the server bounds and re-encodes as JPEG. Submission transfers only explicitly selected, previewed images to the order and clears their Telegram file references. Discarding or consuming the draft deletes its remaining images. Managers and owners can retrieve retained images. There is no OCR. Keep provider request paths out of logs.

Local verification used disposable PostgreSQL, a Telegram fixture and a simulated Clerk session. Duplicate updates, repeated Done, unauthorized image reads, concurrent submission, retention, deletion and unchanged stock before approval passed. Live provider delivery remains unverified. No TODO markers were found in src/modules.

## Flows

- Order: customer name (1-120 characters), phone (7-15 digits, optional +, Myanmar digits normalized), items, optional address (/skip), review, Confirm Order. Search accepts one or more characters, matches case-insensitive substrings of product name, variant label and SKU, and returns at most eight priced inline choices. This is partial matching, not typo-distance ranking. Pick a result and enter quantity (1-10000). Add more or choose Done. Exact SKU/name x quantity lines remain supported.
- Custom Item: name (1-120), whole-MMK unit price (1-999999999999), quantity (1-10000). Up to ten total lines. Custom lines are immutable order snapshots with no catalog variant and cause no stock movement.
- Add Product: name (1-120), whole-MMK price (same bound), opening stock (0-1000000). Creates a product and variant with generated TG-<session UUID> SKU through Products. Inventory initializes the default warehouse balance, including zero, and records any opening stock movement. Active paired OWNER, MANAGER and STAFF members are allowed by this Telegram-specific use case.
- View Items: search catalog descriptions and prices. View Orders: the five latest non-cancelled shop order references/statuses, without customer data.

Confirm Order calls OrderIntakePort directly with telegram:session:<UUID> as the stable command key. It creates CONFIRMED, records member attribution, history/events and catalog stock deductions in the receipt/session transaction. It does not create a web draft. Accepted catalog prices are checked again at confirmation. Stock/price failures roll back and preserve the summary. Cash on Delivery and delivery-enabled shop settings remain required; delivery fee is zero. Edit clears the prior cart and restarts intake.

The read-only order item response adds isCustom: boolean. Its existing non-null productId is the catalog variant UUID for catalog lines and the immutable order-line UUID for custom lines. Refund/return maps use that same key; custom refunds are monetary and never replenish catalog stock. Existing catalog line response fields are unchanged. Telegram orders now report source: 'Telegram Bot'.

## Exact HTTP contracts

All shop routes require the verified bearer session, active organization membership and businessId UUID. Responses are private/no-store. Existing error envelopes apply: 400 invalid input, 401 missing identity/invalid webhook secret, 403 denied shop/role, 409 missing backend credentials or rejected token installation.

GET /api/v1/businesses/:businessId/sales-assistant/configuration (200) now permits OWNER, MANAGER and STAFF and returns the following envelope. PATCH on the same route remains OWNER-only, accepts the strict body {enabled: boolean}, and returns the same shape (200).

~~~ts
type TelegramConfigurationResponseDto = {
  data: {
    businessId: string;
    enabled: boolean;
    botUsername: string | null;
    deepLink: string | null; // https://t.me/<botUsername>?start=shop_<businessId>
    health: {
      mode: 'webhook' | 'polling';
      state: 'unavailable' | 'verified' | 'failed' | 'webhook_conflict'
        | 'no_webhook' | 'delivery_error' | 'polling_starting' | 'polling_error';
      pendingUpdates: number | null;
    };
    acceptsToken: false;
    polling: boolean;
    credentialsConfigured: boolean;
    status: 'unavailable' | 'configured_unverified' | 'disabled';
    providerVerified: false;
    updatedAt: string | null; // ISO timestamp
  };
};
type UpdateTelegramConfigurationDto = { enabled: boolean };
~~~

botUsername comes from getMe using the platform token, including when no webhook is registered. Provider failure can return null username/link. Legacy status/providerVerified fields are retained; health is the current diagnostic result. delivery_error means Telegram reports a last_error_date, which can describe a historical delivery failure. verified indicates getMe/getWebhookInfo succeeded and, in polling mode, this process has completed a poll. It does not certify the VPS certificate, configured URL ownership or successful end-to-end delivery. Provider calls run outside database transactions.

POST /api/v1/businesses/:businessId/sales-assistant/configuration/check (200): send {}. For wire compatibility its strict DTO still declares token?: string (existing token syntax); every supplied token is rejected with 409 and never installed. Response: {data: {state: 'verified' | 'failed' | 'webhook_conflict' | 'no_webhook' | 'delivery_error' | 'polling_starting' | 'polling_error', username?: string, pendingUpdates?: number}}. Failed checks omit username; pendingUpdates is returned after a completed non-conflicting check. Active members can check.

POST /api/v1/sales-assistant/webhook (202): Telegram update with nonnegative safe-integer update_id and optional message/callback_query. Private message: chat {id: positive safe integer, type: 'private'}, from {id: same ID, is_bot?: false}, text?: string, caption?: string. Callback: id: string, data: string (max 64 characters), from as above, message.chat as above. Requires X-Telegram-Bot-Api-Secret-Token, compared with the backend secret using the unchanged timing-safe comparison. Response: {data: {received: true, duplicate: boolean, processed: boolean}}. processed is true for a committed order or product and on replay of its saved result. Unsupported updates are acknowledged without writes. Invalid body is 400. Provider delivery failure is 503 so Telegram retries.

The generated contracts/openapi.json contains the configuration and health additions. No new HTTP routes were necessary; product/order mutations are internal Telegram flows through owner-module contracts.

## Delivery, deployment and migration

Both transports call the same receiver. A PostgreSQL platform advisory lock serializes routing/deduplication/session updates across replicas; receipt lookup covers all shops. This intentionally favors correctness over high parallel throughput. Receipt, saved reply, catalog/order/stock writes and state updates commit together. Replies and callback acknowledgements occur after commit. On send failure the endpoint returns 503 (polling retains the offset). The next delivery replays the saved reply without repeating writes. Delivery is at-least-once: a crash after sending can duplicate a message, but not its order/stock changes. There is no separate background delivery worker.

For an HTTPS VPS:

~~~dotenv
TELEGRAM_BOT_TOKEN=<backend secret store>
TELEGRAM_WEBHOOK_SECRET=<backend secret store>
TELEGRAM_POLLING=false
~~~

Register the platform bot once using Telegram setWebhook, with URL https://<api-host>/api/v1/sales-assistant/webhook, secret_token matching TELEGRAM_WEBHOOK_SECRET, and allowed_updates ["message","callback_query"]. Registration is an operator deployment step, not a side effect of enabling a shop. Ensure the proxy forwards the secret header, exposes HTTPS, and does not log tokens, webhook bodies or customer messages. Enable individual shops, pair members and verify a real update in staging. Do not run a polling consumer for this same token while a webhook is configured.

Local development only: TELEGRAM_POLLING=true, non-production NODE_ENV/APP_ENV, one API process, backend token. Remove the bot webhook explicitly before polling; the configuration check reports webhook_conflict otherwise. Polling requests messages and callbacks. Production ignores TELEGRAM_POLLING=true. TELEGRAM_BUSINESS_ID is no longer required and should be omitted for multi-tenant deployments.

Review migration 20261228000000_telegram_chat_routing before rollout: adds RLS-enabled telegram_chats, nullable receipt.reply with update-ID index, and permits null order_items.variant_id for catalog-free snapshots while preserving existing foreign keys and history. No existing rows are deleted or rewritten. Apply through the normal inspected/backup/rehearsed migration pipeline before deploying this code. A rollback to older binaries needs a compatibility review once custom order lines exist; do not blindly restore NOT NULL.

Saved replies can contain customer details. Keep the tables backend-only. The retention job should clear receipt.reply after the agreed delivery/support window (recommended seven days), preserving deduplication rows; clear expired seller messages without deleting order history. No automated retention job is included in this change. Multi-replica PostgreSQL concurrency, migration execution, live Telegram delivery and hosted deployment remain release gates, not established by mocked tests.

See progress-tracker.md for the actual checks and remaining issues.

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

## Burmese staff menu

The Telegram welcome uses a purple circle beside Ordexa. Order entry and recent orders each have a full-width row, with product search and creation sharing the middle row. The focused session suite passed all 17 tests. TODO lines in the changed service and test files: 0. Live Telegram mobile rendering remains unverified.
