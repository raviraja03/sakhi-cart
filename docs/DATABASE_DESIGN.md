# Database design (Milestone 2)

PostgreSQL is the system of record. The schema lives in SQL migrations
([apps/api/database/migrations](../apps/api/database/migrations)); Sequelize models are generated from the migrated
schema and checked by a test, so the two cannot drift. `sequelize.sync()` is never called.

Counts: **63 application tables** in 10 migrations, plus two bookkeeping tables (`schema_migrations`, `schema_seeds`).

## Conventions

| Topic | Rule |
|---|---|
| Primary keys | UUID (`gen_random_uuid()`), except `system_settings` (text key) and join tables (composite keys). No sequential IDs are exposed. Human-readable numbers (`order_number`, `ticket_number`) come from sequences and are separate unique columns. |
| Money | **Integer paise** in `*_minor` columns (`integer`, or `bigint` for settlement totals). No floats, no `numeric`, no `money`. Percentages are **basis points** (1000 = 10%). A test fails if any `*_minor` column is not an integer type. Currency is INR only (`CHECK (currency = 'INR')`) until multi-currency is approved. |
| Time | `timestamptz` everywhere, stored and served in UTC (connection time zone is UTC). The UI converts to Asia/Kolkata. A test fails on any `timestamp without time zone`. |
| `updated_at` | Maintained by a trigger, so SQL scripts and other writers cannot leave it stale. |
| Status fields | `text` with `CHECK (status IN (...))`, not PostgreSQL enums, so a new state is a one-line migration instead of an `ALTER TYPE`. |
| Case-insensitive uniqueness | Unique indexes on `lower(email)`, `upper(sku)`, `upper(coupon code)`; no `citext` extension needed. |
| Deletes | Orders, payments, refunds, commission and settlement records use `ON DELETE RESTRICT`: they are retained, never cascaded away (TRD 8.3). A test enforces that none of these tables cascades. Users are soft-deleted (`status`, `deleted_at`). |
| Append-only tables | `audit_logs`, `inventory_movements`, `order_status_history`, `order_addresses`, `shipment_events`, `payment_events`, `seller_verification_events` reject `UPDATE` and `DELETE` through a trigger. Corrections are new rows. |
| Indexes | Every foreign key has a leading-column index (a test enforces it), except "who did it" audit columns (`created_by`, `approved_by` ...) that are never queried. Partial indexes are used for hot filtered lists (`WHERE status = 'ACTIVE'`, `WHERE status = 'QUEUED'`). Full-text search uses a generated `tsvector` column with a GIN index (no extension required). |
| Authoritative rules in the database | Constraints enforce what must never be wrong, whatever code writes the row (see below). |

## Modules and tables

| Module | Tables |
|---|---|
| Users, roles, permissions | `users`, `roles`, `permissions`, `role_permissions`, `user_roles`, `user_sessions` (portal, absolute expiry, MFA state, revoke reason), `otp_codes` (HMAC only), `login_attempts` |
| Customers | `customer_profiles`, `addresses`, `wishlist_items` |
| Sellers | `sellers`, `seller_users`, `seller_bank_accounts` (account number encrypted), `seller_verification_events` (status changes, document reviews, notes), `seller_categories`, `regions`, `crafts` |
| Seller documents | `seller_documents` (object keys only; files live in private storage) |
| Categories | `categories` (self-referencing tree), `collections`, `collection_products` |
| Products | `products`, `product_provenance` (ODOP / GI / SHG / handmade claims with admin verification) |
| Product variants | `product_variants` |
| Product media | `product_media` |
| Inventory | `inventory_items` (current stock), `inventory_movements` (ledger), `stock_reservations` |
| Carts | `carts`, `cart_items` |
| Orders | `orders`, `order_addresses`, `seller_orders`, `order_items`, `order_status_history` |
| Payments | `payments`, `payment_events`, `refunds`, `webhook_events`, `idempotency_keys` |
| Shipments | `shipments`, `shipment_items`, `shipment_events` |
| Commissions | `commission_rules`, `commission_entries` |
| Settlements | `seller_settlements`, `settlement_items`, `payout_transactions` |
| Coupons | `coupons`, `coupon_redemptions` |
| Reviews | `product_reviews` |
| Enquiries | `enquiries` |
| Support tickets | `support_tickets`, `support_messages` |
| CMS | `cms_pages`, `banners`, `faqs`, `policy_versions` |
| Notifications | `notification_templates`, `notifications` |
| Audit logs | `audit_logs` (plus `system_settings` for configuration) |

## Entity relationships (core)

```mermaid
erDiagram
  users ||--o{ user_roles : has
  roles ||--o{ user_roles : grants
  roles ||--o{ role_permissions : holds
  permissions ||--o{ role_permissions : in
  users ||--o| customer_profiles : "is a"
  users ||--o{ addresses : saves
  users ||--o{ seller_users : "works for"
  sellers ||--o{ seller_users : employs
  sellers ||--o{ seller_documents : submits
  sellers ||--o{ seller_bank_accounts : "is paid to"
  sellers ||--o{ products : lists
  categories ||--o{ categories : "parent of"
  categories ||--o{ products : contains
  products ||--o{ product_variants : "sold as"
  products ||--o{ product_media : shows
  products ||--o{ product_provenance : claims
  product_variants ||--|| inventory_items : "stock of"
  product_variants ||--o{ inventory_movements : "ledger of"
  carts ||--o{ cart_items : holds
  product_variants ||--o{ cart_items : "in"
  users ||--o{ orders : places
  orders ||--o{ seller_orders : "split into"
  sellers ||--o{ seller_orders : fulfils
  seller_orders ||--o{ order_items : contains
  orders ||--o{ order_items : has
  orders ||--o{ payments : "paid by"
  payments ||--o{ refunds : "refunded by"
  seller_orders ||--o{ shipments : ships
  shipments ||--o{ shipment_items : carries
  order_items ||--o{ shipment_items : "shipped in"
  order_items ||--o{ commission_entries : earns
  commission_entries ||--o| settlement_items : "settled in"
  seller_settlements ||--o{ settlement_items : lists
  seller_settlements ||--o{ payout_transactions : "paid by"
  products ||--o{ product_reviews : receives
  support_tickets ||--o{ support_messages : contains
```

## Rules enforced by the database

These hold even if application code has a bug (and are covered by `tests/constraints.test.js`):

- An order's `total = subtotal - discount + shipping + tax` (also per seller order); an order item's
  `line_total = unit_price * quantity - discount`.
- Prices and quantities are non-negative; `compare_at` is never below the selling price.
- A seller can be `ACTIVE` only when verification is `APPROVED`. A product can be `ACTIVE` only with an approval
  and publication timestamp (TRD 9.2).
- **Last-unit safety:** `inventory_items` has `CHECK (reserved <= on_hand)` and the reservation is a single atomic
  `UPDATE`, so of three concurrent buyers for one unit exactly one succeeds (tested).
- A settlement can be `PAID` only with an approver, approval time, paid time and payout reference; a commission
  entry can be settled at most once (`UNIQUE settlement_items.commission_entry_id`); only one `EARNING` entry exists per
  order item; the net amount always equals `gross - commission + adjustment`.
- One default address per user, one active owner per seller, one primary bank account per seller, one active cart per
  user.
- A policy can be `PUBLISHED` only when marked legally approved, and only one version per policy is published.
- A provenance claim shows as verified only through an explicit `VERIFIED` status with a timestamp; the public API
  exposes only verified claims.
- Webhooks are de-duplicated by `UNIQUE (provider, event_id)`; client retries by `idempotency_key` (orders, payments,
  refunds) and `idempotency_keys (scope, key)`.

## Business decisions deliberately NOT encoded

PRD section 11 and TRD section 18 list decisions the client has not made. The schema supports each one without
choosing it, and the seeders contain no invented values:

| Open decision | How the schema leaves it open |
|---|---|
| Commission rate, basis, earning event, hold period | `commission_rules` (rate in bps, fixed fee, `basis`, effective dates, scope global / category / seller); every `commission_entries` row stores a `rule_snapshot`. No rule is seeded. |
| Tax inclusive or exclusive | `tax_minor` is a separate column; `line_total_minor` excludes tax. |
| Shipping charges, COD rules, SLAs, return and refund windows | Not in the schema as constants. `payment_method` allows `COD`; fees live on orders (`shipping_minor`) and will come from `system_settings` when approved. |
| Payment gateway and shipping provider | `provider` is free text on `payments` and `shipments`; provider IDs are nullable and unique per provider. |
| Seller verification document list | `seller_documents.document_type` check list is the proposed set; changing it is a one-line migration. |
| Whether a parent order is split per seller | Implemented as the TRD default: `orders` + one `seller_orders` per seller. |
| Stock reservation hold time | A technical default of 15 minutes in `system_settings` (`checkout.stock_reservation_minutes`), flagged "confirm with client". |

## Changing the schema

1. Add a new numbered file in `apps/api/database/migrations/` with `-- migrate:up` and `-- migrate:down` sections.
   Never edit a migration that has been applied outside your machine (the eight in this milestone were edited
   freely because nothing had been released).
2. `npm run db:migrate -w apps/api`, then `npm run db:models -w apps/api` to regenerate the models, and review the diff.
3. `npm test -w apps/api`. The migration test reverts everything and re-applies it, so a broken `down` fails CI.
4. In production, migrations are a separate release step after a backup (TRD 14); the API reports `503` on
   `/health/ready` while any migration is pending.

Known limitation: overlapping commission-rule date ranges are resolved by `priority` in the application, not blocked by
an exclusion constraint (that would need the `btree_gist` extension).
