# Testing report: Milestone 2 production readiness

Date: 18 December 2026. Branch `milestone-2-phase-10-production-readiness`. Run on the development machine (Windows 11, Node 26, local PostgreSQL 19; Microsoft Edge for the browser tests). CI runs the same suites on Node 24 and PostgreSQL 16 (`.github/workflows/`).

This report records what was tested, the results, the problems found and fixed during the review, and what has **not** been verified. It goes with [PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md) and [OPERATIONS_CHECKLIST.md](OPERATIONS_CHECKLIST.md).

## 1. Summary

| Suite | What it covers | Result |
|---|---|---|
| API (`npm test -w apps/api`) | Unit, integration and API tests against a real PostgreSQL: auth, roles, isolation, catalogue, cart, checkout, payments, refunds, inventory, finance, onboarding, notifications, CMS, SEO, migrations, jobs, security | **342 passed, 0 failed** (99 suites, 12 min, serial) |
| Storefront (`npm test -w apps/storefront`) | Components, pages, data layer, live API adapters, seller dashboard | **493 passed, 0 failed** (39 files) |
| Admin panel (`npm test -w apps/admin`) | Pages, permissions in the UI, forms | **46 passed, 0 failed** (12 files) |
| End to end (`npm run test:e2e`) | Real builds, real API and database, a stand-in payment gateway, Edge | **9 passed, 0 failed** |
| Accessibility (axe-core, in the end-to-end suite) | WCAG 2.2 A/AA rules on 21 storefront, seller and admin pages | **No serious or critical violations** |
| Nginx (`deploy/test-nginx-live.sh`) | Live and admin site configs in real nginx 1.24 | **24 of 24 checks passed** |
| Lint (all three apps) | ESLint | Clean (one older fast-refresh warning in the storefront) |
| Performance (`apps/api/scripts/perf-check.js`) | 16 endpoints on 30,000 products and 60,000 orders | See section 7 |
| Dependency audit | `npm audit --omit=dev` | 2 high, 12 moderate, assessed as not reachable (section 6) |
| Backup and restore | `deploy/db/backup.sh`, `restore-test.sh` | **Not run** (section 5) |

## 2. End-to-end tests

`npm run test:e2e` (`e2e/run.mjs`) creates a fresh `sakhi_cart_e2e` database, migrates and seeds it, and builds the storefront and admin panel exactly as for production (`VITE_API_BASE_URL=/api/v1`). It then starts the API and both sites, and runs Playwright. Payments go to a local stand-in for Razorpay's API (`e2e/fake-razorpay.mjs`) that signs its responses with test-only keys. The API verifies those signatures exactly as it verifies Razorpay's. No real payment is made or simulated against Razorpay.

| Test | What it proves |
|---|---|
| Smoke | API ready, both sites served |
| Visitor browses | Home, shop, category, search, product page from live data, no errors |
| Customer checks out | Signs in, adds to cart, enters an address. The first payment is declined ("No money was taken"; order stays awaiting payment). The retry is paid. The **server** confirms it: order PAID, exactly one captured payment equal to the order total, available stock down by exactly one |
| Another customer cannot open that order | 401/404 for anyone but the owner |
| Seller fulfils | Seller signs in, confirms, packs, hands over with a tracking number, marks delivered. The database matches each step. Another seller's order is not found. The customer sees "Delivered" |
| Super admin | Sign-in is written to the audit log; finds and opens the order; customer list |
| Order-operations staff | Can open orders, but finance, settings, sellers and notifications show "You do not have access" |
| Accessibility, storefront | 14 pages incl. cart, sign-in, checkout and account |
| Accessibility, seller and admin | Seller home, orders, products; admin dashboard, orders, sellers, products |

Each test also fails on any console error or failed request (other than an expected 401 from the anonymous session check).

### Problems the end-to-end tests found, now fixed

| Problem | Effect on users | Fix |
|---|---|---|
| A product whose only option had one value (e.g. "Medium") could not be added to the cart until the shopper clicked that single choice. The message read "Please choose a option." | Shoppers stuck on single-variant products | A group with one value starts chosen; the message says "an option" (`useVariantSelection.js`, with tests) |
| After a declined payment the "Pay ₹… now" button stayed disabled and the order summary vanished. The emptied cart changed the price-quote key, and the quote is not refetched once an order exists | Customers could not retry payment on the checkout page (only later from their account) | Keep the last quote; the pay-again button no longer depends on it (`LiveCheckoutPage.jsx`) |
| The notification area had an `aria-label` without a role | Screen readers: invalid ARIA on every page | `role="region"` |
| Marigold badge text was 4.4:1 on its tinted background | Below WCAG AA contrast (4.5:1) | Text colour darkened to 5.0:1 (storefront and admin tokens) |
| An empty "#reviews" link when a product has no rating | A link with no name for screen readers | Rendered only with a rating |

## 3. Security review and tests

| Area | Evidence |
|---|---|
| Authentication | `auth.flows`, `auth.unit`, `sessions`: password and OTP sign-in, lockout, uniform errors for wrong password and unknown user, token tampering, `none` algorithm, expiry, refresh rotation, revocation, password change revokes other sessions |
| Roles and permissions | `security.test.js` walks **every** registered route. Every `/admin`, `/seller`, `/me` and `/checkout` route answers 401 without a token. A platform role with no permissions gets 403 on every admin route (four routes that filter inside the handler were checked by behaviour). Customer tokens get 403 on seller and admin routes; seller tokens on admin routes |
| Seller tenant isolation | `isolation.test.js`, `seller/portal.test.js`, `finance/marketplace.test.js`: products, orders, staff, statements and payouts of other sellers give 404/empty. A forged `X-Seller-Id` is ignored. Mass assignment is refused. A suspended seller is cut off with an unexpired token |
| Customer order privacy | `isolation.test.js` and end-to-end: own orders only, 404 on another customer's order, addresses and sessions scoped |
| SQL injection | All SQL uses bound parameters. `security.test.js` sends injection strings to search, sort, filters and paging; the answers are 200 or 400 and equal the results for the same text without punctuation |
| XSS | React escapes output; the server page renderer escapes titles, descriptions and JSON-LD (`seo.test.js`); CSP and security headers checked |
| CSRF | The API authenticates with bearer tokens only. The refresh cookie is `SameSite=Strict` and its endpoints check `Origin`. A cookie alone cannot change data (401); a foreign `Origin` cannot refresh (403); form posts get 415 |
| Rate limiting | API: general limit, sign-in and OTP limits, upload limit; **new in this phase** per-client search and per-customer checkout and payment limits (`SEARCH_RATE_LIMIT_MAX`, `CHECKOUT_RATE_LIMIT_MAX`). Nginx: edge limits on sign-in and the API (tested in nginx), none on the payment webhook |
| File uploads | Size limits, type detected from content (not the name), images re-encoded (strips embedded content), documents stored privately outside the web root and served only to authorised users (`onboarding`, `catalogue` tests). No malware scan (OPERATIONS_CHECKLIST S2) |
| Webhook signatures | HMAC on the raw body; bad signatures refused; duplicates ignored by event id (`checkout.test.js`) |
| Secrets | No secrets in the repository; `.env` files are ignored; production refuses missing or weak secrets, `*` CORS, and live Razorpay keys unless `PAYMENTS_LIVE_APPROVED=true` (`env.test.js`); outside production, live keys are always refused. Error responses carry no stack traces or SQL (`security.test.js`) |
| Admin audit logging | Sign-ins and privileged changes (orders, refunds, sellers, products, finance, settings, roles) are recorded with before and after values; checked in the API tests and in the end-to-end admin test |

## 4. TRD 15.1 critical scenarios

| Scenario | Tests |
|---|---|
| Seller A never reads or modifies Seller B's products, orders, documents or settlements | `isolation.test.js` (products read and write, orders, staff), `onboarding.*` (documents), `finance/marketplace.test.js` ("nothing of anyone else"), end-to-end seller test |
| A customer cannot view another customer's order by changing the ID | `isolation.test.js`, end-to-end "another customer cannot open that order" |
| Client-side price tampering does not change the amount payable | `checkout.test.js` "prices on the server … a stale total is refused"; the gateway order is created from the server total (`AMOUNT_MISMATCH` guard); `shop.test.js` revalidation |
| Two customers racing for the last unit cannot both buy it | `checkout.test.js` "never oversells", `catalogue.test.js` "never sells the last unit twice" |
| Duplicate payment webhooks do not duplicate confirmation, stock or ledger | `checkout.test.js` "confirms through signed webhooks once … ignores duplicates", "refunds a second payment for an already paid order"; ledger idempotency in `finance/marketplace.test.js` |
| Failed or abandoned payment releases stock on expiry | `checkout.test.js` "cancels unpaid orders after the deadline … refunds a payment that arrives late"; `jobs.test.js` runs the real sweeper |
| Partial fulfilment and partial refunds keep totals and finance correct | `checkout.test.js` partial then full cancellation refunds, refunds capped at the captured amount; `finance/calculations.test.js` and `finance/marketplace.test.js` partial refunds |
| Only finance roles approve or mark settlements paid | `finance/marketplace.test.js` (second-person approval, pay once), `constraints.test.js` (database refuses PAID without approval and reference), `security.test.js` (permission-less role gets 403) |
| Unverified GI/ODOP claims never show as verified | `api.test.js` "only VERIFIED provenance", catalogue claim tests, storefront `ProvenanceBadges.test.jsx` |

During this review `checkout.test.js` "never oversells" failed once. The losing customer was refused correctly, but by the cart check (`CART_CHANGED`, "is out of stock") rather than the stock hold (`OUT_OF_STOCK`); which one refuses depends on timing. The test now accepts either, as long as the reason is stock. The invariant (one order, one unit reserved) never failed.

## 5. Backup and restore

**Not yet run end to end.** `deploy/db/backup.sh` and `deploy/db/restore-test.sh` were written for the server and reviewed, but have not been executed. This machine's PostgreSQL is version 19, whose dumps the available PostgreSQL 16 tools cannot read. Starting a separate PostgreSQL 16 instance for the test is awaiting approval. Until it runs, item I3 in the operations checklist stays open. In any case, the first backup and restore test on the server itself is part of the launch checklist (PRODUCTION_DEPLOYMENT section 9).

Migrations, which a restore relies on, were verified separately:
- from an empty database (the development database here, 0001 to 0020, and every end-to-end and performance run);
- with up and down for each migration (`migrations.test.js`).

## 6. Dependency audit

`npm audit --omit=dev` (production dependencies only) on 18 December 2026: **2 high, 12 moderate**. All of them arrive through four libraries:

| Advisory | Comes from | Why it is not reachable here | Action |
|---|---|---|---|
| unzipper ≤ 0.12.4 (high): zip slip when **extracting** archives | exceljs 4.4.0 (spreadsheet export; its latest release) | The API only **writes** XLSX reports. It never opens a zip or spreadsheet, and never one from a user | Replace exceljs or upgrade when a fixed release appears; never use it to read uploads |
| uuid < 11.1.1 (moderate): buffer bounds in v3/v5/v6 **with a caller-supplied buffer** | Sequelize 6, exceljs | Both call v1/v4 without a buffer | Revisit with Sequelize 7 |
| glob ≤ 14.0.5 (moderate): `ignore` patterns with braces in the root path | archiver (inside exceljs), rimraf | Never given user input; not used with `ignore` | None |
| semver 7.0–7.8.5 (moderate): ReDoS on crafted version ranges | umzug (the migration runner) | Only parses its own package versions, at migration time | None |

Forcing newer versions with npm `overrides` was tried and backed out. The npm in use did not resolve them cleanly: packages went missing and Sequelize failed to load. A global semver override would also break Babel, which needs semver 6. CI prints the full audit on every run and fails on any critical advisory (`.github/workflows/api.yml`). Re-check this table whenever that output changes.

## 7. Performance

`apps/api/scripts/perf-check.js` builds a throwaway database:
- 300 sellers, 30,000 products (10 % awaiting review), 30,000 customers;
- 60,000 paid orders, one customer with 1,200 orders and one seller with about 235.

It then times 16 endpoints through the API in-process: 40 requests each after a warm-up, no HTTP cache. It also records large tables read by sequential scan. Before and after this review's fixes (milliseconds):

| Endpoint | p50 before | p95 before | p50 after | p95 after | Notes |
|---|---:|---:|---:|---:|---|
| Home page data (categories) | 158 | 258 | 155 | 184 | Category counts scan products; sent with Cache-Control 30 s |
| Product page | 13 | 101 | 14 | 138 | |
| Category listing with facets | 171 | 221 | 162 | 289 | Facet counts scan the category's products |
| Category listing, price order, page 5 | 193 | 309 | 156 | 167 | |
| Full-text search | 47 | 78 | 41 | 84 | Index |
| Misspelt search (fallback) | — | — | 741 | 822 | Trigram index; slow on this data because generated titles reuse 12 words (thousands of near matches). Runs only when exact search finds nothing. Re-measure on real data |
| Search suggestions | — | — | 59 | 65 | ("—": refused by the new search limit in the first run; the limit is now configurable) |
| Sitemap (all public URLs) | 387 | 521 | 349 | 392 | Reads every product by design; Cache-Control one hour |
| Customer: my orders (1,200) | 20 | 91 | 11 | 62 | Index |
| Seller: orders list | 29 | 39 | 19 | 66 | Index |
| Seller: dashboard summary | 37 | 273 | 38 | 196 | |
| Admin: orders, delivered, page 1 | 34 | 41 | 24 | 27 | |
| **Admin: order search by customer e-mail** | **335** | **541** | **142** | **166** | Fixed: query rewritten + trigram indexes (migration 0019) |
| **Admin: dashboard (30 days)** | **453** | **1,391** | **265** | **738** | Fixed: trend reads only the period (existing index); lifetime totals still read every order |
| Admin: sales report (one year) | 644 | 816 | 202 | 221 | |
| Admin: products awaiting review | 29 | 1,299 | 15 | 26 | The first run's p95 was a one-off (no scan either time) |

At launch volumes (hundreds of products and orders) every endpoint is far below these figures. With growth, the next steps are:
- cache the admin dashboard's lifetime totals;
- keep category facet counts in a summary table;
- watch the slow-query log (OPERATIONS_CHECKLIST weekly routine).

**Index review.** Every list a customer, seller or admin pages through uses an index: orders by customer, status, payment status, placed date and seller; products by status, category, seller, price and search vector. Migration 0019 adds trigram indexes for the admin's substring searches.

Foreign keys were checked against the schema: 30 single-column foreign keys have no supporting index. 29 are "who did this" columns pointing at users (approved_by, created_by, ...). Users are never deleted, so they are left as they are. The 30th, `user_sessions.replaced_by`, is `ON DELETE SET NULL` on the same table. Without an index, each expired session the housekeeping job deletes would scan the whole sessions table, so migration 0020 indexes it.

**Front end.**
- Storefront first load: 171 kB of JavaScript and CSS, gzipped (12 files). The seller dashboard (14 chunks), checkout and account pages load only when opened.
- Admin panel first load: 156 kB gzipped; each section is a separate chunk.
- Images: uploaded photos are re-encoded to WebP at two sizes and served with `srcset`, lazy loading and one-year immutable caching. Only three hero photographs ship inside the storefront build.

## 8. Infrastructure checks

- **Nginx.** The live storefront, admin and shared upstream configs were loaded together into real nginx 1.24 (Ubuntu 24.04 package) by `deploy/test-nginx-live.sh`. `nginx -t` passes, and 24 checks against a stub API cover: page rendering and fallback, assets and caching, security headers and HSTS, edge rate limits (sign-in limited, webhook not), and the admin host's noindex.
- **Worker.** `node src/worker.js` refuses to start while a migration is pending (shown with 0019). Once migrated, it ran all six jobs, and its health endpoint (127.0.0.1:4001) reported each as `ok` with HTTP 200. `jobs.test.js` proves that stale, failing and never-run jobs make `/health/jobs` answer 503 without leaking error text, and that runs never overlap.
- **Production install.** `npm ci --omit=dev` from a `git archive` installs no dev dependencies, and the image library works.
- **Environment template.** `deploy/api/api.env.production.example` passes the API's own configuration checks once secrets are filled in.
- **Swagger.** `/api/v1/openapi.json` and `/api/v1/docs` are tested in `api.test.js` (`/health/jobs` added this phase); Swagger is off in production unless `SWAGGER_ENABLED=true`.

## 9. Not verified

| Item | Why | When |
|---|---|---|
| Deployment on the real server: DNS, certificates, firewall, PM2 under systemd, `deploy-api.sh` over SSH, rollback | No server or domain yet | First deployment (PRODUCTION_DEPLOYMENT section 7) |
| Backup and restore with PostgreSQL 16 | Section 5 | Before launch, and on the server |
| Real Razorpay test-mode payments | Keys are added by the client; the tests use a signed stand-in | Before go-live (PRODUCTION_DEPLOYMENT section 11) |
| E-mail, SMS and WhatsApp delivery | No provider accounts | When accounts and templates are approved |
| Safari, Firefox, real phones, screen-reader users | Automated checks cover roughly a third to a half of WCAG issues | Before launch (OPERATIONS_CHECKLIST P6) |
| Load beyond one machine, sustained concurrency | Single-process timings only | Before a marketing launch |
| Malware scanning of uploads | Not built | OPERATIONS_CHECKLIST S2 |
