# Architecture

## Decisions

| Decision | Choice | Reason |
|---|---|---|
| Language | JavaScript (ES2022+) | Mandated. No TypeScript. |
| UI | React 19 + Vite | Mandated. |
| Styling | Tailwind CSS 3.4 | Mandated. v3 chosen for a stable, config-file-based token system. |
| Routing | React Router 7, data router (`createBrowserRouter`) | Route-level code splitting through `lazy`, navigation state for progress UI. |
| Icons | Lucide React | Mandated. No emoji icons. |
| Fonts | Poppins and Noto Sans Devanagari via `@fontsource` | Self-hosted: no third-party requests, better performance and privacy. |
| Repository | npm workspaces | Matches the TRD monorepo; Milestone 2 adds apps without restructuring. |
| ORM (Milestone 2) | Sequelize 6 (changed from the earlier Prisma placeholder at the start of Milestone 2) | The Milestone 2 brief specifies Sequelize and nothing had been built on Prisma. Schema is owned by SQL migrations, not by the ORM. One ORM only (TRD §2). See BACKEND_ARCHITECTURE.md. |
| SEO rendering | Plain SPA for Milestone 1 | Static pre-rendering to be evaluated in a spike before Milestone 2 (TRD §5.3). Next.js is excluded. |

## Layout

```
apps/storefront/
  public/                  favicon and app icons (generated from logo-2.jpg)
  scripts/process-logos.mjs
  src/
    app/                   App, routes, layouts
    assets/brand/          optimised logo derivatives
    components/
      ui/                  primitives: Button, forms, Badge, Modal, Drawer, Toast, Skeleton, states
      layout/              Header, Footer, MegaMenu, MobileNav, BottomNav, SearchBar, PageHeader, PageMeta
      product/             ProductCard, PriceBlock, ProvenanceBadges
      content/             CategoryCard (more in later phases)
      home/                homepage sections, including HeroSection, the CMS banner carousel (HeroCarousel) and DistrictSection
      districts/           DistrictBrowser and DistrictTile (district search and grid, Phase 4)
    constants/             navigation data
    lib/                   cn, format (INR), provenance rules
    pages/                 route components (lazy-loaded)
    styles/                tokens.js, index.css
    tests/                 setup
```

Planned for later phases: `data/` (demo data and mock API), `features/` (cart, wishlist, search, catalog logic),
`hooks/`.

## Layers

1. Primitives (`ui/`) carry no business knowledge and are styled only through tokens.
2. Composites (`product/`, `layout/`, `content/`) accept domain objects as props.
3. Pages fetch data, set metadata and compose composites.

Data will come through TanStack Query calling a mock API module. In Milestone 2 only that module changes
to real `/api/v1` calls.

## Design tokens

`src/styles/tokens.js` is the single source of colour. `tailwind.config.js` imports it, and the style guide
reads it for swatches.

Breakpoints (mobile-first): xs 480, sm 640, md 768, lg 1024, xl 1280, 2xl 1536. The desktop header and
navigation row appear at `lg`; below that the menu drawer and the bottom navigation bar (`BottomNav`: Home,
Categories sheet, Wishlist, Account, Cart) are used. A fixed bottom bar registers with `useBottomBar(name)`, which
sets `<html data-bottom-bar>`; `styles/index.css` turns that into `--bottom-nav-h`, which pads the page and lifts the
toasts. `.rail-mobile` turns a grid into a horizontal swipe row below `md`.

Device variants (plugins in `tailwind.config.js`, so they never interfere with the width breakpoints):
`coarse:` applies on touch screens (`pointer: coarse`) and is how controls reach the 44px tap target without
changing the mouse-driven desktop design; `short:` applies to landscape phones (landscape, at most 540px tall).
The page uses `viewport-fit=cover`: `.container-page` gutters never go below the safe-area insets, and
`pb-safe-{n}` pads the bottom by at least the spacing `n` and never less than the home-indicator inset. Tokens
`min-h-tap` / `min-w-tap` are the 44px target. The responsive architecture is described in
`docs/IMPLEMENTATION_NOTES.md` ("Responsive and mobile-first optimisation").

Typography scale: display, h1 to h4 (fluid with `clamp`), body-lg, body, small, caption, eyebrow.

Spacing: Tailwind's 4px unit plus fluid `section`, `section-sm` and `gutter` tokens. Container max width 80rem.

Radius: 4, 6, 8 and 12px. Shadows: card, lift, overlay (brown-tinted).

## Rules enforced in code

- Verified-only badges: `lib/provenance.js` shows ODOP, GI, SHG and handmade only when verified. Covered by tests.
- Money is integer paise and formatted at the edge (`lib/format.js`).
- Dialogs use the native `<dialog>` element for focus trapping and Escape handling.
- All interactive targets are at least 44px on default and large sizes.
- `prefers-reduced-motion` disables animation.

## Data layer (Phase 2)

```
src/data/demo/    reference.js (categories, regions, crafts), sellers.js, products.js (compact rows),
                  build.js (expands rows into full products), content.js (collections, announcements,
                  testimonials, journal, process), index.js
src/data/api/     client.js (latency, failure switches, ApiError, cloning), catalog.js, forms.js
src/features/     catalog/ (text, search, query: pure functions), cart/ (logic + store),
                  wishlist/ (store), shop/ (shared add-to-cart and Quick View behaviour)
src/hooks/        queries.js (TanStack Query hooks and keys), useDebouncedValue.js
```

Rules:
- UI never imports demo data directly (the navigation constants are the one exception, because the menu must
  render instantly). Everything goes through `data/api`, so Milestone 2 only replaces that folder.
- Every API call returns a clone, so callers cannot mutate demo data.
- Every data-driven section uses `QueryBoundary` and handles loading, error (with retry), empty and success.
- Money is integer paise. Cart lines snapshot price for display only; the server will re-validate in Milestone 2.
- Identity pages (`/odop`, `/gi-tag`, `/shg-products`, `/handmade`) filter on VERIFIED provenance only.

Demo switches (URL query): `?demoSlow=1` adds about 2 s latency, `?demoError=1` makes every call fail.

## State

| State | Where | Persistence |
|---|---|---|
| Server-like data | TanStack Query cache | In memory, 5 min stale time |
| Cart, wishlist | Zustand stores | localStorage via `safeStorage` (never throws) |
| UI (drawers, menus) | Component state | None |

## Generated artwork

`components/art/CraftArt.jsx` renders SVG patterns (block print, ikat, Madhubani, kantha, bandhani, blue pottery,
Dokra, cane, terracotta, botanical, Chanderi, paper) in six palettes built only from brand colours. Image
order everywhere is: real image, then generated art, then neutral placeholder. These are stylised textile
swatches and deliberately do not imitate product photography.

## Catalogue and product pages (Phase 3)

```
src/pages/catalog/        ShopPage, CategoryPage (also subcategory), CollectionPage (+ index), IdentityPage
                          (Handmade / ODOP / GI / SHG), SellerPage, PlacePages (region, craft), SearchPage,
                          ProductPage, ImageCreditsPage
src/components/catalog/   CatalogListing (the shared engine), FilterPanel, ActiveFilters, ResultsToolbar,
                          NoResults, ChipLinks, HeaderSkeleton
src/components/product/pdp/  ProductGallery, DeliveryCheck, ProductSections, RelatedProducts
src/features/catalog/     query.js (filter, sort, paginate, disjunctive facets), params.js (URL <-> state),
                          useCatalogParams.js, search.js, text.js, chips.js
src/features/recent/      recentStore.js (recently viewed)
src/data/demo/            products.js (rows), images.js (photo registry), imageCredits.json, reviews.js
src/assets/products/      48 photos as <key>.webp (about 1000 px) and <key>-sm.webp (about 480 px)
```

Rules:
- **One listing engine.** Every product list page renders `CatalogListing` with a `scope` (fixed filters such as a category,
  seller or identity) and a list of facet groups to hide. Pages only add their header.
- **URL is the state.** Filters, sort, page and query live in the address bar: shareable, bookmarkable, Back works.
  Price is rupees in the URL and paise in the API.
- **Scope vs filters.** `scope` is applied before facets are computed; user filters after. Facets use disjunctive counting:
  each group is counted over products matching every other active filter, and selected options always stay listed.
- **Variants are required.** A cart line is identified by `lineId` (product id plus chosen options), so two sizes are two
  lines. Cards for products with variants open Quick View so a choice is made first.
- **Verified-only identity pages.** `/odop`, `/gi-tag`, `/shg-products` and `/handmade` scope on verified provenance.
- **Photos.** Product images come from `images.js`, which fails loudly if a file or credit is missing. Image order everywhere:
  real photo, then generated pattern art, then neutral placeholder.

## Cart, wishlist, checkout and orders (Phase 4)

- **Money** is integer paise everywhere. `features/cart/pricing.js` is the single pure calculator (`computeTotals`) used by the
  cart page, checkout and the mock server, so the numbers cannot disagree.
- **Cart store** (`features/cart/cartStore.js`, Zustand persist v3): lines keyed by `lineId` (product id plus sorted variant
  selection) and the applied coupon code. It stores stable ids only, never image URLs (Vite content-hashes filenames); images
  and live prices are resolved from the catalogue through `useProductMap`.
- **Demo config** (`data/demo/coupons.js`): coupons, shipping rule, payment methods. Delivered through `getCheckoutConfig`
  (`data/api/checkoutConfig.js`), a separate module so Zod stays out of the main bundle.
- **Checkout** (`features/checkout/schema.js`, Zod; React Hook Form in the page). The schema has no card, UPI or bank fields.
- **Mock server** (`data/api/checkout.js`, stands in for `POST /api/v1/checkout/orders`): re-validates input, ignores browser
  prices, reloads price and stock, is idempotent on a client key. Errors are `VALIDATION_ERROR` 422 (`details.fields`) and
  `CART_CHANGED` 409 (`details.issues`). Orders have `isDemo: true`, `status: 'DEMO_ORDER'`, `paymentStatus: 'NOT_COLLECTED'`.
- **Order store** (`features/orders/orderStore.js`): last 5 demo orders in `localStorage`, with Clear demo data.
- **Rules**: never show "paid" or "successful"; demo notices on cart, checkout and confirmation; no real payment data collected.

## Supporting pages (Phase 5)

- **Pages** live in `src/pages/info/`. `components/info/InfoPage.jsx` is the shared frame (title, breadcrumbs, query-driven body with
  loading, error and not-found states); `NextSteps` ends each page with onward links so none is a dead end.
- **Content** (about, mission, FAQ, policies, journal, contact details) is demo data in `src/data/demo`, served by
  `src/data/api/content.js` and read through hooks in `hooks/queries.js`, like the catalogue. In Milestone 2 it comes from a CMS and admin settings.
- **Policies**: one layout (`PolicyPage`) renders any policy from data: Draft notice, contents list, sections, "Still to be decided".
- **Forms**: `features/enquiries/` holds option lists, Zod schemas (the browser and the mock API both validate) and `useDemoForm`
  (validate, submit, map server field errors, expose the result). `components/forms/FormParts.jsx` has the shared consent field,
  error banner and demo confirmation. Mock endpoints are in `data/api/forms.js` and return `stored: false`.
- **Sellers**: `components/sellers/SakhiCard.jsx` (card, cover, avatar) is used by the home section and Meet Our Sakhis. The API adds
  `coverImage` (the seller's most popular product photo) and `categories` to each seller.
- **Routing**: no placeholder routes remain. `/sellers` redirects to `/meet-our-sakhis`. `app/links.test.js` fails the build if any
  link in the navigation or source points at a missing route.

## Metadata, errors, build and deployment (Phase 6)

- **Page metadata.** `components/layout/PageMeta.jsx` renders title, description, canonical, robots, Open Graph and Twitter tags for the page, from `lib/seo.js`
  (site URL and the indexing switch come from `VITE_SITE_URL` and `VITE_ALLOW_INDEXING`). Every page renders exactly one. `index.html` carries default copies for crawlers that
  do not run JavaScript, marked `data-static-meta` and removed in `main.jsx` before React renders; `vite.config.js` fills their URL and robots values at build time.
- **Sitemap and robots.** `src/data/sitemap.js` lists every public path from the page data. `scripts/generate-seo.mjs` (run by `npm run build`) writes `dist/sitemap.xml` and `dist/robots.txt`.
  A test checks every sitemap path resolves to a real route.
- **Errors.** The router has two error elements: `RouteError` (inside the layout, with a stale-script message after redeployments) and `RootError` (if the layout itself fails).
- **Build.** Vendor chunks for React, the router and TanStack Query; every page is its own lazy chunk. Hashed file names allow one-year caching.
- **Deployment.** Static files only. Releases are timestamped folders under `/var/www/sakhicart/releases`; `current` is a symlink switched atomically; rollback switches it back.
  Nginx serves with an SPA fallback, immutable caching for `/assets`, no-cache HTML, gzip and a Content-Security-Policy that matches the app (same-origin only). `deploy/` and `docs/DEPLOYMENT.md`.
- **Dev-only page.** `/style-guide` exists only in dev or with `VITE_ENABLE_STYLE_GUIDE=true`.

## Languages (client feedback, Phase 1)

The storefront is in Hindi (default) and English. `src/i18n/` holds the language store (Zustand, saved in
`localStorage` as `sakhi-cart-lang`), the message catalogues (`messages/<area>.js`, each `{ en, hi }`), the
translator (fallback Hindi -> English -> key, `{values}`, plurals, rich-text tags) and `useT()`. Rules:

- Components never contain display text; they call `t("area.key")`. New text needs an English and a Hindi entry,
  or `i18n.test.jsx` fails.
- Schemas return message keys (or `keyed(key, values)`); form components translate them.
- Text from the API or CMS is shown as it comes (`t.maybe`, `t.or`, `t.taxonomy` for seeded names by slug).
- Formatting goes through `lib/format.js`, which uses the active language's `Intl` locale.
- `<html lang>` follows the language; Devanagari text uses Noto Sans Devanagari via `:lang(hi)`.

The seller portal and the admin panel are English only, except the seller GI verification page (Phase 5), the
seller sign-up and profile-completion screens (Phase 6), and the seller sign-in page and the onboarding guide
(Phase 7.2), which are in Hindi and English. Details and limits: IMPLEMENTATION_NOTES.md, "Hindi and English".

## GI tag verification (client feedback, Phase 5)

GI verification extends the existing provenance claims instead of adding a parallel system. `product_provenance`
carries the GI fields (migration 0023); `provenance_evidence` holds the private documents; `product_status_history`
holds the history. The API logic is in `apps/api/src/modules/catalogue/claims.service.js` (every state change, with
audit and notifications) and `giVerification.service.js` (read-only queue, case and seller overview). The badge rule
is one SQL expression (`BADGE_CLAIM`) and its JavaScript twin (`badgeActive`): approved, not past `valid_until`
(India date), and for GI a GI name and an origin; the storefront re-checks the GI values (`isCompleteGi`). Storefront: `features/catalogue/
GiVerification.jsx` with `giHelpers.js` (seller page), `components/product/pdp/ProductSections.jsx` (GI section).
Admin: `apps/admin/src/modules/gi/`. Workflow and data model: IMPLEMENTATION_NOTES.md, "Client feedback Phase 5".

## Seller registration (client feedback, Phase 6)

Sign-up needs four things: seller name, mobile number, state and district (ids from the Phase 4 masters). The API
check is `apps/api/src/modules/onboarding/location.js` (district must belong to the state; stored with
`district_source = 'SELLER'`), used by `auth.service.js` (`registerSeller`) and the application PATCH. The list of
states and districts comes from `/seller-onboarding/options` (`locations`). The completeness checklist
(`onboarding/rules.js`) and the approval gate are unchanged. Seller accounts are matched and verified by mobile number
only; the sign-up e-mail is stored as `sellers.contact_email`, never as `users.email`. Model files are generated by
`apps/api/scripts/generate-models.js`, which refuses a database that has not applied every migration (0022 → 0023 →
0024 included) and has a `--check` mode; `tests/models.test.js` compares the checked-in models with its output. Storefront: `pages/seller/SellerSignUpPage.jsx`,
`features/seller/LocationFields.jsx`, `joinHelpers.js`, `ProfileForm.jsx`, `CompletionCard.jsx`, messages in
`i18n/messages/sellerJoin.js`. Migration 0024. Details: IMPLEMENTATION_NOTES.md, "Client feedback Phase 6".
