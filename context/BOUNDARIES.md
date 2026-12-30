# Module ownership and dependency matrix

Use module index files for cross-module calls. The dependency allowlist lives in `test/integration/boundaries.spec.ts`.

| Owner | Responsibility |
| --- | --- |
| Auth and Memberships | Verify identity, active shop membership, roles and invitations. |
| Admin | Separate read queries from locked writes. Require MFA and preserve audit history. |
| Business Profile | Own shop preferences and configuration. |
| Products | Expose catalog lookup and Telegram product creation contracts. |
| Inventory | Write stock balances and immutable movements. |
| Customers | Own profiles, addresses and order associations. |
| Orders | Own transitions, payment and refund rules, order history and sales reports. |
| Analytics | Read dashboard summaries for the selected shop. |
| Sales Assistant | Validate Telegram receipts and pairing, then call public order and catalog contracts. |
| Health | Report liveness and readiness. |

Auth and authorization guards are composed at the HTTP boundary. Pass actor context into services so authorizing an action never requires a reverse module import. Inventory accepts a transaction context through its public write contract. Only Inventory repositories change balances. Analytics receives read DTOs. Controllers and other modules never receive Prisma delegates.

## Enforcement plan

Export only module registration and narrow service contracts through index.ts. test/integration/boundaries.spec.ts resolves NodeNext .js imports and rejects private module paths, imports outside the matrix and static cycles in the Vitest CI run. Add Prisma ownership checks with the database implementation. Include fixtures for forbidden direct model access, analytics writes and assistant confirmation. Check Nest module wiring during bootstrap. Avoid forwardRef by composing the use case in the consuming module.

The former shop, catalog, dashboard and telegram module registrations now use business-profile, products, analytics and sales-assistant. Telegram-specific handlers and transport retain their channel names. Never duplicate providers or state when introducing an alias.

## Telegram staff catalog intake

The explicitly authorized Telegram Add Product use case invokes the Products createTelegramProduct public contract and Inventory initializeStock contract in one receipt transaction. Sales Assistant owns session parsing and verifies the paired active member; Products owns catalog writes and Inventory remains the sole balance/movement writer. This extends the prior read-only Assistant-to-Inventory scope only for initial product stock.
