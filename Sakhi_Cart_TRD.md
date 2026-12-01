# Sakhi Cart – Technical Requirements Document

SAKHI CART

Technical Requirements Document (TRD)

Customer Storefront • Seller/SHG Dashboard • Admin Panel

| Document information | Details |
| --- | --- |
| Version | 1.0 – Initial technical design |
| Date | 30 November 2026 |
| Product | Sakhi Cart multi-vendor e-commerce marketplace |
| Frontend | JavaScript, React.js |
| Backend | JavaScript, Node.js |
| Database | PostgreSQL |
| API style | REST API, JSON |
| Status | Proposed baseline; confirm open decisions before implementation |

# 1. Purpose and Relationship to the PRD

This TRD translates the Sakhi Cart Product Requirements Document (PRD) into a proposed implementation architecture and engineering requirements. It covers the three agreed product surfaces: (1) Customer Website, (2) Seller/SHG Dashboard and (3) Admin Panel. It uses JavaScript, React.js, Node.js and PostgreSQL as the required core technologies.

The architecture and technical choices below are engineering recommendations, not requirements copied from My E-Haat. Business decisions such as commission rates, seller eligibility, shipping rules, refund windows and payment provider remain configurable and require stakeholder approval.

# 2. Technology Stack

| Layer | Technology | Purpose / notes |
| --- | --- | --- |
| Language | JavaScript (ES2022+) | Use JavaScript across frontend and backend; enable ESLint and Prettier. |
| Frontend | React.js + Vite | Component-driven SPA applications; React Router for navigation. |
| UI | Tailwind CSS + reusable component library | Responsive design system aligned with Sakhi Cart brand tokens. |
| Server state | TanStack Query | API caching, retries, invalidation and loading/error states. |
| Client state | React Context or Zustand | Only for cross-page client state such as cart/session UI; keep server data in query cache. |
| Forms | React Hook Form + Zod | Form state and shared validation schemas where practical. |
| Backend | Node.js LTS + Express.js | Modular REST API; JavaScript ES modules. |
| Database | PostgreSQL | Relational source of truth; constraints, transactions, indexes and migrations. |
| ORM / query layer | Sequelize or Prisma (select one) | Migrations, models and parameterised database access. Do not mix ORMs. |
| Authentication | JWT access + refresh token rotation | Secure cookie-based refresh flow; role and permission checks server-side. |
| Media storage | S3-compatible object storage + CDN | Product photos, seller documents and content media; store object keys/URLs in DB. |
| Cache / rate limiting | Redis (optional, recommended for production) | Cache hot catalogue data, rate-limit counters, distributed locks/queues. |
| Background jobs | BullMQ + Redis (if Redis adopted) | Notifications, payment reconciliation, image processing and scheduled jobs. |
| API documentation | OpenAPI 3 + Swagger UI | Versioned API contract and integration documentation. |
| Testing | Jest or Vitest; Supertest; Playwright | Unit, integration, API and browser end-to-end testing. |
| Deployment | Docker + Nginx + Linux VPS/cloud | Containerised deployment, TLS termination, reverse proxy and health checks. |
| CI/CD | GitHub Actions | Lint, test, build, migration checks and controlled deployment. |

# 3. Proposed System Architecture

Recommended initial approach: a modular monolith backend with a single PostgreSQL database. This is simpler to build and operate than microservices for the MVP while keeping clear module boundaries so individual workloads can be extracted later if scale justifies it.

| Component | Responsibilities | Communication |
| --- | --- | --- |
| Customer React app | Public storefront, catalogue, search UI, cart, checkout, account and order tracking. | HTTPS REST API |
| Seller React app | Seller application, profile, product management, inventory, order fulfilment and reports. | HTTPS REST API; seller-scoped permissions |
| Admin React app | Seller verification, catalogue moderation, order operations, finance, CMS, support and reports. | HTTPS REST API; admin RBAC |
| Node.js API | Authentication, authorisation, business rules, validation, transactions, integrations and audit logging. | REST/JSON; background jobs |
| PostgreSQL | Users, seller records, catalogue, carts, orders, payments, commissions, settlements, CMS and audit records. | Private network connection from API only |
| Object storage/CDN | Product images, seller assets, verification documents and downloadable files. | Signed upload/download URLs |
| External providers | Payment gateway, shipping provider, SMS/WhatsApp, email and analytics. | HTTPS APIs and verified webhooks |
| Worker process | Async notifications, payment reconciliation, media processing, scheduled settlement calculations. | Queue + database |

Suggested deployment topology: Nginx routes / to the customer app, /seller to the seller app, /admin to the admin app and /api/v1 to the Node API. PostgreSQL, Redis and workers must not be exposed directly to the public internet.

# 4. Application Structure and Repository Layout

Use a monorepo to share API contracts, validation schemas, UI primitives and brand tokens while keeping each deployable application separate.

```text
sakhi-cart/
  apps/
    storefront/       # React + Vite customer website
    seller-portal/    # React + Vite seller/SHG dashboard
    admin-portal/     # React + Vite admin panel
    api/              # Node.js + Express REST API
    worker/           # Background jobs / queue consumers
  packages/
    ui/               # Shared components and design tokens
    validation/       # Shared Zod schemas / request contracts
    api-client/       # Typed-by-convention JS API client
    config/           # ESLint, Prettier and shared config
  database/
    migrations/
    seeders/
    diagrams/
  infrastructure/
    docker/
    nginx/
    deployment/
  docs/
    PRD/
    TRD/
    API/
  .github/workflows/
```

# 5. Frontend Technical Requirements

## 5.1 Application routing

| Application | Route examples |
| --- | --- |
| Storefront | /, /shop, /category/:slug, /collections/:slug, /products/:slug, /sellers/:slug, /handmade, /odop, /gi-tag, /shg-products, /cart, /checkout, /account/*, /orders/* |
| Seller portal | /seller/login, /seller/apply, /seller/dashboard, /seller/profile, /seller/products, /seller/inventory, /seller/orders, /seller/returns, /seller/payouts, /seller/reports |
| Admin portal | /admin/login, /admin/dashboard, /admin/customers, /admin/sellers, /admin/verification, /admin/categories, /admin/products, /admin/orders, /admin/payments, /admin/settlements, /admin/cms, /admin/support, /admin/reports, /admin/settings |

## 5.2 Frontend implementation rules

- Build reusable components for header, footer, navigation, product card, price block, badge, filter drawer, pagination, form fields, data table, status chip, modal, toast and empty state.
- Maintain a single source of truth for brand tokens: primary pink #C81050, leaf green #176B3A, orange #F58220, gold #F5B51B, deep brown #542817 and warm ivory #FFF9F0.
- Use Poppins or a similar readable Latin UI font and Noto Sans Devanagari for Hindi; the logo lettering remains part of the image asset.
- Keep storefront pages mobile-first and optimise product image loading using responsive sizes, lazy loading and modern formats.
- Use route-level code splitting and avoid loading seller/admin code in the public storefront bundle.
- All forms must have client-side validation for usability and server-side validation for security and correctness.
- Show consistent loading, empty, success, validation and failure states. Never leave users with silent failures.
- Protect routes for convenience, but always enforce authorisation in the backend.
- Use accessible labels, keyboard interaction, visible focus, alt text and sufficient contrast.
## 5.3 SEO requirement

A pure client-rendered React SPA can limit search-engine rendering and social previews. For the storefront, implement server-side rendering or static pre-rendering for public product, category, collection and seller pages using a React-compatible rendering approach. Seller and admin dashboards can remain client-rendered. This decision must be validated in a technical spike before committing the deployment model.

## 5.4 Cart persistence

Persist cart lines for authenticated customers in PostgreSQL. For anonymous visitors, use a random cart/session identifier and secure first-party cookie; merge the anonymous cart into the customer cart after login. Revalidate price, active status and inventory on cart update and again during checkout.

# 6. Backend Architecture

Use an Express application organised by domain modules. Each module should expose routes/controllers, request validation, service/business logic, repository/database access and tests. Controllers must remain thin; business rules belong in services.

```text
apps/api/src/
  app.js
  server.js
  config/
  middleware/       # auth, RBAC, validation, rate-limit, error handler
  modules/
    auth/
    customers/
    sellers/
    seller-documents/
    categories/
    collections/
    products/
    inventory/
    carts/
    checkout/
    orders/
    payments/
    shipments/
    commissions/
    settlements/
    coupons/
    reviews/
    enquiries/
    support/
    cms/
    notifications/
    analytics/
    audit/
  integrations/     # payment, shipping, SMS, WhatsApp, email, storage
  jobs/
  utils/
  tests/
```

## 6.1 API conventions

- Base path: /api/v1. Use JSON request and response bodies and UTF-8.
- Use plural resource names and predictable HTTP methods: GET, POST, PATCH and DELETE.
- Use UUID primary identifiers in public API resources; do not expose sequential database IDs.
- Validate request params, query strings and bodies before service execution.
- Return consistent error objects with stable error codes, human-readable messages and optional field errors.
- Use cursor or page-based pagination consistently; cap page size to prevent unbounded queries.
- Support idempotency keys for order creation, payment initiation and other retry-sensitive operations.
- Use database transactions for checkout, order item creation, inventory reservation, payment state transitions and settlement posting.
- Record correlation/request IDs in logs and return them in error responses.
- Version breaking API changes under a new version path.
| HTTP status | Meaning |
| --- | --- |
| 200 | Successful read/update action |
| 201 | Resource created |
| 202 | Accepted for asynchronous processing |
| 204 | Successful action with no response body |
| 400 | Malformed request / invalid input |
| 401 | Missing, invalid or expired authentication |
| 403 | Authenticated but not authorised |
| 404 | Resource not found or not visible to caller |
| 409 | Conflict, duplicate action, stock/price changed or invalid state transition |
| 422 | Business validation failure |
| 429 | Rate limit exceeded |
| 500 | Unexpected server error |

# 7. Authentication and Authorisation

## 7.1 Authentication

- Support verified mobile OTP and/or email-based authentication according to the approved product policy.
- After successful authentication, issue a short-lived access token and rotate refresh tokens.
- Prefer refresh tokens in Secure, HttpOnly, SameSite cookies; do not store long-lived secrets in localStorage.
- Store refresh-token hashes or session records server-side to support rotation, revocation and logout from all devices.
- Rate-limit OTP send and verify endpoints by phone/email, IP and device/session signals; add cooldown and abuse controls.
- Use strong password hashing (Argon2id or bcrypt with an appropriate cost) if password login is enabled.
- Never log OTPs, passwords, raw tokens, payment secrets or full sensitive documents.
## 7.2 Roles and permissions

| Role | Scope |
| --- | --- |
| CUSTOMER | Own profile, addresses, cart, orders, reviews and support tickets. |
| SELLER_OWNER | Own seller profile, seller users (if enabled), products, stock, seller orders, returns and financial summaries. |
| SELLER_STAFF | Explicitly granted seller operational permissions; no finance or owner-only changes by default. |
| SUPER_ADMIN | All platform configuration and access; protected by MFA. |
| SELLER_VERIFIER | Seller applications and verification documents only. |
| CATALOGUE_MANAGER | Category/product moderation and collection management. |
| ORDER_OPERATIONS | Order, shipment and return operations. |
| FINANCE_MANAGER | Payment reconciliation, commissions, settlements and refunds. |
| SUPPORT_AGENT | Customer support cases and limited order visibility. |
| CONTENT_MANAGER | CMS pages, banners, stories and homepage collections. |

Enforce tenant isolation: every seller-owned query must be scoped by the authenticated seller_id from the server session/token, not a seller_id supplied by the browser. Admin access must be permission-based and audited.

# 8. PostgreSQL Database Design

PostgreSQL is the system of record. Use UUID primary keys, timestamptz timestamps, explicit foreign keys, unique constraints, check constraints and indexes. Store money as integer minor units (paise) or NUMERIC with a documented precision; never use floating-point arithmetic for prices.

## 8.1 Core table groups

| Domain | Proposed tables |
| --- | --- |
| Identity | users, user_roles, roles, permissions, role_permissions, user_sessions, addresses, customer_profiles |
| Seller onboarding | sellers, seller_users, seller_documents, seller_verification_events, seller_bank_accounts |
| Catalogue | categories, products, product_media, product_variants, product_attributes, product_tags, collections, collection_products |
| Provenance | crafts, regions, odop_records, gi_tags, product_provenance, provenance_evidence |
| Inventory | inventory_items, inventory_movements, stock_reservations |
| Shopping | carts, cart_items, wishlists, wishlist_items, coupons, coupon_redemptions |
| Orders | orders, order_items, order_status_history, order_addresses, shipments, shipment_events |
| Payments | payments, payment_events, refunds, refund_events, payment_reconciliations |
| Marketplace finance | commission_rules, commission_entries, seller_settlements, settlement_items, payout_transactions |
| Engagement | product_reviews, review_media, enquiries, support_tickets, support_messages |
| Content | cms_pages, banners, homepage_sections, stories, faqs, policy_versions |
| Platform | notifications, notification_templates, audit_logs, webhook_events, idempotency_keys, system_settings |

## 8.2 Key schema recommendations

| Table | Important columns / constraints |
| --- | --- |
| users | id UUID PK, full_name, email, phone, password_hash nullable, status, created_at, updated_at; unique normalised email/phone where present. |
| sellers | id UUID PK, display_name, legal_name, seller_type, slug unique, story, address fields, verification_status, status, created_at. |
| seller_users | seller_id FK, user_id FK, role; unique(seller_id,user_id). |
| seller_documents | id, seller_id FK, document_type, object_key, review_status, reviewed_by, reviewed_at; private storage only. |
| products | id, seller_id FK, category_id FK, title, slug, description, base_price_minor, currency, status, handmade, created_at; unique seller/slug or global slug. |
| product_variants | id, product_id FK, sku unique, option_values JSONB, price_minor, stock_quantity, active. |
| product_provenance | product_id FK, provenance_type, reference_id, verification_status, evidence_id; do not infer verified status from seller checkbox. |
| inventory_movements | id, variant_id FK, movement_type, quantity_delta, reference_type, reference_id, created_by, created_at; append-only stock ledger. |
| orders | id, order_number unique, customer_id FK nullable for guest, status, payment_status, currency, subtotal_minor, discount_minor, shipping_minor, tax_minor, total_minor, created_at. |
| order_items | id, order_id FK, seller_id FK, product_id FK nullable, variant_id nullable, title_snapshot, sku_snapshot, unit_price_minor, quantity, line_total_minor. |
| payments | id, order_id FK, provider, provider_order_id, provider_payment_id, amount_minor, status, idempotency_key; unique provider references where appropriate. |
| commission_entries | id, order_item_id FK, seller_id FK, gross_minor, commission_minor, adjustment_minor, net_minor, status. |
| seller_settlements | id, seller_id FK, period_start, period_end, gross_minor, fees_minor, net_minor, status, payout_reference. |
| audit_logs | id, actor_user_id, action, entity_type, entity_id, before_data JSONB, after_data JSONB, request_id, created_at. |

## 8.3 Data integrity and indexing

- Use foreign keys with deliberate ON DELETE behaviour; financial and order records should generally be retained, not cascaded away.
- Use unique indexes for user contact identifiers, SKU, slug, order number, payment provider references and idempotency keys as applicable.
- Index common filters: products(status, category_id), products(seller_id,status), orders(customer_id,created_at), orders(status,created_at), order_items(seller_id), inventory_items(variant_id).
- Use GIN indexes for selected JSONB attributes only where query patterns justify them; prefer relational columns for frequently filtered fields.
- Use database constraints for non-negative prices/quantities and valid status values where appropriate.
- Use migrations for all schema changes; never rely on automatic production schema sync.
- Store all timestamps in UTC and convert to Asia/Kolkata in the UI.
- Define retention and archival policy for OTP/session, logs, documents and personal data.
# 9. Critical Business Workflows

## 9.1 Seller onboarding

1. Create a user identity and seller application in SUBMITTED state.
1. Upload verification files through short-lived signed URLs to a private storage bucket.
1. Create a verification event and place the application in the admin queue.
1. Verifier reviews information and records APPROVED, REJECTED or MORE_INFO_REQUIRED with notes.
1. On approval, activate seller portal permissions and allow product submission.
1. Retain the review history and audit every privileged decision.
## 9.2 Product moderation and publication

1. Seller creates a DRAFT product and uploads media.
1. Seller submits product; API validates required fields, price, category, SKU and inventory.
1. Product becomes PENDING_REVIEW and is not publicly discoverable.
1. Catalogue manager approves or rejects with a reason.
1. Approved product becomes ACTIVE only if seller and product are active and stock/availability rules are satisfied.
1. Changes to sensitive fields or verified provenance may trigger re-review.
## 9.3 Checkout and payment

1. Client submits cart, delivery address, coupon and an idempotency key.
1. Server reloads authoritative prices, discounts, seller status, stock and shipping quote; browser totals are never trusted.
1. Server creates a pending order and reserves stock inside a database transaction with row-level locking or an atomic inventory update.
1. Server creates a payment intent/order with the payment provider and stores provider references.
1. Customer completes payment on the provider-hosted or tokenised payment interface.
1. Provider webhook is signature-verified and deduplicated using provider event ID; client redirect alone must not mark an order paid.
1. On confirmed success, transaction updates payment/order state and converts stock reservation into committed sale.
1. On failure/timeout/expiry, release reservation according to a defined timeout job and update order state.
1. Send confirmation asynchronously; reconcile uncertain states with provider status APIs.
## 9.4 Multi-seller order fulfilment

A customer checkout may contain products from multiple sellers. Create one customer-facing parent order and seller-specific fulfilment groups/sub-orders (or equivalent seller-scoped order records). Each seller sees only their own line items and shipment tasks. The customer sees one consolidated order view with per-seller shipment progress. Finance calculations and refunds must be item-level to support partial fulfilment and partial refunds.

## 9.5 Commission and settlement

- Commission rules should be versioned and effective-dated; store the applied rule snapshot on each commission entry.
- Calculate commission from the agreed eligible base (to be decided: item value before/after discount, tax and shipping).
- Create immutable commission ledger entries when an order reaches the agreed earning event, usually delivered and beyond return hold period; business must decide.
- Adjust entries for cancellations, returns, refunds, chargebacks and manual approved adjustments.
- Generate seller settlement batches for a defined period; finance user reviews and approves before payout.
- Store payout provider/bank reference, status, timestamps and reconciliation result; do not mark paid merely because a payout request was submitted.
# 10. REST API Design

The endpoint list below is a baseline contract outline. Detailed request/response JSON schemas, error codes and OpenAPI definitions should be produced during API implementation.

| Module | Example endpoints |
| --- | --- |
| Auth | POST /api/v1/auth/register, POST /auth/login, POST /auth/otp/send, POST /auth/otp/verify, POST /auth/refresh, POST /auth/logout |
| Public catalogue | GET /api/v1/categories, GET /collections, GET /products, GET /products/:slug, GET /sellers/:slug, GET /search |
| Customer | GET/PATCH /api/v1/me, GET/POST /addresses, GET /orders, GET /orders/:id |
| Cart | GET /api/v1/cart, POST /cart/items, PATCH /cart/items/:id, DELETE /cart/items/:id |
| Checkout | POST /api/v1/checkout/quote, POST /checkout/orders |
| Payments | POST /api/v1/payments/intent, POST /payments/webhooks/:provider, GET /payments/:id/status |
| Seller application | POST /api/v1/seller-applications, GET /seller-applications/me, POST /seller-applications/:id/documents |
| Seller products | GET/POST /api/v1/seller/products, GET/PATCH/DELETE /seller/products/:id, POST /seller/products/:id/submit |
| Seller orders | GET /api/v1/seller/orders, GET /seller/orders/:id, PATCH /seller/orders/:id/fulfilment, POST /seller/orders/:id/shipment |
| Admin sellers | GET /api/v1/admin/sellers, GET /admin/sellers/:id, POST /admin/sellers/:id/approve, POST /admin/sellers/:id/reject |
| Admin catalogue | GET/POST /api/v1/admin/products, PATCH /admin/products/:id, POST /admin/products/:id/approve |
| Admin orders | GET /api/v1/admin/orders, GET /admin/orders/:id, POST /admin/orders/:id/cancel |
| Finance | GET /api/v1/admin/settlements, POST /admin/settlements/:id/approve, POST /admin/settlements/:id/mark-paid |
| CMS/support | CRUD /api/v1/admin/cms/*; GET/POST /api/v1/support/tickets; POST /support/tickets/:id/messages |
| Bulk enquiries | POST /api/v1/enquiries, GET /api/v1/admin/enquiries, PATCH /api/v1/admin/enquiries/:id |

## 10.1 Standard response examples

Success:
{
  "success": true,
  "data": { },
  "meta": { "requestId": "..." }
}

Error:
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Please correct the highlighted fields.",
    "fields": { "phone": "Invalid phone number." }
  },
  "meta": { "requestId": "..." }
}

# 11. External Integrations

| Integration | Technical requirements |
| --- | --- |
| Payment gateway | Create payment intent/order server-side; verify signed webhooks; idempotency; status reconciliation; refunds; sandbox and production credentials. |
| Shipping provider | PIN-code serviceability, rate/ETA quote, shipment creation, label, tracking webhooks, cancellation and reverse pickup if supported. |
| SMS/OTP | Provider adapter, delivery status, template IDs, consent and rate limits; avoid hard dependency on one vendor. |
| WhatsApp | Approved templates and opt-in; send transactional notifications and support messages according to provider/platform rules. |
| Email | Transactional templates, bounce/error tracking and retry policy. |
| Object storage | Private seller-document bucket; public/CDN product-media bucket; file type/size validation and malware scanning where available. |
| Analytics | Consent-aware event tracking for product views, search, add-to-cart, checkout and purchase; avoid sensitive personal data. |

All third-party credentials must be stored in environment secrets/secret manager, never in source code or frontend bundles. Use separate sandbox and production credentials.

# 12. Security and Privacy Requirements

- Enforce HTTPS everywhere and HSTS at the edge.
- Use Helmet/security headers, strict CORS allowlists, request size limits and content-type validation.
- Protect state-changing cookie-authenticated requests against CSRF; use SameSite cookies and CSRF tokens where required.
- Prevent SQL injection through parameterised queries/ORM; prevent XSS through output encoding and safe rich-text sanitisation.
- Rate-limit authentication, search, checkout, upload and public enquiry endpoints.
- Validate upload extension, MIME type, size and actual file signature; randomise storage keys and block executable content.
- Keep seller verification documents private and accessible only to authorised reviewers and the relevant seller.
- Encrypt secrets and sensitive data in transit and at rest; restrict access to bank and identity data.
- Verify payment/shipping webhooks using signatures and replay protection.
- Maintain audit logs for admin approvals, product moderation, refunds, commissions, settlement changes and permission changes.
- Run dependency scanning, patch Node.js and packages, rotate secrets and conduct periodic access reviews.
- Define incident response, backup restore and data breach escalation procedures.
# 13. Non-Functional and Operational Requirements

| Area | Target / requirement |
| --- | --- |
| Availability | Set an MVP service target (suggested 99.5% monthly) and revisit based on hosting and support budget. |
| Performance | Target p95 API response under 500 ms for common cached/read endpoints, excluding third-party latency; measure rather than assume. |
| Frontend performance | Optimise Core Web Vitals; responsive images, code splitting, lazy loading and minimal blocking scripts. |
| Database | Connection pooling, query monitoring, slow-query review, indexes and tested migrations. |
| Scalability | Horizontal API/worker scaling; stateless API instances; database capacity planning and queue-based async work. |
| Backups | Automated daily full backups plus point-in-time recovery/WAL archiving where supported; test restore regularly. |
| Monitoring | Health/readiness endpoints, structured logs, error tracking, uptime checks, CPU/RAM/disk/DB/queue metrics. |
| Accessibility | Target WCAG 2.2 AA for core customer journeys where feasible. |
| Browser support | Latest two major versions of Chrome, Edge, Firefox and Safari; current Android/iOS browsers. |
| Localization | Persist content locale and currency explicitly; initial market India, INR, English with Hindi-ready architecture. |

# 14. Deployment and Environments

| Environment | Purpose | Controls |
| --- | --- | --- |
| Local | Developer workstations using Docker Compose for API, PostgreSQL and optional Redis. | Seeded non-production data; .env ignored by Git. |
| Development | Shared integration environment for feature testing. | Synthetic data; sandbox payment/shipping; debug logging. |
| Staging | Production-like acceptance and regression environment. | Production-like infrastructure; sandbox credentials; restricted access. |
| Production | Live customer, seller and admin systems. | TLS, production secrets, backups, monitoring, least privilege and change approval. |

Deployment requirements:

- Build immutable frontend and backend artifacts in CI.
- Run lint, unit tests, integration tests, dependency checks and build verification before deployment.
- Apply database migrations as a controlled release step with backup and rollback plan.
- Use health checks and graceful shutdown for API and worker processes.
- Serve static assets through Nginx/CDN and proxy API traffic to Node.js.
- Do not expose PostgreSQL or Redis ports publicly.
- Maintain rollback-capable releases and document recovery steps.
# 15. Testing Strategy

| Test level | Coverage |
| --- | --- |
| Unit | Pricing, discounts, commissions, order state machine, stock reservation, permissions and validation. |
| Integration | API + PostgreSQL transactions, migrations, repository queries, webhook processing and queue jobs. |
| Contract | OpenAPI request/response validation and third-party adapter mocks. |
| End-to-end | Buyer browse-to-order, payment success/failure, seller onboarding, product approval, fulfilment, return/refund and admin operations. |
| Security | RBAC/tenant isolation, IDOR, injection, XSS, CSRF, rate limits, upload abuse and webhook signature checks. |
| Performance | Catalogue/search load, checkout concurrency, inventory contention, API p95 and database query behaviour. |
| Recovery | Backup restore, failed worker retry, provider outage and payment reconciliation scenarios. |

## 15.1 Critical test scenarios

- Seller A must never read or modify Seller B's products, orders, documents or settlements.
- Customer cannot view another customer's order by guessing or changing an ID.
- Client-side price tampering must not alter the server-calculated payable amount.
- Two customers competing for the last unit must not both complete a successful purchase.
- Duplicate payment webhooks must not duplicate order confirmation, inventory deduction or ledger entries.
- Failed/abandoned payment must release inventory reservation according to configured expiry.
- Partial seller fulfilment and partial refunds must preserve correct parent-order totals and financial records.
- Only authorised finance roles can approve or mark settlements paid.
- Unverified GI/ODOP claims must not display as verified badges.
# 16. Technical Risks and Mitigations

| Risk | Mitigation |
| --- | --- |
| SEO limitations of client-rendered React | Run an SSR/SSG technical spike for public catalogue pages before launch. |
| Marketplace financial complexity | Use immutable ledger entries, item-level commission calculation and reconciliation reports. |
| Inventory race conditions | Atomic stock updates, row locks/reservations, idempotency and concurrency tests. |
| Seller data leakage | Tenant-scoped services, RBAC tests and server-derived seller identity. |
| Provider downtime | Adapter interfaces, retries with backoff, webhook reconciliation and manual operations fallback. |
| Large media uploads | Signed direct uploads, size limits, image processing and CDN. |
| Unclear policies | Make commercial/legal decisions before enabling live checkout and returns. |

# 17. Implementation Phases

| Phase | Engineering deliverables |
| --- | --- |
| Phase 0 – Foundation | Architecture decisions, repository, CI/CD, environments, DB migrations, design tokens, API conventions and auth. |
| Phase 1 – Marketplace core | Customer storefront, categories, products, search/filter, seller applications, admin verification and catalogue moderation. |
| Phase 2 – Commerce | Cart, checkout, payment gateway, inventory reservations, orders, notifications and customer order history. |
| Phase 3 – Seller operations | Seller dashboard, fulfilment, shipment integration, returns workflow and seller reports. |
| Phase 4 – Admin and finance | Commissions, settlement ledger, payouts, CMS, support, analytics and audit reporting. |
| Phase 5 – Launch hardening | SEO rendering, accessibility, security review, load tests, backups, monitoring, UAT and production rollout. |

# 18. Decisions Required Before Development

1. Confirm Express.js and the ORM choice (Sequelize or Prisma).
1. Confirm whether storefront SSR/SSG is required in MVP and choose implementation approach.
1. Select payment gateway, shipping aggregator, SMS/OTP, WhatsApp, email and object-storage providers.
1. Confirm seller verification rules and document list.
1. Confirm seller fulfilment model: seller-dispatched, platform-dispatched or hybrid.
1. Define commission basis, earning event, return hold period, payout schedule and reconciliation ownership.
1. Define inventory ownership and whether a parent order is split into seller fulfilment orders.
1. Approve COD rules, delivery charges, shipping SLAs, cancellation, return and refund policies.
1. Confirm English/Hindi launch scope and content translation ownership.
1. Confirm hosting provider, expected traffic, initial seller/product count, backup retention and service-level target.
# 19. Definition of Technical Readiness

- Architecture, data model, API contract and third-party integration decisions are approved.
- All critical user journeys have passing automated tests in staging.
- Seller tenant isolation and customer order privacy tests pass.
- Payment webhook signature, idempotency and reconciliation tests pass.
- Database migrations and backup restoration have been tested.
- Production secrets, TLS, monitoring, alerting and incident contacts are configured.
- Legal/customer policies and seller agreement are approved and published.
- Performance, accessibility and security acceptance checks are signed off.
# 20. Final Technical Recommendation

Start with a JavaScript modular-monolith Node.js/Express backend, PostgreSQL, and three React applications (customer storefront, seller portal and admin portal) in a shared monorepo. Keep the backend domain modules and database boundaries clean. Add Redis and background workers when asynchronous notification, reconciliation and settlement workloads need them. Prioritise tenant isolation, payment correctness, stock integrity and seller finance auditability from the beginning; these are the highest-risk areas in a multi-vendor marketplace.

This TRD is a proposed technical baseline aligned with the Sakhi Cart PRD. It is not a substitute for final architecture review, provider selection, legal/compliance review or detailed API/database design sign-off.
