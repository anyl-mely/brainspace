# BrainSpace Backend

M1 Foundation - Express modular monolith.

## Runtime

- Node.js 24.23.0
- npm 11.21.3
- Express 5
- TypeScript
- Zod
- Vitest and Supertest

## Development

From backend/:

    npm ci
    cp -n .env.example .env
    npm run dev

API base: http://localhost:3000/api/v1

Health:

    curl -i http://localhost:3000/api/v1/health

CLIENT_URL contains the allowed frontend origin.
Multiple exact origins may be separated by commas.
Production origins must use HTTPS.

Never commit .env or credentials.

## Quality gate

    npm run format
    npm run check
    npm audit

## Production

    npm run build
    npm start

## Scope

Health is HTTP service liveness only.
Database readiness and authentication are implemented
in the next Foundation tasks (#9 and #10).

The application does not contain mock authentication
or trusted client-provided identities.

## Database and authentication foundation (#9, #10)

Prisma 7 + PostgreSQL 17 + pgvector. The schema models all 26 baseline entities.
Local dev/test use separate databases, volumes, and migration/application roles.
See prisma/schema.prisma and the initial migration for constraints.
Use migrate deploy (never reset a shared DB). Re-run db:grant-local after new local migrations.
Use only synthetic demo data. The seed is local-only and does not create fake stored documents.
Source metadata, cross-owner links, course progress ownership, immutable quiz snapshots and atomic reorder are also enforced by services in the corresponding feature issues.
GET /api/v1/ready checks database availability; GET /api/v1/auth/session verifies a signed token and active persisted session.
Auth skeleton does not issue tokens; registration/login/refresh/logout are #13.
Restrict production DB credentials and use a separate migration role.
Local setup and all test evidence must be verified before closing issues.
