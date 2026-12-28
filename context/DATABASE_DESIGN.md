# Database inspection and migration strategy

At 73de775 the Prisma schema selects PostgreSQL and a generated client path. There are no declared models or SQL migrations. A deployment may already contain data. This document records ownership requirements and a migration procedure. Concrete DDL depends on inspection.

## Before writing a migration

1. Identify each environment, supported PostgreSQL version, database owner and backup location. Use read-only catalog access to inventory schemas, extensions, migration metadata, tables, row counts, indexes, foreign keys, checks, triggers, privileges and business scope. Exclude customer values and credentials from reports.
2. Compare the inventory with version control. Check aggregate counts for orphaned records, duplicate business keys, negative stock, incompatible statuses and ambiguous money units. Escalate ambiguous mappings. Preserve every existing business and membership.
3. Take an encrypted backup and prove restoration into an isolated clone. Pin compatible Prisma tooling and review its migration workflow. Baseline populated environments from the verified schema and test history on the clone. Only use a fresh initial migration for a verified empty target. [Prisma migration guidance](https://www.prisma.io/docs/orm/migrations/how-migrations-work)

## Ownership requirements for inspection

| Area                 | Expected records                                      | Integrity to verify                                                                                                                           |
| -------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity             | User, BusinessProfile and revocable sessions          | Unique normalized account identity, valid owner, explicit membership where present                                                            |
| Products             | ProductCategory, Product, ProductVariant              | Shop-scoped SKU uniqueness, category and product ownership, nonnegative whole-MMK prices                                                      |
| Inventory            | Inventory, StockMovement                              | One balance per shop and variant, nonnegative quantity, reasons and unique reversal references                                                |
| Customers and orders | Customer, Order, OrderItem, OrderStatusHistory        | Scoped customer and variant references, unique shop order numbers, immutable price snapshots, positive quantities and append-only transitions |
| Sales Assistant      | TelegramSession, ProcessedTelegramUpdate              | Unique bot/update and checkout identities, customer-bound sessions and recoverable processing state                                           |
| Analyst              | MarketingResearch, MarketingSource, MarketingAnalysis | Shop-owned evidence, source identifier, URL, observation time and report provenance                                                           |
| Planner              | MarketingPlan, ContentCalendarItem                    | Shop-owned report references, draft review state and ordered calendar dates                                                                   |
| Operations           | Idempotency records, audit and delivery intents       | Unique operation identity, request hash, retry state and correlation ID                                                                       |

Require primary keys, explicit foreign keys and consistent timestamps. Where multiple shops exist use shop-scoped composite references. Restrict deletion of historical records. Prefer BIGINT whole MMK with canonical decimal strings in JSON. Evaluate indexes for shop/status/date and order ID, variant movement chronology, customer order lookup and pending deliveries against query plans.

## Rollout and recovery

Expand additively per feature. Maintain compatible reads and writes during transition. Backfill in resumable batches and reconcile shop counts, balances, movements, totals and history before enforcing new constraints. Rehearse old and new images together. Require explicit approval for any contraction, destructive step or irreversible mapping. Never reset existing data.

CI exercises a fresh database and an upgraded fixture with independent connections. Seed only isolated development data with repeatable keys. Production runs one reviewed migration job under the release lock. Stop rollout on failure, preserve the prior compatible image and inspect migration state before retry. Rehearse restoration separately from application rollback.

## Preorder inspection requirements

Inventory any existing preorder, backorder and waitlist records before adding a new representation. Orders owns shop-scoped references to customer and variant, requested quantity, quote history and consent, status, optional arrival estimate, timestamps, audit and the unique converted order link. Verify positive quantities, nonnegative MMK, a single conversion per request and a durable unique checkout identity. Check indexes for shop/status/creation time, customer history and variant restock lookup. Reconcile waiting and converted records separately from stock and sales. Decide physical schema only after inspection.

## Foundation decision

[Ownership and relationships](DATABASE_ERD.md) supersede the early identity proposal. Use UUIDs, snake_case storage, PascalCase Prisma models, camelCase fields, UTF-8 and timestamptz. Render days in Asia/Yangon. Store future currency in BIGINT whole MMK, serialized as decimal strings. Supabase Auth owns credentials. Nest resolves an immutable verified subject to an application user. Keep a separate privileged migration connection. Enable RLS with no client policies on foundation tables. Use a trusted backend role with explicit privileges and tenant predicates. Never distribute that role to clients.

The additive shop dashboard migration introduces inventory, products, customers and orders. AI usage and marketing require later migrations. Reserve billing boundaries without tables. The first migration assumes an empty application schema. See [inspection results](progress-tracker.md) before deployment.

## Catalog, warehouse and idempotency extension

Migration `20261216010000_catalog_warehouses_commands` is an additive draft. It adds shop-owned product categories and warehouses, associates each existing inventory row and stock movement with a generated per-shop default warehouse, and changes the inventory key to `(business_id, variant_id, warehouse_id)`. It also adds a unique reversal reference to stock movements and an RLS-enabled command-result table keyed by shop, member, operation and a hash of the idempotency key. Existing quantities and movement values are preserved by the SQL backfill.

Prisma validation and client generation pass locally. The migration has not been applied or tested against PostgreSQL. Follow the inspection, backup, clone and upgrade procedure above; verify the default-warehouse backfill and constraints on an isolated copy before any deployment.

## Marketing, AI, Telegram and performance extension

The additive `20261216020000_ai_marketing_telegram_performance` migration adds business-scoped AI request limits and monthly counters, durable AI job states, analyst evidence provenance, saved draft plans, secret-free Telegram configuration and webhook receipts, and performance snapshots. It enables RLS on each new table and adds composite business/member/job foreign keys where records are created by shop members.

AI usage defaults to disabled and measures accepted requests per UTC month, not provider tokens or monetary spend. The database-backed job service supports enqueue, claim and terminal transitions, but there is no worker. Marketing evidence preserves source, URL/identifier, observed time, confidence and metrics; browser-submitted plan evidence is restricted to `USER_SUBMITTED`. Telegram secrets remain in backend environment configuration, and webhook receipts intentionally omit raw update bodies. Performance snapshots carry an explicit import source and evidence; API responses always say `not_verified`. No live provider calls or data verification are implemented.

Before deploying, validate the additive migration against an isolated copy of the inspected database, confirm the runtime role's RLS behavior, reconcile table ownership and retention requirements, and exercise queue concurrency on PostgreSQL. Quota administration, background workers, Telegram message processing and provider ingestion need separate reviewed implementation.

## Telegram chat routing and custom line migration draft (2026-12-28)

20261228000000_telegram_chat_routing adds backend-only RLS chat routing, saved receipt replies and an update-ID lookup index; OrderItem.variantId becomes nullable for custom snapshots. Existing catalog foreign keys and immutable history remain. No migration was applied. A loopback-only read-only catalog inspection was attempted but the configured local database was unavailable. Target inspection, backup/restore rehearsal, RLS grants and migration/concurrency testing remain required before deployment. See [Telegram intake](TELEGRAM_INTAKE.md) for compatibility and reply retention.
