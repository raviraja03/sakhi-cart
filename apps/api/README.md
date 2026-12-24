# Sakhi Cart API

Express 5 + Sequelize 6 + PostgreSQL. Architecture: [docs/BACKEND_ARCHITECTURE.md](../../docs/BACKEND_ARCHITECTURE.md).
Schema: [docs/DATABASE_DESIGN.md](../../docs/DATABASE_DESIGN.md).

## Quick start (no Docker needed)

```
npm install                          # from the repository root
npm run db:local -w apps/api         # terminal 1: real PostgreSQL on 127.0.0.1:55432 (data in apps/api/.local-postgres)
cp apps/api/.env.example apps/api/.env
npm run db:check -w apps/api         # proves connectivity, lists migrations
npm run db:migrate -w apps/api
npm run db:seed -w apps/api          # prints a one-time development password
npm run api:dev                      # terminal 2: http://localhost:4000
```

Background jobs (stock holds, payment expiry and reconciliation, refunds, ledger posting, notifications, reminders,
housekeeping) run inside the API process by default (`RUN_JOBS=true`). In production they run in a separate worker
process: `RUN_JOBS=false` on the API and `npm run worker -w apps/api` (health on 127.0.0.1:4001). Production deployment:
[docs/PRODUCTION_DEPLOYMENT.md](../../docs/PRODUCTION_DEPLOYMENT.md).

With Docker instead: set `POSTGRES_PASSWORD` in a root `.env`, then `docker compose up -d postgres`,
`docker compose run migrate`, `docker compose up -d api`.

## Endpoints (v1)

| | |
|---|---|
| `GET /health`, `/health/ready`, `/health/jobs` (also under `/api/v1`) | liveness; readiness = database up and no pending migrations; background jobs ran recently and without failing |
| `GET /api/v1/categories` | active category tree |
| `GET /api/v1/products`, `/api/v1/products/:slug` | public catalogue (search, filters, sorting, pagination) |
| `/api/v1/auth/*` | register, password and code sign-in, refresh, logout (see [AUTH_SECURITY.md](../../docs/AUTH_SECURITY.md)) |
| `/api/v1/me/*` | profile, password, sessions; customers: addresses and orders |
| `/api/v1/seller/*` | seller workspace: staff, own products and orders |
| `/api/v1/seller/application*`, `/seller-onboarding/options` | seller application, private documents, submission ([SELLER_ONBOARDING.md](../../docs/SELLER_ONBOARDING.md)) |
| `/api/v1/admin/*` | users, roles, seller approval, audit log |
| `GET /api/v1/docs`, `/api/v1/openapi.json` | Swagger UI and the OpenAPI document |

Create the first administrator (production bootstrap; the password comes from the environment, not the command line).
The database needs its roles first: on an empty database run `npm run db:seed:reference` (from the repository root) before this,
or the script stops with "Unknown platform role".

```
ADMIN_PASSWORD="<12+ characters>" npm run admin:create -w apps/api -- --email you@example.com --name "Your Name"
```

## Database commands

| Command | Does |
|---|---|
| `npm run db:migrate` / `db:migrate:status` | apply pending / list migrations (guarded by a PostgreSQL advisory lock) |
| `npm run db:migrate:down` | revert the last migration (`-- --all` for every one; production needs `--confirm-production`) |
| `npm run db:seed` / `db:seed:undo` | run / revert seeders (development samples run only when `NODE_ENV=development`) |
| `npm run db:seed -- --reference-only` | roles, permissions and reference data only, for a real store's database: the sample-data seeders are neither run nor recorded, whatever `NODE_ENV` says, and message wording waits for approval |
| `npm run db:models` | regenerate Sequelize models from the migrated schema |
| `npm run db:check` | connect, print server version and time zone, list migrations |

## Tests

`npm test -w apps/api` runs against a real PostgreSQL. It creates the `sakhi_cart_test` database if it is missing,
refuses to run against any database whose name does not end in `_test`, and applies the migrations itself.
Override the connection with `DATABASE_URL` (CI does).

## Known accepted advisories

`npm audit --omit=dev` reports advisories in libraries that the API uses in a way that does not reach them; the assessment is
in [docs/TESTING_REPORT.md](../../docs/TESTING_REPORT.md), section 6. In short: `uuid` (through Sequelize 6 and exceljs) affects
v3/v5/v6 with a caller-supplied buffer, which neither calls; `unzipper` (through exceljs) affects extracting zip files, and
the API only writes spreadsheets; `glob` (through exceljs's archiver) is not given user input. CI fails on critical advisories.
