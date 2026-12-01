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
| 2 | Production marketplace: customer site, seller/SHG dashboard, admin panel, Node/Express API, PostgreSQL | Not started |

See [docs/PROJECT_PROGRESS.md](docs/PROJECT_PROGRESS.md) for phase-by-phase status.

## Stack

JavaScript (ES2022+), React, Vite, Tailwind CSS 3, React Router, Lucide icons.
Milestone 2 adds Node.js, Express and PostgreSQL. TypeScript, MongoDB and Next.js are intentionally not used.

## Getting started

Requires Node.js 20 or newer.

```bash
npm install            # installs all workspaces from the repo root
npm run dev            # storefront at http://localhost:5173
npm run build          # production build -> apps/storefront/dist
npm run preview        # serve the production build
npm run lint           # ESLint
npm test               # Vitest unit tests
```

Open `/style-guide` in the running dev server to see the design system (dev only).

## Deployment

The storefront builds to static files for Nginx on a Linux VPS. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for server setup, domain and SSL, deployment, rollback and the launch checklist. Files: `deploy/` (Nginx config, deploy, rollback, verify and test scripts) and `apps/storefront/.env.production.example` (build-time settings). The site is a demo and tells search engines to ignore it until `VITE_ALLOW_INDEXING=true`.

## Repository layout

```
apps/storefront/     React + Vite customer website (Milestone 1)
docs/                Architecture, progress tracking and implementation notes
logo-1.jpg           Supplied wide logo artwork (source, do not edit)
logo-2.jpg           Supplied square logo artwork (source, do not edit)
```

Milestone 2 adds `apps/api`, `apps/seller-portal`, `apps/admin-portal` and shared `packages/`.
See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Logo assets

The supplied logos are raster artwork and are only resized, never cropped through, redrawn or re-lettered.
Regenerate the optimised derivatives with `npm run logos -w apps/storefront`.

## Configuration

Environment-specific settings use `VITE_*` variables. Copy `apps/storefront/.env.example` to
`.env.local`. Nothing secret belongs in a `VITE_*` variable: they are bundled into the browser build.

## Demo data

Milestone 1 uses clearly labelled sample data. No payments are processed and no orders are created.
