# Project progress

Last updated: 26 December 2026 (client feedback, Phase 7.2: integration audit fixes, Batches A, B and C complete)

## Client feedback implementation

Six approved requirements, one phase at a time; each phase waits for approval before the next starts. Phases 1 to 6 are
committed and pushed on branch `hindi-english-localization`. Phase 7 (integration audit and fixes): 7.1 and the 7.2
implementation are complete; release activities are pending. Nothing is committed, migrated or deployed without approval.

| Phase | Requirement | Status |
|---|---|---|
| 1 | Hindi and English: Hindi by default, language menu at the top right, choice kept across pages and visits | Complete, pending review |
| 2 | Mobile and tablet optimisation (app-like, bottom navigation) | Complete and verified on 20 emulated viewports, pending approval (real devices not yet tested) |
| 3 | Homepage banner carousel from the existing CMS banners | Complete and approved; migration 0021 committed but not applied (needs separate approval) |
| 4 | Explore products by district (Rajasthan first) | Complete, review fixes applied; committed and pushed. Migration 0022 written and tested locally, not applied (needs separate approval). The homepage section ships hidden; open client decisions are listed in IMPLEMENTATION_NOTES.md |
| 5 | GI tag authenticity: indicators, certificates, admin approval | Complete; committed and pushed (0f0a7da). Migration 0023 written and tested locally, not applied (needs separate approval) |
| 6 | Seller registration: only name, mobile, district and state required | Complete; committed and pushed (`74108a633ba23d2c5ed7eb2439f0e8abca43c4f5`, "feat: simplify seller registration and strengthen onboarding"). Migration 0024 written and tested locally, not applied (needs separate approval). Registration open for Rajasthan only until other states' districts are added (client decision) |
| 7 | Integration audit and fixes (quality phase after the six requirements) | 7.1 read-only audit complete (defect register D-01 to D-09). 7.2 implementation complete: Batch A (customer and seller fixes) complete, Batch B (test reliability) complete, Batch C (documentation corrections) complete; A and B regression-tested. Release activities (merge, migrations on real databases, deployment) pending |

Phase 1 covers the customer storefront: every fixed text of the shop, product, cart, checkout, order, account,
support, sign-in and information pages, the header, footer, menus, forms, validation messages, toasts, empty and
error states, and the names of the seeded categories, regions and crafts. Content that comes from the database or
the CMS (product names and descriptions, seller stories, banners, CMS pages, FAQ answers, policy text, API messages)
stays in the language it was written in; translating it needs database changes and is proposed in
IMPLEMENTATION_NOTES.md ("Hindi and English"). The seller portal and the admin panel stay in English.

Phase 2 makes the customer storefront app-like below 1024px: a bottom navigation bar (Home, Categories sheet,
Wishlist, Account, Cart, with counts), a simpler mobile header, a much shorter homepage (swipe rows), filters in a
bottom sheet, a swipeable product gallery, a cart total and checkout link at the top of the cart, a collapsible footer,
44px touch targets, and fixes for a scroll-restoration layout shift and a cart overflow at 360px. Desktop is
unchanged. Details, files, test method and results: IMPLEMENTATION_NOTES.md ("Client feedback Phase 2").

The final Phase 2 verification covered 20 viewports in Hindi and English (1,000 page renders, browser emulation). It found no overflow, layout shift, console error, real control overlap or bottom-bar problem. All 481 genuinely undersized touch controls were fixed; the remaining small items are decorative badges, links inside sentences, or WCAG exceptions. The phone and desktop functional regression and the 513 unit tests pass. The end-to-end suite and API-backed pages were not run, because the local API configuration points to the VPS database.

Phase 3 turns the live homepage hero banners into a carousel. It supports swipe, buttons, dots and arrow keys, has no autoplay, respects reduced motion, and loads the first image with high priority and the rest lazily. Each banner has text in Hindi and English, with fallback to the other language, and an optional phone image. With no live banner, the standard hero stays. It needs migration 0021, which adds five nullable banner columns; it is written and tested but not applied, and waits for separate approval. The API changes are additive. Admins manage both languages and both images in Content > Homepage banners. Details, migration commands and test results: IMPLEMENTATION_NOTES.md ("Client feedback Phase 3").

Phase 4 adds a district master: migration 0022 creates a `districts` table under the existing state records in `regions`, with the 41 current districts of Rajasthan in English and Hindi. It also links each seller to a district through `sellers.district_id`, filled from the district and state the seller typed (the text is kept as typed). A product belongs to its seller's district. The homepage gets an "Explore products by district" section (search, Hindi and English names, real product counts), plus `/districts` and `/districts/:state/:district` pages, which reuse the catalogue grid, filters, sorting and pagination. The API adds `GET /districts`, `GET /districts/:state/:district` and a validated `district=<id>` filter on catalogue search. Admins can link a seller whose spelling did not match (Sellers > seller > Storefront district); an admin link is never overwritten by automatic matching. The homepage section is added hidden, and an admin turns it on in Content > Homepage sections. Product pages show the linked district as the seller location. Details: IMPLEMENTATION_NOTES.md ("Client feedback Phase 4").

Phase 6 simplifies seller sign-up: only seller name, mobile number, state and district are needed. State and district are chosen from the Phase 4 masters (ids; the server checks that the district belongs to the state); only states with districts in the master are offered, which today is Rajasthan. Group name, seller type, e-mail and password are optional at sign-up and are still validated when given; the mobile number is verified with a one-time code, duplicate accounts are still refused without revealing them, and a seller without a password signs in with a code. Everything else is completed later on the existing application page, which shows progress and what is missing and saves in parts. Approval rules are unchanged: an application still cannot be submitted or approved until the full checklist is complete. Migration 0024 lets a draft seller have no type yet and records that a district came from the seller's own choice. Admin seller pages show the registration details, completion and missing items. Review fixes (sign-up identity approved by the client): accounts are matched by mobile number only and the sign-up e-mail is kept as the application contact e-mail (never a sign-in e-mail; existing verified sellers keep their e-mail sign-in), so older unverified e-mail accounts are left alone and nobody's e-mail can be claimed; the model generator refuses a database missing any migration; a seller sign-up E2E test; a note for typed districts not in the list. Details: IMPLEMENTATION_NOTES.md ("Client feedback Phase 6").

Phase 5 adds GI tag verification on top of the existing claim, evidence, audit and notification systems. Migration 0023 adds GI fields to `product_provenance` (GI name, proprietor, authorised user and number, place and state of origin, validity date) and the statuses under review, correction required and withdrawn. Sellers apply per product at Seller portal > GI verification (Hindi and English): details, private documents, a review-and-submit step, then tracking, corrections and resubmission; a registration number is optional. Reviewers with `products.verify_claims` use the new admin page GI verification: queue with status tabs and search, case view with documents and history, start review, approve (optional validity date), request correction and reject (remarks required). The storefront shows the "Verified GI" badge and a GI section on the product page only for an approved claim whose validity has not passed and that has a GI name and an origin (GI claims approved before Phase 5 lack these and show no badge until completed and approved again); drafts, pending, rejected and withdrawn claims show nothing. Every action is audited and the seller is notified. Details: IMPLEMENTATION_NOTES.md ("Client feedback Phase 5").

Phase 7 checks the whole application after Phases 1 to 6. **7.1** (complete) was a read-only integration audit: test suites on isolated local databases, an emulated responsive and language scan, and a code review of the customer, seller, GI, admin, API and database paths. It found no P0 or P1 defect and recorded nine (D-01 to D-09). **7.2** fixes them in three batches; the implementation is complete. Release activities (merge, migrations on real databases, deployment) are pending; nothing is released.
- Batch A (complete, regression-tested): product page no longer wider than a phone screen (long photo-credit URLs wrap, D-01); the Become a Seller onboarding guide in Hindi and English, describing the four required sign-up fields, the mobile code and the contact e-mail (D-02); the product page's seller-type badge translated (D-05); the seller sign-in page in Hindi and English, including sign-in errors (D-06); the admin seller page tells apart automatic, seller-chosen and admin-assigned districts (D-04); 44px touch targets for the sign-in method tabs and the empty-result category chips (D-07).
- Batch B (complete, regression-tested, test files only): the finance settlement test no longer depends on the PostgreSQL and Node clocks agreeing (D-03); the catalogue planner test accepts either partial index on the public products and still rejects a table scan (D-09).
- Batch C (complete): documentation corrections (D-08), including the checkout description in STOREFRONT_INTEGRATION.md.

Latest verified results (local, isolated test databases only):

| Suite | Result |
|---|---|
| API | 416/416 (two full runs) |
| Storefront | 593/593 |
| Admin | 67/67 |
| End-to-end (Edge, throwaway database, simulated payment gateway) | 20/20 |
| Finance folder | 30/30 |
| Catalogue suite | 24/24 |
| Finance settlement test | 16 consecutive successful runs |
| Catalogue planner test | 10 consecutive successful runs |

Production builds pass for the storefront and the admin panel (the API has no build step). Lint has no errors in the API, storefront and admin; the one warning is a previously existing storefront warning in `PortalShell.jsx`. Still not done: real-device, Safari and Firefox testing (the responsive checks were browser emulation); a live payment provider (Razorpay is in test mode, and the automated suites use simulated gateways); real SMS, e-mail and WhatsApp delivery; applying migrations 0021 to 0024 to any real database; deployment. Details: IMPLEMENTATION_NOTES.md ("Client feedback Phase 7").

## Milestone 1: Premium client-demo customer website

| Phase | Scope | Status |
|---|---|---|
| 1 | App setup and design system | Complete |
| 2 | Demo data layer, cart and wishlist, complete homepage and navigation | Complete |
| 3 | Product catalogue and product detail: Shop All, category, subcategory, collections, Handmade / ODOP / GI / SHG pages, seller storefront, search, filters, sorting, pagination, product detail, real photography | Complete, pending review |
| 4 | Functional demo shopping: cart, coupons, wishlist, demo checkout, demo order confirmation | Complete, pending review |
| 5 | Supporting pages: About, Our Mission, Meet Our Sakhis, seller profiles, Corporate / Bulk enquiry, Contact, FAQ, eight draft policies, plus Become a Seller, Track Order, Account (demo), Journal | Complete, pending review |
| 6 | Final QA, design QA, performance, SEO and deployment preparation (Linux VPS, Nginx, SSL, rollback) | Complete, pending review. **Not yet deployed**: needs a server and domain |
| 7 | Hindi (done for the storefront in client feedback Phase 1), automated accessibility audit (axe / Lighthouse), Safari and Firefox, real devices | Not started |

Later phases are proposals and will be confirmed one at a time.

## Milestone 2: Production marketplace

| Phase | Scope | Status |
|---|---|---|
| 1 | Backend foundation and database: Express API, PostgreSQL, Sequelize, migrations and seeders, validation, error handling, logging and request IDs, security middleware, `/api/v1`, Swagger, health checks, Docker, 60-table schema | Complete, pending review |
| 2 | Authentication, roles and permissions enforcement, seller tenant isolation. [AUTH_SECURITY.md](AUTH_SECURITY.md). (Requested as "Milestone 2, Phase 1: authentication"; numbered 2 here because the backend foundation is already Phase 1.) | Complete, pending review. OTP provider and admin MFA enrolment not built |
| 3 | Seller and SHG onboarding: application, private document storage, admin verification, seller portal status and profile. [SELLER_ONBOARDING.md](SELLER_ONBOARDING.md) | Complete, pending review. No notifications, no malware scan |
| 4 | Catalogue management: seller products, variants, SKUs, prices and discounts, photos, stock and stock ledger, reservations, low-stock alerts, GI / ODOP / SHG / Handmade claims with evidence and independent verification, moderation, categories, subcategories, crafts, regions, featured products, homepage collections, PostgreSQL search and filters, storefront catalogue on the API. [CATALOGUE.md](CATALOGUE.md). (Requested as "Milestone 2, Phase 3".) | Complete, pending review. Cart and checkout still client-side |
| 4A | Admin panel: separate admin app (`apps/admin`) with dashboard, customers, sellers, categories, products, orders (cancellation, shipments, returns, refund workflow), finance (transactions, commissions, settlements, payouts, reconciliation), content (banners, homepage sections, collections, About, artisan stories, FAQs, policies), corporate enquiries, support, reports with CSV / XLSX export, settings (admin users, roles and permissions, marketplace settings, audit log). Storefront forms now post to the API. [ADMIN_PANEL.md](ADMIN_PANEL.md). (Requested as "Milestone 2, Phase 4".) | Complete, pending review. No checkout yet, so orders are sample data; no payment gateway or e-mail / SMS provider |
| 4B | Storefront on the backend: categories, search, sorting, filters, Handmade / ODOP / GI / SHG pages, collections, product pages with real photos, variants, stock and provenance, seller profiles, CMS banners, homepage sections and artisan stories, live impact figures, server cart (guest cookie, customer, merge at sign-in, price and stock revalidation), server wishlist, account with profile, addresses and orders, server-rendered metadata and JSON-LD, live sitemap. API builds carry no demo data. [STOREFRONT_INTEGRATION.md](STOREFRONT_INTEGRATION.md). (Requested as "Milestone 2, Phase 5".) | Complete, pending review. Checkout was a demo when this phase closed; the server checkout with Razorpay followed in Phase 5 below and the live storefront uses it (test mode and simulated gateways only, no live payments; see STOREFRONT_INTEGRATION.md, "Checkout") |
| 5 | Customer commerce: server-priced checkout (GST-inclusive), coupons, idempotent order placement with stock holds, Razorpay (test mode) with signature-verified payments and signed webhooks, retries, expiry, reconciliation, gateway refunds, customer order details and cancellation. [CHECKOUT_PAYMENTS.md](CHECKOUT_PAYMENTS.md). (Requested as "Milestone 2, Phase 6".) | Complete, pending review. Not run against real Razorpay test keys; no COD, invoices or courier integration |
| 6 | Seller dashboard: home figures and 30-day sales chart, orders (confirm, ready to ship, dispatch with courier and tracking, delivery updates, cancel with automatic refund), returns, earnings and payouts from the finance ledger, reports with CSV, store pictures; seller isolation tested. [SELLER_DASHBOARD.md](SELLER_DASHBOARD.md). (Requested as "Milestone 2, Phase 7".) | Complete, pending review. No courier integration or notifications; storefront tests not run (machine) |
| 7 | Marketplace finance: commission rules (global, category, seller) with effective dates, versions and second-person approval; an append-only seller ledger (sales, delivery charges, proportional and partial refunds, adjustments with reason and actor, reversals); settlements by period with approval, rejection and cancellation; payouts through a controlled manual workflow with idempotency and duplicate prevention; bank-statement reconciliation and payout exceptions; finance reports; seller statements, payout history and commissions. Database triggers keep financial history immutable. [FINANCE.md](FINANCE.md). (Requested as "Milestone 2, Phase 8".) | Complete, pending review. Rates, cycle, returns window, minimum payout, coupon funding, refund commission and delivery charges are configurable proposals awaiting business approval; no payout provider approved |
| 8 | Content and customer communication: notifications for account, sign-in codes, seller application and decisions, product decisions, orders, payments, shipping, cancellations, returns, refunds and settlements through configurable e-mail (SMTP), SMS (MSG91) and WhatsApp (Meta) adapters plus an in-app inbox; a transactional outbox with a retrying background sender and a delivery log; consent rules and history; versioned message wording with second-person approval; customer support tickets with order links and attachments; enquiry quotations and follow-up reminders; brand stories, configurable homepage product sections, and CMS-driven About, FAQ and policies on the storefront. [COMMUNICATIONS.md](COMMUNICATIONS.md). (Requested as "Milestone 2, Phase 9".) | Complete, pending review. No provider account connected (production sends nothing until one is configured); DLT and WhatsApp templates not registered; English wording only |
| 9 | Production readiness review: security review with route-by-route permission tests, injection, CSRF and header checks; new search and checkout rate limits; background jobs moved to a monitored worker process with heartbeats and `/health/jobs`; retention of expired codes, sign-in attempts and sessions; live-payment approval guard; browser end-to-end tests (buyer, payment failure and retry, seller fulfilment, admin, staff permissions) and automated accessibility checks; performance check on 60,000 orders with two query fixes and new indexes; Nginx edge rate limits tested in real nginx; PM2 and Docker process management, release and rollback scripts, backup and restore-test scripts; production deployment guide, testing report, operations checklist. [TESTING_REPORT.md](TESTING_REPORT.md), [PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md), [OPERATIONS_CHECKLIST.md](OPERATIONS_CHECKLIST.md). (Requested as "Milestone 2, Phase 10".) | Complete. Backup and restore not yet run against PostgreSQL 16; not deployed |
| 10 | Payout provider | Not started: payouts are a manual workflow (7) |

**Milestone 2 status: built and verified in development, not yet launched.** Every critical workflow passes against the real
API, database and production builds: 342 API tests, 493 storefront and 46 admin tests, and 9 browser end-to-end tests (browse,
checkout with a declined then a paid attempt confirmed by the server, order privacy, seller fulfilment to delivery, admin and
restricted staff), with no serious accessibility violations. Launch still needs what only the client and the server can
provide: a server and domain, approved policies, approved commercial values, Razorpay activation with written approval, and a
backup and restore test on the server (OPERATIONS_CHECKLIST B1 to B5 and I3).

See [BACKEND_ARCHITECTURE.md](BACKEND_ARCHITECTURE.md) and [DATABASE_DESIGN.md](DATABASE_DESIGN.md).

## Milestone 2, production readiness summary (Phase 10)

- **Problems found and fixed.**
  - Single-variant products could not be added to the cart without clicking their only option.
  - After a declined payment, the pay-again button on the checkout page stayed disabled.
  - Three accessibility faults: invalid ARIA on every page, badge text contrast, an empty reviews link.
  - A timing-dependent API test.
  - Slow admin order search and dashboard: two query rewrites, trigram indexes in migration 0019.
  - An unindexed self-reference that would have slowed session clean-up (migration 0020).
- **New safeguards.**
  - Search and checkout rate limits, configurable.
  - The API refuses live Razorpay keys in production unless `PAYMENTS_LIVE_APPROVED=true`.
  - The worker refuses to start with migrations pending.
  - Release script: a backup before every migration, then automatic rollback if the new release is not ready within 60 seconds.
- **Dependencies.** `npm audit` reports 2 high and 12 moderate advisories, all through exceljs, Sequelize and umzug and assessed as not reachable (TESTING_REPORT section 6). CI fails on critical advisories.
- **Not verified.** Anything that needs the real server, real provider accounts, or a PostgreSQL 16 backup and restore run (TESTING_REPORT section 9).

## Milestone 2, content and communication summary

**Built**:
- Migration 0017 and seeder 010 (23 events, built-in wording for every channel).
- The notification module: outbox, resolvers, consent, worker, admin and inbox APIs.
- Messaging adapters for SMTP, MSG91 and the WhatsApp Cloud API, plus a development outbox.
- Notification calls in onboarding, moderation, checkout and payments, seller fulfilment, admin orders and returns, settlements and payouts, support and enquiries.
- Customer support API with private attachments; quotations and the reminder job; brand stories and section settings.
- OpenAPI entries and `.env.example` settings.
- Admin: Notifications area (overview, events and channels, wording with approval, delivery log), quotation panel and filter, ticket attachments, brand stories tab, section settings, customer communication choices.
- Storefront: Help and support pages, notifications page, message choices on the profile, help link on orders, seller dashboard messages, live About / FAQ / policies / brand stories, configurable product sections.
- The test helper now resets data with DELETE instead of TRUNCATE: about 55 ms instead of 7 seconds per test on Windows.

**Verified (18 December 2026)**:
- Full API suite: 327 of 327 against PostgreSQL. New tests cover the outbox, consent, retries, approval, one-time codes, provider request formats, support attachments, quotations and CMS additions.
- Admin: 46 of 46. Storefront: 490 of 490.
- Lint is clean in all three apps (one older warning in the storefront), and the admin and storefront builds succeed.

**Not verified**:
- No real SMTP, MSG91 or Meta account was used: the adapters are tested against simulated providers only.
- The screens were not clicked through in a browser against a running API.

## Milestone 2, admin panel summary

**Built**: migration 0012 (return requests, enquiry notes, homepage sections, refund decisions, enquiry follow-up, ticket
first response, artisan stories); seeders 005 (role permission additions, settlement hold placeholder, homepage sections)
and 006 (development-only sample orders); about 80 admin API routes under `/api/v1/admin` with server-side pagination,
search and filters, permission checks and audit entries; public content, settings and form endpoints; OpenAPI entries;
the admin app (`apps/admin`: React 19, Vite, Tailwind, React Query) with permission-based navigation, skeletons, empty
and error states, confirmation dialogs, toasts and zod forms; Nginx site and deploy script for an admin host. The staff
screens were removed from the storefront. The test and local databases are now created as UTF-8 (₹ and Hindi failed on the
old WIN1252 default), and `db:check` warns about a non-UTF-8 database.

**Verified (15 December 2026)**: per-module API integration tests against real PostgreSQL (dashboard, customers, sellers,
categories, products, orders, finance, content, enquiries and support, reports, settings, encoding). They cover
separation of duties for refunds and settlements, permission refusals, audit entries and formula-safe exports. Admin
app: 35 component tests across every module. Storefront tests pass after the admin screens were removed. Lint is clean
in all three apps. The admin and storefront production builds succeed. Full API suite: 224 tests, 220 passed on the first
run. That run was slowed to 30 minutes by a busy machine. Three tests hit the 15-second database statement timeout
while resetting test data. One CMS test assumed the seeded homepage order, which an earlier run had changed; the test
was fixed. Re-run of the four affected files: 72 of 72 pass. Storefront 454 of 454, admin 35 of 35. Live check:
the admin API driven in-process over HTTP against the development database with the sample orders. Sign-in, dashboard
(real totals and trend), orders, returns, refunds, customers, enquiries, tickets, payments and the sales report with CSV
export all answered correctly.

**Not verified**: the admin screens were not clicked through in a real browser against a running API. Their logic is
tested with the API mocked, and the API behind them is integration tested. `nginx -t` was not run on the admin site
config. The admin deploy script was not run end to end.

## Milestone 2, catalogue management summary

**Built**: migration 0011 (product life cycle with APPROVED, OUT_OF_STOCK and INACTIVE; price and stock roll-ups and
ACTIVE / OUT_OF_STOCK switching by trigger; low-stock alert notifications by trigger; weighted full-text and trigram search
fields; two-level categories; region types; claim evidence table and the verification guard; moderation history; homepage
collections; cart stock holds), seeder 004 (`products.verify_claims`), the catalogue module (seller products, variants,
photos with re-encoding, claims and evidence, stock and reservations with an expiry sweeper, moderation, taxonomy,
collections, public search with facets, suggestions, related products, sellers, crafts, regions), OpenAPI entries,
public media serving, and storefront screens (seller products, product editor, stock; admin review, product decision,
taxonomy, collections) plus the live catalogue adapter. Details and gaps: [CATALOGUE.md](CATALOGUE.md).

**Verified (15 December 2026)**: **193 of 193 API tests** against real PostgreSQL (24 new in `catalogue.test.js`: life cycle
and review rules, delete versus archive, variants and SKUs, photo validation and metadata stripping, tenant isolation,
claims and the database verification guard, stock ledger, concurrent last-unit holds, release, commit and expiry, alerts,
search, typo tolerance, facets, index use via EXPLAIN, taxonomy, collections, permissions); migration 0011 applies, reverts
and re-applies. **455 of 455 storefront tests** (8 new). Lint clean in both apps; the storefront production build succeeds.
Live check: the API on a development database driven over HTTP (create, photo, submit, approve, publish, GI claim with
evidence, verify, search "madhubni"), and the storefront in headless Edge against it: search, GI Tag and product pages show
live data, the seller's photo and the verified badge. That run found and fixed one bug (the reviews section crashed for a
product with no reviews).

**Not verified**: the new seller and admin screens were not clicked through in a browser (they build and their logic is unit
tested; the API behind them is integration tested); Docker build with the new `media` volume.

## Milestone 2, Phase 1 summary

**Built** (`apps/api`)
- Express 5 app with centralised error handling (TRD 10.1 envelope, stable codes, request ID in every response), Zod request validation, pino request logging with redaction, helmet, CORS allowlist, rate limiting, body-size and content-type limits, compression, graceful shutdown, fail-fast environment validation.
- API versioned under `/api/v1`; Swagger UI at `/api/v1/docs` (off in production by default); liveness `/health` and readiness `/health/ready` (database reachable and no pending migrations).
- Three working public endpoints so the stack is proven end to end: category tree, product list (search, category, seller, price and handmade filters, sorting, capped pagination) and product detail. Only ACTIVE products of ACTIVE sellers are visible; only administrator-verified provenance is returned.
- 8 SQL migrations (60 tables, every one reversible), Umzug runner with a PostgreSQL advisory lock, seeders (10 roles, 27 permissions with the role mapping, 12 regions, 18 crafts, the 8 storefront categories with sub-categories, technical settings; development-only sample seller, products and logins), 60 generated Sequelize models and associations.
- Dockerfile, `docker-compose.yml` (PostgreSQL 16, one-off migrate service, API), GitHub Actions workflow, root npm scripts.

**Not seeded on purpose:** commission rates, shipping and COD rules, return and refund windows, policies. They are unapproved business decisions (PRD 11, TRD 18). The schema supports each without choosing.

**Verification (8 December 2026)**
- Connectivity: connected to a real PostgreSQL (embedded binaries, a v19 beta build, started with `npm run db:local`); `npm run db:check` reports the database, UTC session and migration list.
- Migrations: all 8 applied to an empty database; reverted completely (no table or function left) and re-applied; applied again to a fresh database in a production-mode run.
- `eslint` clean. **46 of 46 API tests pass** against real PostgreSQL: migration round trip, money is integer paise and time is timestamptz, every foreign key indexed, no cascades into financial records, database rules (order totals, e-mail uniqueness, seller and product activation, coupon rules, append-only ledgers, settlement payment rules, one default address and one owner), last-unit race (three concurrent reservations, exactly one wins), models match the schema, environment rules, error mapping without leaks, rate limit, CORS, security headers, request IDs, validation, pagination, search including an SQL-injection attempt, product visibility, OpenAPI paths all respond.
- Production-mode run on a scratch database: development seeder skipped (0 users, 10 roles), `migrate:down` refused without `--confirm-production`, API started and readiness reported ready.

**Not verified**
- **Docker:** Docker is not installed on the build machine, so `Dockerfile` and `docker-compose.yml` have never been built or run. Run `docker compose build` and the three-step start in apps/api/README.md before relying on them.
- The GitHub Actions workflow has not run.
- PostgreSQL 16 (the Docker and CI image) has not been tested; development used the embedded 19 beta build. Nothing used needs more than PostgreSQL 13 (`gen_random_uuid`).
- No load test; rate limiting is in-memory (single instance only).

**Not built yet** (see BACKEND_ARCHITECTURE.md): cart, checkout, orders, payments, seller and admin endpoints, worker, Redis, file storage, and connecting the storefront.

## Milestone 2, authentication summary

**Built**: customer registration and sign-in (password, mobile or e-mail one-time code), seller sign-up with admin approval before activation, admin sign-in, rotating refresh cookies with reuse detection, permission and tenant middleware, profile / address / session management, seller staff and own-product and own-order endpoints, admin user, role and seller-approval endpoints, audit log, OpenAPI entries, a first-admin command, and storefront sign-in, sign-up and profile pages (active only when `VITE_API_BASE_URL` is set). Details and open items: [AUTH_SECURITY.md](AUTH_SECURITY.md).

**Verified (8 December 2026)**: **120 of 120 API tests** pass against real PostgreSQL (74 new: authentication unit and flow tests, session and refresh-token tests, seller and customer isolation, the admin role matrix, audit and MFA flag); migration 0009 (`otp_codes`, `login_attempts`, session hardening) applies and reverts. Storefront: **413 of 413 tests** pass (run on Node 22 because Node 20.18 cannot start jsdom), lint is clean in both apps, and the production build succeeds.

**Not verified**: sign-in was not exercised in a real browser against a running API (the client logic is unit tested with a mocked `fetch`, and the API cookie flow is tested with supertest). Real OTP delivery, TOTP MFA, Docker and CI are untested or unbuilt (see AUTH_SECURITY.md).

## Milestone 2, seller onboarding summary

**Built**: migration 0010 (UNDER_REVIEW, seller categories, document soft delete, document and note history), private document storage with byte-level validation, encrypted bank details, the applicant API and portal (draft, documents, bank, submit, status, completion, history, approved-profile editing), reviewer API and screens (queue, document review, request information, approve, reject, suspend, internal notes), audit log for every step, public Become a Seller page. Details and gaps: [SELLER_ONBOARDING.md](SELLER_ONBOARDING.md).

**Verified (8 December 2026)**: **169 of 169 API tests** (49 new for onboarding) against real PostgreSQL; **447 of 447 storefront tests** (run on Node 22); lint clean in both apps; the production build succeeds.

**Not verified**: nothing was exercised in a real browser against a running API; no malware scanning, e-mail or SMS notifications; Docker build with the new volume; the required-document list is a proposal pending client confirmation.

## Phase 3 summary

**Pages**
- Shop All `/shop`, Category `/category/:slug`, Subcategory `/category/:slug/:sub`.
- Curated collections `/collections` and `/collections/:slug` (rule-based).
- Handmade `/handmade`, ODOP `/odop`, GI-tagged `/gi-tag`, SHG `/shg-products` (verified products only, with a plain-language explainer).
- Seller / artisan storefront `/sellers/:slug`; region `/regions/:slug`; craft `/crafts/:slug`.
- Search `/search?q=` (typo tolerant, synonyms, "no results" help). Image credits `/image-credits`.
- Product detail `/products/:slug`. Bad slugs show a helpful not-found page.

**Listing features** (one shared component, all state in the URL so views are shareable and Back works)
- Sidebar filters on desktop, filter drawer on mobile: availability, price (presets plus validated min/max), category,
  Handmade / ODOP / GI / SHG, region or state, craft type, material, seller. Counts use disjunctive faceting, and a
  selected option never disappears from its group.
- Sort: popularity, newest, price low to high, price high to low (relevance for searches).
- Numbered pagination, active-filter chips, Clear all, live result count, skeleton loading, error with retry, empty states.

**Product detail**
- Gallery (thumbnails, arrow keys, zoom lightbox, photo credit and licence under the image), seller name and location,
  price and discount, required variant selectors, quantity, stock, Add to cart, Buy now (honest demo modal), wishlist, share,
  delivery PIN check (validated, clearly a demo estimate), description, craft and materials, dimensions, weight, care,
  origin, Handmade / ODOP / GI / SHG information (verified claims only; "Not handmade" stated plainly), seller story,
  sample reviews (labelled demo), shipping and returns (no invented policy numbers), related and recently viewed products,
  mobile purchase bar.

**Data**: 48 products (central source, `src/data/demo`), 12 fictional sellers, 18 crafts, 8 categories, 8 collections. Every
requested field is present: ID, name, slug, description, category, subcategory, price, original price, discount, images,
seller and location, craft, materials, dimensions, weight, colour, care, SKU, stock, handmade, ODOP, GI, variants, and
rating with review count marked as demo.

**Photography**: 48 real, openly licensed photographs (Wikimedia Commons: 34 CC BY-SA 4.0, plus CC BY, CC0 and public domain),
one distinct photo per product, each visually checked and credited. Product names were written to match what each photo
shows. The hero, category tiles, region tiles and collection tiles also use these photos.

**Verification (30 November 2026)**
- `eslint`: clean.
- Tests: 165 of 165 pass across 14 files (data integrity, filters, facets, URL state, pagination, cart variants, listing flows,
  product page flows, homepage).
- `vite build`: passes. Every page is its own chunk (product page 8 kB gzipped, listing 6 kB gzipped, main bundle 155 kB gzipped).
- Real browser (headless Edge, production build): 39 of 39 checks pass. All 48 product photos return 200 with an image type and
  none is broken or tiny; no failed network requests; no console errors; no horizontal overflow on shop or product pages at
  390 px and 1440 px; variants, cart persistence, Buy now, zoom, PIN check, out-of-stock, 404 and empty states all work.
- Not yet done: automated accessibility audit (axe or Lighthouse), Safari and Firefox, real devices.

## Phase 4 summary

**Pages**: Cart `/cart`, Wishlist `/wishlist`, Demo checkout `/checkout`, Demo order confirmation `/order-confirmation/:id`.
Header cart and wishlist counts and every product heart update live.

**Cart**: add, change quantity (limited by stock), remove, clear (with confirmation), selected variants shown, subtotal,
estimated shipping with a free-shipping progress bar, demo coupon codes, discount, final total, empty state, Continue
Shopping, stock re-checked against the catalogue (a changed item blocks checkout and says why). Saved in `localStorage`.

**Demo coupons and shipping** (`src/data/demo/coupons.js`, clearly labelled DEMO; real rules are unapproved, PRD section 11):
SAKHI10 (10%, max ₹500, min ₹499), WELCOME100 (₹100 off, min ₹999), FESTIVE15 (15%, max ₹1,000, min ₹2,500), FREESHIP
(free shipping, min ₹499). Shipping is ₹99, free at ₹1,499 or more before coupons. Taxes are shown as "Confirmed later".

**Wishlist**: heart on every card and product page, wishlist page, Move to cart (products with variants open Quick View to
choose options first), Move all available, remove, clear (with confirmation), out-of-stock items cannot be moved,
persists across refresh.

**Demo checkout**: contact, delivery address (state list, 6-digit PIN), payment method selection, review, consent, Place demo
order. Every field is validated (React Hook Form and Zod) with inline errors. There are NO card, UPI or bank fields, and the
payment method is only a stated preference. The mock `placeDemoOrder` ignores browser prices and re-prices from the
catalogue, is idempotent (double submit makes one order), and returns 422 field errors or a 409 "cart changed".

**Demo order confirmation**: labelled DEMO ORDER and "Payment not collected". It says no real order was placed, no payment
was taken, nothing will ship and no email or SMS was sent. It never says paid or successful. The order lives only in this
browser (last 5) and "Clear demo data" removes it, including the typed address.

**Verification (30 November 2026)**
- `eslint`: clean.
- Tests: 245 of 245 pass across 19 files (pricing and coupons, checkout schema, cart, wishlist, checkout, confirmation, and a
  full journey: listing, product, cart, coupon, checkout, demo order).
- `vite build`: passes. Main bundle 156 kB gzipped (Zod stays out of it; checkout is its own chunk).
- Real browser (headless Edge, production build): cart add, quantity, remove, variants, valid, invalid and below-minimum
  coupons, persistence across a real reload (including coupon and photos), wishlist and move to cart, checkout validation,
  invalid phone rejected, placing progress state, confirmation wording, totals matching, cart emptied, confirmation survives
  reload, no horizontal overflow at 390 px, and the forced-error state. No failed or external requests, no console problems.
- Test stability: the shared test worker made the 1 s default wait flaky (different tests failed on different runs), so the
  suite now waits up to 10 s (`tests/setup.js`).
- Not yet done: axe or Lighthouse audit, Safari and Firefox, real devices.

## Phase 5 summary

**Pages (all reachable from the header or footer)**
- About `/about`, Our Mission `/our-mission`.
- Meet Our Sakhis `/meet-our-sakhis`: 12 profile cards (cover photo, profile image placeholder, name, region, craft, short story,
  Explore products), filter by region, craft and type of group (kept in the URL), loading, error and empty states. `/sellers` redirects here.
- Seller profile `/sellers/:slug`: cover photo, profile details and location (region links to its page), story, crafts, product
  collection chips (filter the seller's products) and the seller's products.
- Handmade, ODOP, GI Tag and SHG Products collections (built in Phase 3, re-verified).
- Corporate / Bulk enquiry `/corporate-enquiry`: company, contact person, email, mobile, product or category, quantity, budget range,
  delivery date, delivery location, customisation. Validated in the browser and again in the mock API, with a demo confirmation.
- Contact `/contact`: validated form, configurable demo contact details, FAQ shortcuts (`/faq#question` opens that answer).
- FAQ `/faq`, and eight policies: Shipping & Delivery, Cancellation, Returns & Exchange, Refund, Privacy, Terms & Conditions,
  Grievance Redressal, Seller Agreement outline.
- Added so that no link is dead (the brief says no placeholders): Become a Seller (demo interest form), Track Your Order (looks up demo
  orders in this browser), Your Account (overview of what this browser holds, no sign-in), Journal with three short articles.
  The "coming soon" page was deleted.

**Honesty rules followed**
- Every form says it is a demo, and its confirmation says "Nothing was sent": it never claims an enquiry was received.
- Policies are labelled Draft, say they are not legal advice, state what the demo actually does, and list "Still to be decided".
  A test fails if any policy or FAQ text contains a delivery time, return window, refund period, percentage or amount.
- Contact details are samples on reserved `.example` domains and an unassigned phone number. They can be changed in
  `src/data/demo/siteConfig.js` or with `VITE_CONTACT_*` variables.
- Seller stories were rewritten to describe the craft, are marked fictional and contain no numbers or impact claims.

**Verification (1 December 2026)**
- `eslint`: clean.
- Tests: 327 of 327 pass across 23 files. New: form schemas (including dates), content rules, a dead-link test (every navigation,
  footer and literal in-source link must resolve to a real page; no "coming soon" text), and 35 page-level tests.
- `vite build`: passes. Main bundle 165 kB gzipped (was 156; the shared Zod schemas and new content). Each new page is its own chunk.
- Real browser (headless Edge, production build): 78 checks pass. 24 pages at 1440 px and 390 px (one h1, no horizontal overflow,
  not a 404); a crawl of every internal link found on 11 pages with no 404; footer links; forms (empty, invalid mobile, past date, valid
  submission, progress state, demo confirmation); FAQ hash opens the answer; all photos on Meet Our Sakhis and the seller profile load;
  no failed or external requests and no console problems. The home Sakhi cards load; two lazy carousel images that are off-screen
  horizontally are the only images not yet fetched, by design.
- Not yet done: axe or Lighthouse audit, Safari and Firefox, real devices.

## Phase 6 summary

**Goal:** make the customer site ready for a live client demonstration, and prepare (not perform) deployment.

**Bugs found by this QA and fixed**
- Every page kept the generic site title: `index.html`'s static `<title>` stayed in the head next to the one React adds per page, and the browser
  uses the first. Static tags are now marked and removed at start-up. Verified in a real browser: 39 routes each have one unique title.
- No route error handling: a failed page load, or the stale-script error after a redeployment, would show React Router's raw error screen.
  Added friendly error pages inside the site layout ("A new version is available, reload" / "This page could not be shown"), plus a last-resort screen.
- Product pages overflowed horizontally on 320 px phones (a grid column without `min-w-0`). Fixed.
- The design-system page (`/style-guide`, with a deliberate 404 link) was publicly reachable. It is now dev-only (opt in with `VITE_ENABLE_STYLE_GUIDE`).

**Performance**
- Product photographs re-compressed (quality 68, same dimensions, no visible change in a 1:1 comparison): 8.66 MB to 6.73 MB.
  Production build 14 MB to 12 MB. All photographs below the fold are lazy-loaded and have width and height set.
- Vendor code split into long-cached chunks (React, router, query). Initial JavaScript is about 161 kB gzipped, in four files that rarely change;
  the application chunk is 52 kB. Zod and React Hook Form load only on pages with forms. Every page remains its own chunk.
- No dependency could be removed: all 12 runtime packages are imported. Original logo artwork moved out of `public/` so it is not deployed.

**SEO**
- Each page: unique title, description (30 to 160 characters), canonical URL, Open Graph and Twitter tags, robots. Product pages use the product photo and `og:type=product`.
- Private and transactional pages (cart, checkout, wishlist, account, track order, search, order confirmation, error pages) are `noindex`.
- `robots.txt` and `sitemap.xml` (152 URLs, built from the same data as the pages) are generated by the build. While `VITE_ALLOW_INDEXING` is unset
  the site is a demo: every page is `noindex` and robots blocks everything.
- Semantic structure checked on every route pattern: exactly one h1, landmarks, descriptive URLs (`/products/<name>`, `/category/<slug>`).
- Share card (1200x630) made from the supplied logo, centred and unaltered. Limit: link-preview bots do not run JavaScript, so shared product links show the site-wide preview.

**Deployment preparation** (see [DEPLOYMENT.md](DEPLOYMENT.md))
- Nginx site (HTTPS, SPA fallback, immutable caching for hashed assets, no-cache HTML, gzip, CSP and security headers, health endpoint, blocked dotfiles), a bootstrap config for obtaining the certificate,
  deploy, rollback and verify scripts, environment templates, and a full guide for domain, SSL, deployment, rollback, launch and troubleshooting.

**Verification (1 December 2026)**
- `eslint`: clean. Tests: 391 of 391 pass across 27 files (new: every route's content and metadata, sitemap, PageMeta, route errors, mobile navigation, schemas).
- `vite build`: passes (with the sitemap and robots step).
- Real browser (headless Edge, production build served with the CSP and caching rules of the Nginx config): 43 of 43 final-QA checks pass, covering all 18 areas of the brief:
  39 routes; search, typo search, suggestions; category filter, both sorts, pagination (incl. out-of-range); product pages; cart, wishlist and demo checkout (re-run: 39 of 39);
  enquiry forms (re-run: 78 of 79, the miss is two lazy off-screen carousel images, not a defect); mobile menu incl. Escape; no horizontal overflow on 16 pages at 8 widths (320 to 1920 px);
  logos undistorted; brand colours, fonts and image ratios; hover and keyboard focus; loading, empty and error states; stale-script recovery.
  No console errors, no blocked (CSP) resources, no failed or external requests.
- Catalogue re-run (Phase 3 script): 39 of 39.
- Nginx: `nginx -t` and a full verification pass on real nginx 1.24.0 (rootless, self-signed certificate); release and rollback scripts tested on Linux.
- **Not done:** deployment to a real server (none was available), Let's Encrypt issuance, automated accessibility audit (axe / Lighthouse), Safari, Firefox and real devices.

## Open issues and dependencies

| # | Item | Needed from |
|---|---|---|
| 1 | The photographs are openly licensed images that ILLUSTRATE each craft. They are not photos of any seller's real stock, and the pages say so. CC BY-SA requires attribution (done on `/image-credits` and under every gallery image) and resized copies are shared under the same licence. Real maker photography should replace them, with the makers' consent. | Client |
| 2 | Handbags: only one handbag product (cane and leather set) because no other suitable openly licensed bag photo was found. Bags & Accessories also holds wooden hairpins. More bag photography is needed for a fuller range. | Client |
| 3 | The product gallery has one photo plus a generated pattern illustration (clearly labelled). Multi-angle photography would replace the illustration. | Client |
| 4 | Product images are now 8.5 MB in the source (96 files, loaded on demand) and compressed once. A CDN with automatic resizing is still advised before launch. | Milestone 2 |
| 5 | ODOP and GI flags on demo products are sample values, not claims about real products. | n/a (documented) |
| 6 | Seller profiles, stories, reviews and ratings are fictional demo content, labelled as such. | n/a (documented) |
| 7 | Delivery PIN check is a demo estimate. Shipping charges, SLAs, returns and refunds are not fixed (PRD §11) and are stated as "to be confirmed". | Client / legal |
| 8 | Header logo is small because the artwork cannot be cropped cleanly. A transparent or horizontal lock-up would help. | Client or designer |
| 9 | Resolved in Phase 6: the original logo files moved to `apps/storefront/brand-source/` and are no longer deployed. | n/a |
| 10 | Hindi translations need a native speaker's review before launch (client feedback Phase 1); demo hosting target, and policy text pending legal approval (Phase 5 policies are drafts). | Client |
| 11 | The site is `noindex` and robots blocks crawlers because it is a demo. At launch, build with `VITE_ALLOW_INDEXING=true` (DEPLOYMENT.md, section 10). | Launch |
| 12 | Coupon codes, the free-shipping threshold and flat shipping are sample values. Real rules, tax handling and the payment gateway are Milestone 2 decisions. | Client / Milestone 2 |
| 13 | Contact details (email, phone, hours, address) are sample values. Real details are needed before launch. | Client |
| 14 | Policies, FAQ answers, seller agreement topics and grievance contact need the client's decisions and legal review. Each draft lists what is undecided. | Client / legal |
| 15 | Seller profile and cover images: sellers can now upload their own (seller dashboard, live API). Until they do, profile pictures are labelled initials placeholders and covers are illustrative craft photos; the demo build always shows these. | Sellers / client |
| 16 | Corporate enquiry and contact forms now post to the API (rate-limited, consent required) when the storefront runs against it, and staff handle them in the admin panel. The seller-interest and newsletter forms still send nothing. E-mail, SMS and WhatsApp delivery is built but needs a provider account, DLT and WhatsApp template registration, and approved wording (COMMUNICATIONS.md). No CAPTCHA yet. | Client / Milestone 2 |
| 17 | Not deployed. The Nginx configs (live, admin, shared upstream) were tested together in real nginx 1.24, and the API release, rollback and backup scripts are ready, but nothing has run on a VPS with a real domain and certificate. A domain, server and SSH access are needed (PRODUCTION_DEPLOYMENT.md). | Client |
| 18 | Addressed for the live storefront: the API renders each public page's title, description, image and structured data for crawlers and link previews (STOREFRONT_INTEGRATION.md). Not yet checked with real WhatsApp / Facebook previews on a deployed domain. | Deployment |
| 19 | An automated axe-core audit now runs on 21 key pages in the end-to-end suite, with no serious or critical violations. Still no Safari or Firefox pass, no real-device pass, and no testing with screen-reader users. | Before launch |

