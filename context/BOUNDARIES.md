# Module ownership and dependency matrix

Proposed business dependencies flow from consumer to exported contract. Every module can use its own repositories and approved infrastructure ports. A verified actor and shop scope accompany private operations.

| Owner             | Records or decisions                                               | Allowed business contracts                                                                       |
| ----------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Admin             | Platform access only, orchestrates via public contracts            | Users, Businesses, Memberships, Settings, Audit Logs, AI Usage, Analytics                        |
| Businesses        | Shop lifecycle and status history                                  | None                                                                                             |
| Memberships       | Staff and invitations                                              | Users, Businesses                                                                                |
| Settings          | Approved platform configuration versions                           | None                                                                                             |
| Audit Logs        | Append-only admin and shop events                                  | None                                                                                             |
| AI Usage          | Future metering and limits                                         | Memberships at the boundary                                                                      |
| Users             | Supabase subject, account state and history                        | None                                                                                             |
| Auth              | Supabase verification, session revocation and identity checks      | Admin                                                                                            | Platform access only, orchestrates via public contracts | Users, Businesses, Memberships, Settings, Audit Logs, AI Usage, Analytics |
| Businesses        | Shop lifecycle and status history                                  | None                                                                                             |
| Memberships       | Staff and invitations                                              | Users, Businesses                                                                                |
| Settings          | Approved platform configuration versions                           | None                                                                                             |
| Audit Logs        | Append-only admin and shop events                                  | None                                                                                             |
| AI Usage          | Future metering and limits                                         | None                                                                                             |
| Users             |
| Business Profile  | Shop settings, owner association and marketing context             | Admin                                                                                            | Platform access only, orchestrates via public contracts | Users, Businesses, Memberships, Settings, Audit Logs, AI Usage, Analytics |
| Businesses        | Shop lifecycle and status history                                  | None                                                                                             |
| Memberships       | Staff and invitations                                              | Users, Businesses                                                                                |
| Settings          | Approved platform configuration versions                           | None                                                                                             |
| Audit Logs        | Append-only admin and shop events                                  | None                                                                                             |
| AI Usage          | Future metering and limits                                         | None                                                                                             |
| Users             |
| Products          | Categories, catalog, variants, SKU and price snapshots for quoting | None                                                                                             |
| Inventory         | Stock, adjustments and immutable movements                         | Products for variant validation                                                                  |
| Customers         | Shop customer records and verified channel bindings                | None                                                                                             |
| Orders            | Items, snapshots, totals, history and transitions                  | Products, Customers, Inventory                                                                   |
| Analytics         | Read-only, scoped sales and inventory summaries                    | Orders, Products, Inventory, Customers read contracts and Auth, Memberships for access                                                       |
| Sales Assistant   | Bot sessions, verified updates, checkout and handover              | Auth and Memberships at the boundary, Business Profile, Products, Inventory reads, scoped Customers, Orders create and own-status only |
| Marketing Analyst | Research, dated public sources and analyses                        | Auth and Memberships at the boundary, AI Usage quotas and jobs, Business Profile, approved Products summaries |
| Marketing Planner | Draft strategies, budgets and calendar items                       | Auth and Memberships at the boundary, AI Usage quotas and jobs, Business Profile, Products, Analytics and Marketing Analyst read contracts |
| Health            | Liveness and readiness                                             | Database probe only                                                                              |
| Notifications     | Delivery attempts for committed messages                           | Committed event payloads only                                                                    |

Auth and authorization guards are composed at the HTTP boundary. Pass actor context into services so authorizing an action never requires a reverse module import. Inventory accepts a transaction context through its public write contract. Only Inventory repositories change balances. Analytics receives read DTOs. Controllers and other modules never receive Prisma delegates.

## Enforcement plan

Export only module registration and narrow service contracts through index.ts. test/integration/boundaries.spec.ts resolves NodeNext .js imports and rejects private module paths, imports outside the matrix and static cycles in the Vitest CI run. Add Prisma ownership checks with the database implementation. Include fixtures for forbidden direct model access, analytics writes and assistant confirmation. Check Nest module wiring during bootstrap. Avoid forwardRef by composing the use case in the consuming module.

The former shop, catalog, dashboard and telegram module registrations now use business-profile, products, analytics and sales-assistant. Telegram-specific handlers and transport retain their channel names. Never duplicate providers or state when introducing an alias.

## Telegram staff catalog intake

The explicitly authorized Telegram Add Product use case invokes the Products createTelegramProduct public contract and Inventory initializeStock contract in one receipt transaction. Sales Assistant owns session parsing and verifies the paired active member; Products owns catalog writes and Inventory remains the sole balance/movement writer. This extends the prior read-only Assistant-to-Inventory scope only for initial product stock.
