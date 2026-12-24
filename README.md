# Sakhi Cart

Multi-vendor Indian marketplace for women entrepreneurs, Self Help Groups (SHGs), artisans, and
handmade, ODOP and GI-tagged products.

> Empowering Indian women through commerce, visibility and opportunity.

Product and technical requirements live in [Sakhi_Cart_PRD.md](Sakhi_Cart_PRD.md) and
[Sakhi_Cart_TRD.md](Sakhi_Cart_TRD.md). They are the source of truth.

## Delivery plan

| Milestone | Scope | Status |
|---|---|---|
| 1 | Premium client-demo customer website (demo data, no production backend) | In progress: phases 1 to 6 complete (design system, homepage, catalogue, demo shopping flow, supporting pages, final QA and deployment preparation). Not yet deployed to a server |
| 2 | Production marketplace: customer site, seller/SHG dashboard, admin panel, Node/Express API, PostgreSQL | Built and reviewed for production readiness (phases 1 to 10). Not yet deployed: needs a server, domain, approved policies and live payment approval. See [docs/OPERATIONS_CHECKLIST.md](docs/OPERATIONS_CHECKLIST.md) |

See [docs/PROJECT_PROGRESS.md](docs/PROJECT_PROGRESS.md) for phase-by-phase status.

## Stack

JavaScript (ES2022+). Front ends: React, Vite, Tailwind CSS 3, React Router, React Query, Lucide icons.
Backend: Node.js 24, Express 5, PostgreSQL 16 with Sequelize, Zod validation, Razorpay (test mode until approved).
TypeScript, MongoDB and Next.js are intentionally not used.

## Getting started

Requires Node.js 24 (production and CI use Node 24 LTS).

```bash
npm install            # installs all workspaces from the repo root
npm run dev            # API :4000, storefront :5173 and admin :5175 together (Ctrl+C stops all)
npm run dev -- api storefront   # only the apps named
npm run storefront:dev # storefront only
npm run build          # production build -> apps/storefront/dist
npm run preview        # serve the production build
npm run lint           # ESLint
npm test               # Vitest unit tests
npm run db:local       # local PostgreSQL for the API (see apps/api/README.md)
npm run test:e2e       # browser tests: buyer, seller, admin and accessibility (needs db:local)
```

API tests: `npm test -w apps/api`. API documentation (Swagger) is served at `/api/v1/docs` when `SWAGGER_ENABLED=true`.

Open `/style-guide` in the running dev server to see the design system (dev only).

## Deployment

Production marketplace: [docs/PRODUCTION_DEPLOYMENT.md](docs/PRODUCTION_DEPLOYMENT.md) (API, worker, PostgreSQL, backups, Nginx,
rollback), [docs/OPERATIONS_CHECKLIST.md](docs/OPERATIONS_CHECKLIST.md) (known issues and routines) and
[docs/TESTING_REPORT.md](docs/TESTING_REPORT.md) (what was tested). The API environment template is
`deploy/api/api.env.production.example`.

Milestone 1 demo: the storefront builds to static files for Nginx on a Linux VPS. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for server setup, domain and SSL, deployment, rollback and the launch checklist. Files: `deploy/` (Nginx config, deploy, rollback, verify and test scripts) and `apps/storefront/.env.production.example` (build-time settings). The site is a demo and tells search engines to ignore it until `VITE_ALLOW_INDEXING=true`.

## Repository layout

```
apps/storefront/     React + Vite customer website and seller/SHG dashboard
apps/admin/          React + Vite admin panel
apps/api/            Express API, migrations, seeders, background worker, tests
deploy/              Nginx, PM2, release, rollback, backup and restore scripts
e2e/                 Playwright end-to-end tests and their runner
docs/                Architecture, guides, deployment, testing report and operations checklist
logo-1.jpg           Supplied wide logo artwork (source, do not edit)
logo-2.jpg           Supplied square logo artwork (source, do not edit)
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/BACKEND_ARCHITECTURE.md](docs/BACKEND_ARCHITECTURE.md).

## Logo assets

The supplied logos are raster artwork and are only resized, never cropped through, redrawn or re-lettered.
Regenerate the optimised derivatives with `npm run logos -w apps/storefront`.

## Configuration

Environment-specific settings use `VITE_*` variables. Copy `apps/storefront/.env.example` to
`.env.local`. Nothing secret belongs in a `VITE_*` variable: they are bundled into the browser build.

## Demo data

The Milestone 1 demo build uses clearly labelled sample data. Against the API, sample sellers and products exist only in
development databases (development-only seeders); production starts with reference data only.
