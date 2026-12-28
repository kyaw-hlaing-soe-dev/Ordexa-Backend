# Ordexa modular monolith

[Audit](AUDIT.md) records current behavior. This design targets multiple independent shops, one NestJS process, one PostgreSQL database and a separately released React SPA. Keep business identifiers and verified ownership throughout. No distributed transaction or additional queue service is required for the initial design.

```mermaid
flowchart TD
  Admin[Super Admin] --> Platform[Admin API with MFA]
  Platform --> Shop
  Platform --> DB
  Web[React SPA] --> HTTP[NestJS REST and guards]
  Telegram --> Webhook[Verified webhook or local polling]
  Webhook --> Assistant[Sales Assistant]
  HTTP --> Shop[Shop modules]
  HTTP --> Assistant
  Assistant --> Shop
  Shop & Assistant --> DB[(PostgreSQL)]
```

## Administration

One NestJS process serves separate platform, business and webhook routes. Clerk verifies workspace identity. NestJS authorizes each request against current PostgreSQL records. See [authorization](AUTHORIZATION.md) and [ownership](DATABASE_ERD.md). Platform roles never imply shop access.

## Proposed layout

- src/main.ts and app.module.ts compose the server and wire exported contracts. Keep NodeNext ESM imports and strict TypeScript.
- src/config validates environment before listening. src/common holds transport guards, decorators, request IDs, filters, pipes and redacted logging interceptors.
- src/modules contains the [owners](BOUNDARIES.md). Controllers translate HTTP. Application services orchestrate domain rules, repositories and exported ports. Keep simple modules flat. Orders merits DTOs, a transition policy, repositories, services, a contract and tests.
- src/infrastructure implements infrastructure adapters. Keep business decisions in owner modules. Reuse outbox scaffolding for short, bounded database-backed retries if needed.
- prisma owns the schema, reviewed migrations and development seed. Keep test/integration and test/e2e, scripts, contracts and context as existing roots.

## Active boundaries

AdminQueries reads platform data. AdminRepository performs audited commands and checks the acting administrator inside the transaction. Historical settings remain immutable. The settings reader removes retired keys before validating the current shape.

Orders checks payment and transition rules before changing stock through Inventory. Refund completion consumes the approved quote once. The caller persists the outcome and event within the same transaction. The Dashboard and Sales Overview remain available.

See [retirement and recovery](RETIREMENT.md) for the data migration, compatibility and recovery procedure.
