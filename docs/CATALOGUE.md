# Catalogue management

Milestone 2, catalogue phase (requested as "Milestone 2, Phase 3"). Sellers list products with variants, photos, stock and
provenance claims; platform staff moderate them, verify claims, run the classification (categories, crafts, regions) and
merchandising (featured products, collections). The storefront catalogue reads the same data through the public API.
Code: `apps/api/src/modules/catalogue`, migration `0011_catalogue_management.sql`.

## Product life cycle

```mermaid
stateDiagram-v2
  [*] --> DRAFT: seller creates
  DRAFT --> PENDING_REVIEW: seller submits (checklist complete)
  REJECTED --> PENDING_REVIEW: seller fixes and resubmits
  PENDING_REVIEW --> DRAFT: seller withdraws
  PENDING_REVIEW --> APPROVED: moderator approves
  PENDING_REVIEW --> ACTIVE: moderator approves a product that was on sale before
  PENDING_REVIEW --> REJECTED: moderator rejects (reason required)
  APPROVED --> ACTIVE: seller puts it on sale
  ACTIVE --> OUT_OF_STOCK: nothing sellable (automatic)
  OUT_OF_STOCK --> ACTIVE: stock added (automatic)
  ACTIVE --> INACTIVE: seller takes it off sale
  INACTIVE --> ACTIVE: seller puts it back
  ACTIVE --> PENDING_REVIEW: seller edits content
  ACTIVE --> REJECTED: moderator takes it down
  ACTIVE --> ARCHIVED: seller deletes a product with history
```

| Status | On the storefront | Seller can edit | Notes |
|---|---|---|---|
| DRAFT | no | yes | |
| PENDING_REVIEW | no | no (withdraw first) | Oldest first in the moderation queue |
| APPROVED | no | yes | Approved, not yet put on sale by the seller |
| ACTIVE | yes | yes | |
| OUT_OF_STOCK | yes, as sold out | yes | Set by the database from stock, never by a person |
| INACTIVE | no | yes | Seller paused it |
| REJECTED | no | yes | Reason shown to the seller; also used for take-downs |
| ARCHIVED | no | no | Replaces deletion when the product has order or stock history |

**Nothing is approved automatically.** Approval needs `products.approve`; rejection and take-down `products.moderate`.

**Edits after approval.** A change to what customers are told (title, descriptions, category, craft, region, materials,
colour, care, dimensions, weight, tags, HSN code, made-to-order, a new variant or changed variant options, a new photo) sends
a live product back to PENDING_REVIEW and off sale. Price, discount, stock, low-stock level, lead time, switching a variant
on or off, alt text and photo order do not need review. When the reviewer approves a product that was on sale before the
edit, it goes straight back on sale (the admin screen pre-ticks this; it can be unticked). The list is in
`catalogue/rules.js` (`REVIEWED_FIELDS`). There is no "pending revision" copy: the product is off sale while its change waits.

**Delete or archive.** A product that was never ordered, never reserved and never held stock is deleted with its photos and
evidence files. Anything else is archived, because order records and the stock ledger point at it. Variants follow the same
rule (switched off instead of deleted). Opening stock is a ledger entry, so a product created with stock is archived.

**Submission checklist** (the API refuses a submission that fails it): title, description of 40+ characters, category,
region, at least one material, an active variant with a price, a photo with alt text, and a lead time for made-to-order items.

## Variants, SKUs and prices

Every product has at least one variant; the variant holds the SKU, price, optional original price (discount), weight and
stock. Up to 3 option names (for example Size and Colour), the same names on every variant, each combination unique. SKUs are
unique across the marketplace regardless of case (`SC-…` is generated when left empty). The product's listed price is
its cheapest active variant: the database keeps `products.base_price_minor` and `compare_at_price_minor` in step by trigger.
Money is integer paise. A discount needs the original price to be higher than the selling price.

## Photographs

JPG, PNG or WebP up to 8 MB (`IMAGE_UPLOAD_MAX_BYTES`), at least 400 px on the shorter side, up to 8 per product, alt text
required. The format is read from the file's bytes, then the image is **decoded and re-encoded** to WebP (1600 px and 600 px
copies): this removes EXIF data such as the GPS position of the maker's home, applies the camera rotation and drops anything
hidden in the file. Files live under `MEDIA_DIR` with server-generated keys (`products/<product>/<uuid>.webp`) and are served
at `/media` with a one-year immutable cache (new upload, new key). In production serve `MEDIA_DIR` from Nginx or a CDN and
set `MEDIA_BASE_URL`; Docker mounts it as the `media` volume. An S3-compatible driver can replace `integrations/mediaStore.js`.

## Handmade, GI, ODOP and SHG claims

A seller **states** a claim per product (type, optional reference number and text) and attaches evidence: up to 5 PDF, JPG
or PNG files (checked like onboarding documents, stored privately, downloaded only through authenticated endpoints), or an
approved onboarding document such as the SHG certificate.

| Claim status | Meaning | Shown to customers |
|---|---|---|
| UNVERIFIED | stated, no evidence yet | no |
| PENDING | evidence waiting for a reviewer | no |
| VERIFIED | a reviewer checked the evidence | **yes, as a badge, and in the Handmade / ODOP / GI / SHG filters and pages** |
| REJECTED | not verified; the reason is shown to the seller | no |

Rules that protect the badges:
- The seller API has no status field: a seller cannot mark a claim verified (sending one is a 400).
- Only users with `products.verify_claims` (Catalogue manager, Super admin) can verify or reject.
- **The database refuses** a verification (trigger `sakhi_provenance_guard`) that has no named verifier, whose verifier is a
  member of the selling business, or that has no evidence. This holds even for direct SQL.
- Changing a verified claim's reference or evidence document, or removing evidence, sends it back to PENDING; the badge
  disappears until it is verified again. Adding evidence keeps it verified.
- A verification can be withdrawn (rejected) later, for example when a certificate expires.
- Every reviewer download of evidence is audited.

`products.is_handmade` now only records that a Handmade claim exists; the storefront's Handmade badge and filter use
verified claims only.

## Stock

`inventory_items` holds on-hand and reserved units per variant (available = on hand − reserved); `inventory_movements` is
the append-only ledger, with one entry for every change: RECEIPT, RETURN, DAMAGE, ADJUSTMENT (a stock count, with a reason),
RESERVE, RELEASE and SALE.

- **No overselling.** Every change is a single conditional UPDATE plus the CHECK `reserved <= on_hand OR allow_backorder`,
  so two buyers racing for the last unit cannot both win (tested with concurrent holds). Units held for buyers cannot be
  written off.
- **Reservations** (`inventory.service.js`): `reserveStock` holds units for a cart or an order for `RESERVATION_TTL_MINUTES`
  (default 15); `reserveMany` holds several lines all-or-nothing in variant-id order (no deadlocks between checkouts);
  `commitReservation` sells them; `releaseReservation` returns them; a sweeper in every API process releases expired holds
  each minute (`FOR UPDATE SKIP LOCKED`, safe with several instances). Only products on sale from active sellers can be held.
  The cart and checkout endpoints that call these are the next phase.
- **Made to order** products never run out (`allow_backorder`); a sale takes shelf units first.
- **Status follows stock.** A trigger switches ACTIVE ↔ OUT_OF_STOCK when the last sellable unit goes or comes back.
- **Low-stock alerts.** Each variant has an alert level (default 2). When available stock falls to it, the database writes an
  in-app notification (LOW_STOCK, or OUT_OF_STOCK at zero) for the owner and staff with `seller_inventory.manage`. Sellers see
  them on the Stock page; admins see low stock across sellers at `GET /admin/inventory?lowStock=true`. No e-mail or SMS yet.

## Classification and merchandising (admin)

- **Categories** have two levels (category, subcategory); the database refuses a third. **Crafts** have a home region.
  **Regions** are states, union territories or zones. Anything in use cannot be deleted (hide it instead), and something with
  products on sale cannot be hidden until they are moved. Renaming refreshes search immediately. Needs `categories.manage`.
- **Featured products** (`collections.manage`): lead the "popular" sort and the storefront's best-seller rail; only products on
  the storefront can be featured; rejecting or archiving a product unfeatures it.
- **Collections**: MANUAL (chosen products, in order) or RULE (saved filters such as `{ "filters": { "identity": ["gi"] } }`,
  always current). `showOnHomepage` and `homepageRank` decide the homepage collections (`GET /collections?homepage=true`).

## Search and filtering

All in PostgreSQL (`search.service.js`):
- **Full text**: a weighted `tsvector` (title A; craft, category, tags and materials B; summary, colour, region and seller C;
  description D), English stemming and prefix matching, ranked by `ts_rank_cd`. GIN index `products_search_idx`. Maintained by
  trigger because craft, category, region and seller names live in other tables.
- **Typos**: when nothing matches, a trigram search on `search_text` (GIN `gin_trgm_ops`, `pg_trgm`) finds near spellings and
  returns `matchedBy: "fuzzy"` and a `didYouMean` correction ("madhubni" → "madhubani").
- **Filters**: category or subcategory, seller, craft, region, material (GIN on `materials`), identity (verified claims, partial
  index), in stock, price range, new, featured, tag, collection. Sorts: relevance, popularity, newest, price both ways, each
  backed by a partial index over the public statuses.
- **Facets** are disjunctive (each group counted without its own filter).
- User text only reaches SQL as bind parameters; tsquery syntax is stripped (letters and digits only).
- A test asserts with `EXPLAIN` that search, trigram, material and price queries use their indexes.

## Storefront

With `VITE_API_BASE_URL` set, the shop, category, collection, Handmade / ODOP / GI / SHG pages, search and suggestions,
product pages, related and recently viewed products, seller, region and craft pages read the API
(`src/data/api/liveCatalog.js`, same shapes as the demo, so the pages are unchanged). Without it, or with
`VITE_CATALOGUE_SOURCE=demo`, the Milestone 1 demo catalogue is used. Still demo in both modes: homepage editorial content,
impact figures and the journal. Customer reviews do not exist yet, so live products show no rating.

New screens: `/seller/products` (list by status, low-stock notice), `/seller/products/new` and `/seller/products/:id`
(details, photos, variants and prices, claims and evidence, status actions, history), `/seller/inventory` (stock, adjustments,
alert levels, movement history, alerts); `/admin/products` (review queue, claims to verify, featured) and
`/admin/products/:id` (approve, reject or take down, internal notes, verify claims, feature), `/admin/catalogue` (categories,
subcategories, crafts, regions), `/admin/collections`.

## Endpoints

Public: `GET /catalogue/search` (items + facets), `/products`, `/products/by-ids`, `/products/:slug`, `/products/:slug/related`,
`/search/suggestions`, `/categories[/:slug]`, `/collections[/:slug]`, `/crafts[/:slug]`, `/regions[/:slug]`, `/sellers[/:slug]`.
Seller and admin endpoints are listed in the OpenAPI document (`/api/v1/docs`, tags "Seller catalogue" and "Catalogue admin").

## Known gaps

| Gap | Note |
|---|---|
| Cart and checkout do not use the API yet | Reservation functions exist and are tested; the endpoints are the commerce phase. The storefront cart still stores product prices client-side. |
| No pending-revision copy | Editing content takes a live product off sale until approved. |
| No malware scan of evidence files | Same as onboarding documents; reviewers should open files in a sandboxed viewer. |
| No e-mail/SMS for stock alerts or moderation decisions | In-app alerts only; no provider chosen. |
| No image moderation tooling | Reviewers look at photos; no automatic checks for duplicates or inappropriate content. |
| Category images, seller logos and covers are not uploadable | Category and seller cards use the most popular product's photo. |
| Search terms are English-stemmed only | Hindi and transliteration variants are not handled. |
| Required evidence per claim | The accepted documents are a proposal to confirm with the client (CLAIM_HELP in the storefront). |
| Seller and admin screens not clicked through in a browser | Public pages were checked in headless Edge against a running API; the portal screens build and their API is integration tested. |
