# Storefront on the production backend

The customer website (`apps/storefront`) now reads its catalogue, content and shopping data from the API and PostgreSQL.
The Milestone 1 design and journeys are unchanged. (Requested as "Milestone 2, Phase 5".)

## One codebase, two data sources

| Build | Catalogue, content, cart | When |
|---|---|---|
| **Live** | The API (`/api/v1`) | `VITE_API_BASE_URL` is set (normally `/api/v1`) |
| **Demo** | The Milestone 1 sample data in `src/data/demo`, in the browser | `VITE_API_BASE_URL` unset, or `VITE_CATALOGUE_SOURCE=demo` |

The choice is made **at build time**. The `#catalogue-source` and `#checkout-source` aliases in
`apps/storefront/vite.config.js` point at either `liveCatalog.js` / `liveCheckout.js` or `demoCatalog.js` /
`demoCheckout.js`. A live build therefore contains **no demo products, sellers or product photos**. This was checked: a
live production build has none of the demo product titles or seller names, and emits only the 3 hero photographs and the
logos. Tests run on the demo data unless `VITE_CATALOGUE_SOURCE=api` is set. The live modules have their own tests, which
simulate the API (`src/data/api/liveStorefront.test.js`).

What a live build still takes from `src/data`:

- The generated craft artwork (pattern and colour) shown when a product has no photo.
- Editorial copy: the hero headline, the mission and how-it-works text, the About, FAQ and policy drafts, and the built-in
  craft guides in the journal.
- Nothing for checkout: a live build uses the server checkout (quote, order, payment); see below. The sample coupons,
  shipping estimate and demo checkout in `src/data` are used by the demo build only.

## What comes from the API

| Storefront | API | Notes |
|---|---|---|
| Categories, subcategories, menus | `/categories`, `/categories/:slug` | The menus use the live list. The built-in list shows only until it loads |
| Shop, category, search, sort, filters, facets | `/catalogue/search`, `/search/suggestions` | Full-text and trigram search in PostgreSQL |
| Handmade, ODOP, GI Tag, SHG pages | `/catalogue/search?identity=…` | Only claims a reviewer **verified** count. A claim also needs its validity date (if any) not to have passed, India date; a GI claim also needs a GI name and an origin (GI claims approved before Phase 5 have neither and are left out) |
| Verified GI badge and product-page GI section | `/products/:slug` (`verifiedProvenance[].gi`: `name`, `originPlace`, `originRegion`, `verifiedAt`, `validUntil`) | Phase 5. Shown only for an approved, unexpired GI claim with a GI name and an origin (the storefront checks these values too, `isCompleteGi`, not just the presence of `gi`); proprietor, authorised user, documents and notes are never public. Label "Verified GI" / "सत्यापित जीआई"; the section carries a disclaimer that it is not a government certificate |
| Seller GI verification (`/seller/gi-verification`) | `GET /seller/gi-verifications`, `PUT /seller/products/:id/claims/GI`, `POST …/claims/GI/evidence`, `POST …/claims/GI/submit`, `POST …/claims/GI/withdraw` | Phase 5. Hindi and English. Draft, documents, review and submit, tracking, corrections and resubmission; locked while in review |
| Seller sign-up (`/seller/sign-up`) | `GET /seller-onboarding/options` (`locations`), `POST /auth/seller/register`, `POST /auth/otp/verify` (REGISTER, phone) | Phase 6. Hindi and English. Required: seller name, mobile, state, district (ids; district list follows the state; only states with master districts, today Rajasthan). Optional: group name, type, e-mail (kept as the application contact e-mail, not a sign-in e-mail; the code step says so), password. Mobile verified by code, then the application page |
| Seller application / profile completion (`/seller/application`) | `GET/PATCH /seller/application`, `POST /seller/application/submit` | Phase 6: completion progress and missing items translated; partial saves; state and district from the master (`regionId` + `districtId` together); legacy sellers outside the master keep typed fields; a typed district that is not in the list is shown as "not linked" and kept until the seller chooses one. Submission rules unchanged |
| Best sellers, new arrivals, collections | `/collections`, `/catalogue/search?collection=…` | Rule or manual collections set up in the admin panel |
| Product page | `/products/:slug`, `/products/:slug/related` | Real photos, variants with their own price and stock, seller, verified provenance |
| Seller profiles, crafts, regions | `/sellers…`, `/crafts…`, `/regions…` | Only active, approved sellers |
| Districts (homepage section, `/districts`, `/districts/:state/:district`) | `/districts`, `/districts/:state/:district`, `/catalogue/search?district=<id>` | District master from migration 0022; a product belongs to its seller's district. Counts use the storefront visibility rule. Unknown ids are 404. The homepage section reads its state from the section config and hides itself on a 404. Product rows carry `seller.districtRef` for the seller location |
| Homepage banners, section order and visibility | `/cms/homepage` | Live `HOME_HERO` banners become the homepage carousel (`HeroCarousel`: Hindi or English text with fallback to the other language, separate phone image); with none, the standard hero shows. `ANNOUNCEMENT` banners fill the top strip |
| Artisan stories and journal | `/cms/stories`, `/cms/journal`, `/cms/pages/:slug` | Shown first, then the built-in craft guides. A story about a seller links to that seller |
| Impact figures | `/catalogue/stats` | Counted live. Nothing is estimated |
| Image credits | `/catalogue/image-credits` | Product photos that carry a credit |
| Sign-in, sign-up, profile, addresses | `/auth/…`, `/me`, `/me/addresses` | Built in the authentication phase. Now part of the account page |
| Cart | `/cart…` | See below |
| Wishlist | `/me/wishlist…` | See below |

Testimonials are left out of the live site, because there are no real customer testimonials yet. Product ratings appear
only once real reviews exist.

## Cart

- **Guests** get a server cart identified by a random 256-bit token. The token is kept in an `HttpOnly`,
  `SameSite=Strict` cookie (`sc_cart`), scoped to `/api/v1/cart`. Only its SHA-256 hash is stored, so the database never
  holds a usable token. A guest cart expires after 30 days without use; a background job marks it ABANDONED. Every write
  checks the `Origin` header, which protects the cookie case against cross-site requests.
- **Customers** have one cart (a unique index enforces this), so it follows them across devices.
- **Merge after sign-in.** `features/shop/ShopSync.jsx` restores the session first, so the guest cart never flashes by. It
  then calls `POST /cart/merge`: the guest lines are added to the customer's cart, quantities of the same item are added
  together and capped, and the guest cart becomes MERGED. Signing out shows the (empty) guest cart again.
- **Prices and stock are re-checked on every read.** Unavailable and out-of-stock lines are flagged and left out of the
  totals. A quantity above what can be sent is reduced. A price change since the item was added is reported once. The cart
  page shows these notices, and checkout stops with "your cart changed" if anything differs from what the customer saw.
- **Changes show at once.** The screen updates immediately, then the server's answer replaces it. A refused change (for
  example, sold out) reloads the cart and shows a message.
- Limits: up to 50 different items, and up to 10 of each (fewer when stock is lower; made-to-order and backorder items
  allow 10).

## Wishlist

Guests keep their wishlist in the browser. When a customer signs in, the products saved in that browser are merged into
their account (`POST /me/wishlist/merge`; ids from the old demo data are ignored). After that, every change is saved on the
server, so the wishlist follows them. Signing out clears it from the browser. A saved product that leaves the storefront
stays saved and is listed separately as unavailable.

## Checkout

*Corrected in client feedback Phase 7.2 (Batch C): this section described checkout as a demo. Since "Milestone 2, Phase 6"
(customer commerce, [CHECKOUT_PAYMENTS.md](CHECKOUT_PAYMENTS.md)) the live build places real orders on the server.*

**Live build** (`/checkout` loads `pages/shop/LiveCheckoutPage.jsx`; the customer must be signed in):

1. The page shows the quote from `POST /checkout/quote`: items, problems, coupon, delivery charge for the PIN code, GST
   included and total, all priced by the server from the **server cart**.
2. Placing the order (`POST /checkout/orders`, with an `Idempotency-Key`) sends only the address and the total the
   customer saw. The server re-prices everything and stops with `PRICE_CHANGED` if its total differs. The order is
   created as `PENDING_PAYMENT`, stock is held and the cart is closed.
3. Payment (`features/checkout/payOrder.js`, `lib/razorpay.js`): the storefront opens the Razorpay Checkout window with the
   details the server returned and sends the result to `POST /checkout/orders/:id/verify`. The order counts as paid only
   when the server says so: it checks the signature and fetches the payment from the gateway, or a signed webhook confirms
   it. A declined or closed payment can be retried with `POST /checkout/orders/:id/pay`.
4. A confirmed or still-pending payment opens the server's order page (`/account/orders/:id`); the account lists the
   customer's orders from `/me/orders`.

**Payment provider: what is and is not integrated.**
- The API has a Razorpay adapter (`apps/api/src/integrations/payments/razorpay.js`). It is used only when `RAZORPAY_KEY_ID`
  and its secrets are configured; without them checkout answers 503 (`integrations/payments/index.js`).
- In this repository it is exercised only against simulated gateways: the API tests use `tests/helpers/fakeRazorpay.js`,
  and the end-to-end suite uses a local fake Razorpay (`e2e/fake-razorpay.mjs`, no internet, no real keys, no real money).
  CHECKOUT_PAYMENTS.md records Razorpay **test mode** only. No live keys have been requested or used, and no real payment
  has been taken.
- Going live needs Razorpay account activation with written approval, live keys and webhook registration on the deployed
  domain (OPERATIONS_CHECKLIST B3). In production the API refuses a live key unless `PAYMENTS_LIVE_APPROVED=true`.
  Nothing is deployed yet.

**Demo build** (no API): `/checkout` loads `pages/shop/CheckoutPage.jsx`, the Milestone 1 demo checkout. It takes no payment,
records the order only in the browser and labels it as a demo. `data/api/liveCheckout.js` (a demo order priced from the
server cart, the earlier interim behaviour) is not used by the `/checkout` route of a live build.

## SEO

- **Readable URLs are unchanged:** `/products/<slug>`, `/category/<category>/<subcategory>`, `/sellers/<slug>`,
  `/collections/<slug>`, `/crafts/<slug>`, `/regions/<slug>`, `/journal/<slug>`.
- **Server-rendered metadata.** Nginx sends those URLs, and the home page, to `GET /api/v1/seo/page`
  (`deploy/nginx/sakhicart-live.conf`). That route returns the built `index.html` with the page's own title, description,
  canonical URL, Open Graph and Twitter tags, schema.org JSON-LD, and a plain-HTML summary (heading, text and links) inside
  `#root`. Crawlers and link previews (WhatsApp, Facebook, X) see the real page. The app replaces the summary when it
  starts. Unknown or unlisted pages return 404 with `noindex`. If the API is down, Nginx serves the plain app shell.
- **Structured data.**
  - Product pages: `Product` with an `Offer` in INR, or an `AggregateOffer` when variant prices differ. Availability is
    `InStock`, `LimitedAvailability`, `OutOfStock` or `MadeToOrder`. Brand and seller are included.
  - Product and category pages: `BreadcrumbList`.
  - Seller pages: `Organization`.
  - Home page: `Organization` and `WebSite` with a search action.
  - Journal articles from the CMS: `Article`.
  - No rating is published.
  - The app renders the same JSON-LD itself (`lib/structuredData.js`), for crawlers that run JavaScript.
- **Sitemap.** `/sitemap.xml` is generated live by the API from public products, categories, sellers, collections, crafts,
  regions and CMS journal pages. The live build writes only `robots.txt`. Built-in craft guides are not listed.
- **Escaping.** Every value is HTML-escaped, and JSON-LD is serialised so catalogue text can never close its `<script>`
  element (tested).

API settings: `PUBLIC_SITE_URL` (the site's origin), `STOREFRONT_INDEX_FILE` (the deployed `index.html`), and
`SEO_ALLOW_INDEXING`, which must match the build's `VITE_ALLOW_INDEXING`.

## Development

```bash
npm run db:local                       # embedded PostgreSQL (leave running)
npm run db:migrate && npm run db:seed  # development seeds include the Milestone 1 catalogue (seeder 007)
npm run api:dev                        # http://localhost:4000
# apps/storefront/.env.local: VITE_API_BASE_URL=/api/v1
npm run storefront:dev                 # http://localhost:5173, proxies /api to the API (npm run dev starts all apps)
```

Seeder `007_demo_catalogue` (development only) imports the Milestone 1 catalogue from
`apps/api/database/seeders/data/demo-catalogue.json`:

- 12 fictional sellers and 48 sample products, with variants for every option combination and stock matching the demo
  (in stock, few left, out of stock, made to order).
- Each product's photograph, re-encoded like an upload, with its credit and licence.
- The 8 collections.
- Sample GI, ODOP, SHG and Handmade claims. Each has a placeholder evidence file marked DEMO-ONLY and is verified by the
  seeded admin, so it passes the same database guard as a real claim.

To refresh the JSON after changing the demo data, run `node scripts/export-demo-catalogue.mjs` in `apps/storefront`.
Undoing the seeder archives the imported products rather than deleting them.

On Windows with Git Bash, set `MSYS_NO_PATHCONV=1` when passing `VITE_API_BASE_URL=/api/v1` on the command line.
Otherwise Git Bash turns it into a Windows path.

## Verification (16 December 2026)

- **API:** cart, merge, revalidation and wishlist tests (`tests/shop.test.js`), and rendering and sitemap tests
  (`tests/seo.test.js`), against real PostgreSQL.
- **Storefront:** 467 tests, all passing. 13 of them are new tests for the live mode, the structured data and escaping;
  the rest are the existing Milestone 1 tests on the demo data.
- **Browser check (headless Edge).** A live production build was run against the API with the imported catalogue. All 18
  journeys passed with no console errors:
  - Home with live categories, products and figures.
  - Category page.
  - Search with a typo, and sorting.
  - The Handmade, ODOP, GI Tag and SHG pages.
  - Two collections.
  - A seller page.
  - A product page with a variant choice and add to cart.
  - Quick view loading the options of a multi-variant product.
  - The cart kept after a reload.
  - A guest wishlist, then sign-in moving the cart and wishlist to the account.
  - The account and profile pages.
  - The demo checkout from the server cart.
  - The server-rendered page and the sitemap.
- **Not verified:** `nginx -t` on `sakhicart-live.conf`, Safari, Firefox and real phones.
