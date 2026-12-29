# Ordexa API

**Ordexa** is a retail management platform for online shops in Myanmar. This backend is part of Team 4's Let's Tech Match project and provides the API and business services used by the web app.

> This repository contains the NestJS API. The React web app is maintained in the companion frontend repository. Features and integrations are still under active development; see the audit and progress tracker for verified status.

## What it provides

- NestJS modular API with PostgreSQL persistence through Prisma
- Clerk-backed identity and business membership flows
- Business-scoped shop, profile, employee and invitation operations
- Order, inventory and customer management capabilities
- Platform administration routes with audited changes
- Telegram intake and assistant integrations under active development

The API contract and some provider integrations are still being reconciled and verified. Consult the [API specification](context/API_SPEC.md) and [audit](context/AUDIT.md) before relying on a route or claiming production readiness.

## Tech stack

- Node.js 24 and TypeScript (ESM)
- NestJS 12
- PostgreSQL and Prisma 7
- Clerk for identity
- Vitest and Supertest

## Getting started

### Requirements

- Node.js 24 (see `.nvmrc`)
- npm
- Docker, for the local PostgreSQL service

### Configure the environment

Install dependencies and create a private local environment file:

```sh
npm ci
cp -n .env.example .env
```

Review `.env` and provide a valid `DATABASE_URL` for the local PostgreSQL database. Keep credentials out of source control.

### Start the API

Start the database service and API from the repository root:

```sh
docker compose up -d db
npm run start:dev
```

The API listens on port `3000` by default. Health endpoints are available at `/health/live` and `/health/ready`; readiness also checks the database connection.

## Development

```sh
npm run lint
npm run typecheck
npm test
npm run test:e2e
npm run build
```

Prisma schema or client work may require regenerating the client with `npx prisma generate`. Database migrations should only be applied to the intended local or test database after checking the configured connection.

## Project documentation

- [Architecture](context/ARCHITECTURE.md)
- [Development guide](context/DEVELOPMENT.md)
- [API contract and adoption](context/API_SPEC.md)
- [Business rules](context/BUSINESS_RULES.md)
- [Database design](context/DATABASE_DESIGN.md)
- [Testing strategy](context/TESTING.md)
- [Deployment](context/DEPLOYMENT.md)
- [Audit and implementation status](context/AUDIT.md)
- [Progress tracker](context/progress-tracker.md)
- [Repository contribution guidance](AGENTS.md)
