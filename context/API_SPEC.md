# HTTP contract and adoption

GET / and the shop dashboard are implemented. The current [snapshot](../contracts/openapi.json) is OpenAPI 3.0.3 written by a literal generator. The frontend has a separate 3.1.0 proposal with /api/v1 as its server URL. Keep GET / compatible. Review the proposed routes below before implementation.

| Base under /api/v1 | Planned operations                                                       | Access                                                                            |
| ------------------ | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| /health            | GET liveness and /ready dependency status                                | Minimal public response                                                           |
| /auth              | POST /sync and GET /me                                                    | Verified Clerk session                                                            |
| /businesses        | GET verified memberships and POST idempotent organization shop registration | Current Clerk user; registration requires organization owner                     |
| /business-profile  | GET and PATCH shop settings                                              | Member read, owner write                                                          |
| /products          | GET list/detail, POST create, PATCH edit, categories and variants        | Shop catalog permissions                                                          |
| /inventory         | GET balances and /movements, POST /adjustments                           | Inventory read or adjustment privilege                                            |
| /customers         | GET list/detail, POST create and PATCH edit                              | Shop customer permissions                                                         |
| /orders            | GET list/detail, POST create and /{id}/confirm, /pack, /deliver, /cancel | Authorized shop operations                                                        |
| /analytics         | GET sales summaries by Yangon date range                                 | Scoped read                                                                       |
| /sales-assistant   | POST /webhook, GET conversations and POST handover                       | Verified bot for webhook, authorized staff otherwise                              |
| /marketing-analyst | POST research, GET dated reports and evidence                            | Authorized shop user                                                              |
| /marketing-planner | POST generation, GET plans and POST review                               | Owner review required                                                             |

## Shop dashboard

`GET /api/v1/businesses/{businessId}/dashboard?period=today` accepts a shop UUID and one optional period. Today starts at midnight in Asia/Yangon. Week includes today and the preceding six calendar days. Month starts on the first day of the current month. All ranges end at the snapshot time. Use `today`, `week` or `month`. The default is `today`.

Pass a Clerk session token as a Bearer token. The API verifies it with the configured Clerk backend secret and authorized parties, confirms the active session and subject, then checks current Clerk organization membership and active local shop membership. `POST /api/v1/auth/sync` idempotently synchronizes a verified Clerk user and active organization membership. `POST /api/v1/businesses` registers or returns the existing shop for the active organization, and only its owner can register. Registration derives the organization name and identifiers from Clerk; clients cannot choose roles, organization IDs, or internal UUIDs. The API does not issue authentication tokens or cookies. A platform grant alone gives no shop access.

- Sales sum the stored order total in whole MMK on delivery, including uncollected COD. This measures delivered value, without subtracting later refunds. Orders count all orders created in the period, including cancellations. Customers count newly created customer records.
- Only summary changes with the period. Confirmation counts NEW. Shipping counts CONFIRMED and PACKED. Payment counts non-cancelled OUTSTANDING orders regardless of payment method. Tasks can overlap.
- Stock returns up to five variants with available units at or below reorder level, lowest first. Recent orders returns up to five non-cancelled orders, newest first. Order IDs in the response are shop order numbers.
- Staff receive null sales, customer counts, customer names and order amounts. Owner and manager receive the full dashboard. Empty shops return zero counts and empty lists. Responses disable caching and include a request ID.
- Use the [OpenAPI snapshot](../contracts/openapi.json) for field types and errors. The React demo still uses fixtures. The future adapter should key requests by business and period, map the single summary to the selected period and handle staff redactions.

## Protocol proposal

Resolve scope from a verified session or bot mapping. Select one verified membership per shop request. Check every requested record within that scope. Use short-lived JWTs with issuer, audience, expiry and algorithm checks, revocable server-side sessions and secure HttpOnly cookies. Protect browser writes with CSRF and origin checks. Delegate credentials to Supabase Auth. Validate input and output DTOs, reject unknown fields and hide ORM records. Allowlist upload media types, enforce size limits, inspect decoded content and sign Cloudinary operations server-side.

Return data inside `data`, with collection `meta` containing page, pageSize and total. Use page >= 1, pageSize 1–100, allowlisted filters and stable sorting with ID as tie-breaker. Use integer-string MMK, UTC timestamps and string external identifiers. Create with 201, read or act with 200 and logout with 204. Preserve the frontend session shape with user, businesses and capabilities. Check exact DTOs and success codes against existing consumers before adoption.

Return `error` with code, safe message, optional details and requestId. Use 400 for malformed input, 401 for invalid identity, 403 for denied actions, 404 for inaccessible records, 409 for stock, state or idempotency conflicts, 422 for semantic validation, 429 for rate limits and sanitized 5xx for failures. Return a correlation ID on success and failure. Require Idempotency-Key on checkout, creation, inventory mutations and transitions. See [transaction rules](BUSINESS_RULES.md).

## Compatibility gate

Generate Swagger from implemented routes and validated DTOs. Cover the existing frontend health, auth and businesses expectations before replacing its snapshot. Compare paths, envelopes, required fields, status codes and security definitions. Test runtime responses with Supertest. Publish a versioned artifact tied to a commit. The frontend pins the artifact, regenerates types and tests real consumers. Keep aliases during migrations. Obtain approval before breaking changes, version them and document retirement after consumer migration.

## Proposed preorder operations

Under /api/v1/orders/preorders expose GET list with status, customer, variant and pagination filters, GET /{id}, POST /{id}/convert and POST /{id}/cancel to authorized shop users. Register static preorder routes before dynamic order IDs. Customer submission, consent renewal, own lookup and cancellation enter through the verified Sales Assistant contract. Never accept a client-supplied shop or Telegram identity as authorization.

Return a scoped reference, variant, quantity, accepted MMK price string, estimated arrival when known, timestamps, status and any linked order ID. Limit customer fields to authorized views. Require idempotency for mutations. Return 409 for insufficient stock, price change, conflicting terminal state or mismatched key reuse. Keep provider calls outside the transaction. The generated contract will follow implementation.

## Implemented administration and workspace management routes

Keep user, businesses and capabilities in the business session. Add /users, /memberships and /notifications under /api/v1. Platform permissions appear only under /api/v1/admin/me. All paths below are relative to /api/v1/admin and require [platform authorization](AUTHORIZATION.md).

| Method | Paths                                                                                                       |
| ------ | ----------------------------------------------------------------------------------------------------------- |
| GET    | /me, /dashboard, /users, /users/:id, /businesses, /businesses/:id                                           |
| GET    | /administrators, /ai-usage, /audit-logs, /settings                                                          |
| POST   | /users/:id/suspend, /users/:id/activate, /businesses/:id/suspend, /businesses/:id/activate, /administrators |
| PATCH  | /administrators/:id, /businesses/:id/ai-limits, /settings                                                   |

The current Nest implementation provides these routes under `/api/v1/admin`:

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/me`, `/dashboard`, `/users`, `/users/:id`, `/businesses`, `/businesses/:id` | Active platform grant and recent second-factor verification required. Collection responses are currently capped at 500 records. |
| GET | `/memberships`, `/administrators`, `/audit-logs`, `/settings` | Platform-wide views. Audit history is capped at 500 records. |
| GET | `/ai-usage` | Returns 90-day per-business/per-feature job request/failure counts, capped at 50,000 jobs, plus current UTC-month counters. Token and cost fields remain unknown. |
| POST | `/users/:id/suspend`, `/users/:id/activate`, `/businesses/:id/suspend`, `/businesses/:id/activate` | Suspension requires a reason. Status history and platform audit rows are written in the same transaction. |
| POST | `/administrators` | Grants the only currently supported platform role, `SUPER_ADMIN`, to an active user. |
| PATCH | `/administrators/:id` | Revoke with `{ "action": "revoke" }`. Self-revocation and removal of the final active Super Admin are denied. A revoked grant can be re-granted. |
| PATCH | `/settings` | Stores a versioned platform setting and an audit row transactionally. Registration settings are consumed by workspace registration. |
| PATCH | `/businesses/:id/ai-limits` | Sets the enforced per-business monthly request limit and enabled flag; the change is audited. |

All administration routes use the verified Clerk bearer session, resolve the local account and require an active, unrevoked Super Admin grant with the verified recent second-factor claim. The database enforces one grant per user. This does not claim provider or MFA live verification; test against configured staging credentials before rollout. Admin usage reports queued AI jobs, not provider tokens or spend; per-business monthly request quotas default to disabled and are enforced only when explicitly configured.

The business profile is served at `/api/v1/businesses/:businessId/profile`. Active business members can read it; only the owner can change it. Profile changes write a business audit entry. Shop settings use `/api/v1/businesses/:businessId/profile/settings`: members can read settings, only the owner can update supported payment methods, delivery enablement and default fee, default warehouse, and order prefix. Settings are stored with the business profile and each update writes a business audit entry. Currency remains MMK and timezone Asia/Yangon. Employee management is served at `/api/v1/businesses/:businessId/members`: only the business owner can list members or PATCH an existing non-owner member's `role` (`MANAGER`/`STAFF`) and/or `status` (`ACTIVE`/`SUSPENDED`). Role changes update the selected Clerk organization membership before local persistence; if local persistence fails the API attempts to restore the previous provider role. Access status is stored locally and enforced by the business membership policy. Member changes are tenant-scoped and audited. Owners can GET and POST `/api/v1/businesses/:businessId/invitations` and DELETE a pending invitation by ID. Clerk sends invitation email; acceptance creates the organization membership and existing session sync provisions the shop member. Pending duplicate email invitations are rejected. Invitation create/revoke actions are business-audited. Invitation delivery and acceptance remain to be verified against the staging Clerk instance.

These paths are implemented but still need to be added to the reviewed shared OpenAPI artifact and exercised through authenticated HTTP integration tests before release. Registration DTOs must reject platform fields.

## Marketing, Telegram and performance local infrastructure

The current backend snapshot also includes these additive routes:

| Method | Path | Access and limitation |
| --- | --- | --- |
| GET | `/api/v1/businesses/:businessId/performance?period=today\|week\|days30\|month` | Verified bearer session plus active local shop membership. Returns the newest imported snapshot or an explicit `unavailable` response. Any returned snapshot is marked `verification: not_verified`; no provider connection has been verified. |
| GET | `/api/v1/businesses/:businessId/marketing-planner/plans` | Verified business member; returns only plans in the selected shop. |
| POST, PATCH | `/api/v1/businesses/:businessId/marketing-planner/plans[/:planId]` | Owner or manager; saves/updates drafts only. Evidence accepted from the browser is marked `USER_SUBMITTED`; provider-imported evidence is not accepted from clients. |
| DELETE | `/api/v1/businesses/:businessId/marketing-planner/plans/:planId` | Owner or manager; draft plans only. |
| GET, PATCH | `/api/v1/businesses/:businessId/sales-assistant/configuration` | Verified shop member can read; only the owner can change the enabled flag. Credentials are environment-only and never returned. Status is `configured_unverified`, not connected or verified. |
| POST | `/api/v1/sales-assistant/webhook` | Public transport endpoint, protected by `X-Telegram-Bot-Api-Secret-Token`; uses server-side `TELEGRAM_BUSINESS_ID`. Deduplicates update IDs, processes paired private-chat intake and confirmation callbacks, and reports whether an order was processed. It does not persist the Telegram payload. |

`TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` and `TELEGRAM_BUSINESS_ID` are configured only on the backend. The example environment file contains blank values. The connection check verifies the backend-configured bot, but setting `enabled` does not register Telegram's webhook. Paired private-chat updates support guided order intake and inline confirmation; development polling and webhook delivery use the same receiver.

The additive migration adds RLS-enabled per-business AI request quotas, monthly counters, durable job states, analyst evidence fields, saved marketing plans, Telegram settings/receipt records and performance snapshots. AI requests are counted atomically against a monthly request limit; absent or disabled limits fail closed. The queue is a persistence/claim/transition foundation only: no worker, AI provider, source collector or live provider adapter is configured. Do not equate request counts with provider tokens or spend.

The new paths are reflected in the backend OpenAPI generator and snapshot. Run `node --import tsx scripts/generate-openapi.ts` after route/schema changes and review the diff. Database rollout, authenticated HTTP behavior, queue worker delivery, real provider credentials, Telegram webhook registration and provider metric verification remain untested.

## Current catalog, inventory, customer and order slice

The shop-scoped implementation is under `/api/v1/businesses/:businessId`:

| Method | Path | Behavior |
| --- | --- | --- |
| GET, POST | `/products`, `/products/categories` | Scoped variant/catalog reads; idempotent variant and category creation. Product and variant PATCH routes support edits and additional variants. |
| GET | `/inventory`, `/inventory/movements`, `/warehouses` | Scoped per-warehouse balances, latest movements and warehouse directory. |
| POST | `/inventory/adjustments`, `/warehouses` | Manager/owner mutations require `Idempotency-Key`; stock changes and movements share a transaction. The legacy `/products/:variantId/adjustments` alias remains. |
| GET | `/customers?q=&page=&pageSize=`, `/customers/:id`, `/customers/export.csv` | Search, stable pagination, detail and CSV export for authorized shop managers. |
| POST, PATCH, DELETE | `/customers`, `/customers/:id` | Idempotent create/update; deletion is denied when order history exists. |
| GET | `/orders`, `/orders/:id` | Shop-scoped order lists and detail. |
| POST | `/orders`, `/orders/:id/{confirm,pack,deliver,cancel}` | Idempotent creation and guarded status transitions; confirmation deducts stock and cancellation reverses its movements transactionally. |

These routes are implemented locally but have not yet been published through the shared OpenAPI compatibility gate or verified against a live database. The additive warehouse migration is not applied. The frontend keeps the `demo` fixture paths and uses authenticated API adapters for live catalog, customers and orders. Payment-provider results, provider connections and live customer/order data are not simulated as verified.

## Guided Telegram intake (2026-12-27)

The webhook now handles private paired-chat sessions and inline confirmation through Orders, replacing raw-message draft creation. Its response envelope and secret header are unchanged. Configuration retains `acceptsToken` but returns false: tokens must be configured on the backend. Polling accepts messages and callbacks. See [Telegram intake](TELEGRAM_INTAKE.md) for commands, session storage, optional address, quoted prices and delivery limitations.

## Multi-tenant Telegram (2026-12-28)

Configuration GET/PATCH now return platform botUsername, shop deepLink and transport health. GET/check permit active staff as well as owners; PATCH remains owner-only. Webhook routing uses durable chat/shop bindings and saved replies; single-shop environment routing is deprecated. Exact DTOs, statuses, pairing, custom order-line compatibility and deployment instructions are in [Telegram intake](TELEGRAM_INTAKE.md). The generated OpenAPI snapshot was updated. No tokens are returned or installed from clients.
