# Backend architecture (Milestone 2)

A modular monolith, as recommended by TRD section 3: one Express API, one PostgreSQL database, clear module boundaries.
The API lives in [apps/api](../apps/api). Database design is in [DATABASE_DESIGN.md](DATABASE_DESIGN.md).

## Decisions

| Decision | Choice | Reason |
|---|---|---|
| Runtime | Node.js 20 LTS, ES modules, JavaScript only | Mandated. `engines: >=20`. |
| Web framework | Express 5 | Forwards rejected promises to the error handler, so no `try/catch` wrapper in every route. |
| ORM | **Sequelize 6** | Chosen in the Milestone 2 brief. This replaces the "Prisma" note recorded in `ARCHITECTURE.md` during Milestone 1, which was a placeholder and had no code behind it. One ORM only (TRD 2). |
| Schema management | Plain SQL migrations run by Umzug | Reviewable, exact DDL (partial indexes, generated columns, triggers, `CHECK`s) that Sequelize's migration DSL cannot express. Sequelize is the ORM for queries and transactions; it never defines or syncs the schema. |
| Models | Generated from the migrated schema (`npm run db:models`) | Cannot drift: `tests/models.test.js` compares every model column with the database. |
| Validation | Zod (same library as the storefront) | `validate({ params, query, body })` middleware; unknown keys rejected; parsed values on `req.valid`. |
| Logging | pino + pino-http | JSON in production, pretty in development. Secrets redacted; query strings are not logged. |
| API docs | OpenAPI 3.0.3 + Swagger UI | `/api/v1/docs` and `/api/v1/openapi.json`. Off by default in production. A test calls every documented path. |
| Money / time | Integer paise, UTC timestamps | See DATABASE_DESIGN.md. |

## Layout

```
apps/api/
  src/
    server.js            start, graceful shutdown (readiness flips to 503 first), crash handlers
    app.js               middleware order and route mounting (createApp() so tests need no port)
    config/              env.js (Zod-validated, fails fast), load-env.js, logger.js
    db/                  sequelize.js, schemaStatus.js, models/ (domains.js, definitions/*, relations.generated.js, index.js)
    middleware/          requestId, requestLogger, security (helmet, CORS, rate limit, JSON-only, no-store), authenticate, authorize, trustedOrigin,
                         validate, errorHandler
    modules/             health/, categories/, products/, auth/, me/, seller/, admin/, audit/  (routes + schemas + service per module)
    docs/openapi.js
    utils/               ApiError, response envelope, pagination
  database/
    migrations/*.sql    -- migrate:up / -- migrate:down in one file
    seeders/            001 roles and permissions, 002 reference data, 003 development sample data
    migrator.js, cli.js
  scripts/              generate-models.js, local-postgres.js
  tests/                node:test + supertest against a real PostgreSQL
```

Rules for new modules (TRD 6): thin route handler, Zod schema, service holds business rules and transactions, no seller
or customer ID is ever taken from the request when the token already says who the caller is.

## Request pipeline

`requestId` -> `requestLogger` -> `compression` -> `CORS` (allowlist) -> security headers -> `no-store` ->
(`/api/v1` only: rate limit -> JSON-content-type check -> `express.json` with a size cap) -> route -> `validate` ->
service -> response envelope. Anything thrown goes to `errorHandler`, which returns the TRD 10.1 envelope with a stable
`error.code` and the request ID. Unexpected errors become a generic `500 INTERNAL_ERROR`; messages, SQL and stack traces
are logged, never returned.

```json
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "Please correct the highlighted fields.",
  "fields": { "query.pageSize": "Too big: expected number to be <=100" } }, "meta": { "requestId": "..." } }
```

Known mappings: validation 400, bad JSON 400, wrong content type 415, oversized body 413, CORS 403, not found 404,
unique or foreign-key violation 409, failed `CHECK` or model validation 422, rate limit 429, database down 503.

## Security measures in place

- Authentication and authorization: JWT access tokens backed by revocable sessions, rotating HttpOnly refresh cookies, OTP and login throttling, permission middleware and seller / customer tenant scoping. Full description: [AUTH_SECURITY.md](AUTH_SECURITY.md).
- Helmet with a `default-src 'none'` policy for API responses (Swagger UI gets its own, narrower exception), no
  `X-Powered-By`, `Referrer-Policy: no-referrer`, HSTS in production, `Cache-Control: no-store` on API responses
  (public catalogue GETs opt in to short caching).
- CORS allowlist from `CORS_ORIGINS`; `*` is refused at startup in production. Credentials allowed for the future
  refresh-cookie flow.
- Rate limiting on `/api/v1` (in-memory now; **switch to the Redis store before running more than one API instance**).
- Body size limit, JSON-only bodies, strict query/body schemas, parameterised queries throughout; the one raw SQL
  fragment (full-text search) uses `sequelize.escape` and is covered by an injection test.
- Config: all secrets come from environment variables; `.env` is git-ignored; production refuses to start without a
  database setting; the database URL is never logged; the Docker image runs as a non-root user with a read-only
  filesystem and no capabilities.
- Public catalogue visibility is enforced in the query (only `ACTIVE` products of `ACTIVE` sellers) and only
  administrator-verified provenance is exposed.

## Environments

| | development | test | production |
|---|---|---|---|
| Config source | `apps/api/.env` (git-ignored) | `tests/setup.js` (never reads `.env`) | real environment variables only |
| Log | pretty, `debug` | silent | JSON, `info` |
| Swagger | on | on | off unless `SWAGGER_ENABLED=true` |
| Seed data | reference + development samples | reference only (tests build their own rows) | reference only |
| Safety | | refuses any database not named `*_test` | `migrate:down` and `seed:undo` need `--confirm-production` |

Variables are documented in [apps/api/.env.example](../apps/api/.env.example) and validated in
[apps/api/src/config/env.js](../apps/api/src/config/env.js).

## Running it

```
npm run db:local -w apps/api       # real PostgreSQL on 127.0.0.1:55432, no Docker needed (separate terminal)
cp apps/api/.env.example apps/api/.env
npm run db:migrate -w apps/api
npm run db:seed -w apps/api
npm run api:dev                    # http://localhost:4000/api/v1/docs
npm run api:test
```

Docker: `docker-compose.yml` (PostgreSQL 16 + API, migrations as an explicit one-off `migrate` service) and
[apps/api/Dockerfile](../apps/api/Dockerfile). **They were written but not run**, because Docker is not installed on the
build machine; see PROJECT_PROGRESS.md.

## Not built yet (planned, in this order)

1. Remaining auth items: OTP delivery provider, admin MFA enrolment, password reset (see [AUTH_SECURITY.md](AUTH_SECURITY.md)).
2. Customer endpoints: profile, addresses, cart, checkout quote, order creation with stock reservation and idempotency.
3. Payment gateway adapter and verified webhooks (provider not yet chosen).
4. Seller and admin endpoints (applications, document upload with signed URLs, moderation, fulfilment, settlements).
5. Background worker (reservation expiry, notifications, reconciliation) and Redis (rate-limit store, queues).
6. Wiring the storefront's mock API module to `/api/v1`.
