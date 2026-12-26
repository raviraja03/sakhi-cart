# Implementation notes

## Logo handling

- `logo-1.jpg` (1536x1024, wide) and `logo-2.jpg` (1254x1254, square) are JPEG on a white background.
- A tight horizontal crop was tried and rejected: the sari and product illustration overlap the top of the
  lettering, and the cart wheels overlap the badge row, so any crop cuts through artwork.
- Result: the uncut wide logo is used on desktop (header at 88px tall, footer at 112px tall on a white panel);
  the square logo is used on mobile and tablet and for favicon and app icons.
- The `Logo` component sets only the height, keeps the intrinsic aspect ratio, and never stretches the image.
- Only two edits are applied to the wide logo, both in `scripts/process-logos.mjs`: empty white margin is
  trimmed (about 6%, no artwork is cut), and a white-point correction turns the near-white background
  (253 to 254) into pure white so it does not show as a faint box on white surfaces. Artwork colours shift by
  under 1%. The square logo is only resized.
- Regenerate derivatives with `npm run logos -w apps/storefront`. The script reads the originals from the repo
  root or from `apps/storefront/public/`.
- A transparent PNG or SVG from the designer would remove the need for the white-point correction and allow a
  larger, cleaner header lock-up.

## Contrast

| Pairing | Ratio | Rule |
|---|---|---|
| Pink on white | 5.8:1 | OK for text and white-on-pink buttons |
| Leaf on white | 6.6:1 | OK |
| Brown on ivory | about 11:1 | OK |
| Marigold on white | 2.6:1 | Fails as text. Use as a fill with brown text (4.8:1) or the darker `marigold-text` token |
| Gold on white | 2.0:1 | Decorative fill only, brown text on top (6.8:1) |

The accent button therefore uses brown text on marigold.

## Accessibility decisions

- Skip-to-content link, visible 3px pink focus ring, landmarks (`header`, `nav`, `main`, `footer`).
- Form fields wire label, hint and error through `aria-describedby` and `aria-invalid`.
- Errors announce through `role="alert"`; success and info toasts use `role="status"`.
- Mega-menu is a disclosure button with `aria-expanded`; Escape and outside click close it.

## Tooling notes

- Production build takes about one minute on the development machine (Vite 8 with Rolldown). This is a machine
  speed matter, not a code issue.
- ESLint covers `.js`, `.jsx` and `.mjs`. Shared non-component helpers live outside component files to keep
  fast refresh working.

## Known limitations at the end of Phase 1

- Header, cart and wishlist counts are props defaulting to 0. They are wired in Phase 1.6.
- Search submits to `/search?q=`, which is a placeholder page until Phase 1.4.
- Product and category images are placeholders.
- Canonical URLs, structured data, sitemap and robots rules arrive in Phase 1.9.
- The account icon links to a placeholder page; accounts are Milestone 2.

## Phase 2 notes

### Decisions
- Categories follow the project owner's list (Clothing & Apparel, Jewellery & Accessories, Home Decor,
  Kitchen & Dining, Handicrafts, Beauty & Personal Care, Bags & Accessories, Gifts & Lifestyle). Food and
  stationery products live under Gifts & Lifestyle.
- No photography exists, so imagery is generated craft art (see ARCHITECTURE.md). Seller photos are monogram
  avatars labelled "Sample group". This avoids presenting stock or generated people as real makers.
- All sellers, stories, testimonials and process steps are fictional or illustrative and labelled as such.
- Impact figures are computed from the demo dataset and labelled "Illustrative figures from this demo catalogue.
  Not real platform data."
- `gi` and `odop` flags on demo products are sample values with `evidenceRef: 'DEMO-ONLY'` (enforced by a
  test). They exercise the verified-badge rule and do not assert anything about real products.
- Newsletter and other form endpoints are mocks that send and store nothing. The UI says so.
- The cart icon opens a mini-cart drawer. The full cart page is a later phase.

### Bugs found by visual and browser review (not by unit tests)
- `ArchFrame` hard-coded `relative`, which beat `absolute` in Tailwind's stylesheet order and broke the hero.
  Positioning is now left to the caller.
- Icon and avatar circles that overlap an image edge must sit outside the `overflow-hidden` box.
- CSS-grid auto columns did not size the product rail; it is now a flex row with fixed-percentage items.
- Gold text over busy patterns is unreadable; labels use a solid chip.
- Router warned about a missing `HydrateFallback`; a branded `PageLoading` is now provided.

### Testing notes
- Vitest runs files in a single shared worker with a 60 s timeout. jsdom start-up takes about 70 s on the
  development machine and parallel workers time out.
- The homepage test renders the real routes and layout, collects every `a[href]`, and asserts each matches a
  non-catch-all route.
- Browser checks drive headless Edge over the DevTools protocol (viewport emulation, overflow measurement,
  keyboard events). `window-size` alone is unreliable because Edge enforces a minimum window width.
- Smooth scrolling must be disabled in headless captures or `scrollIntoView` does not move.

### Known limitations at the end of Phase 2
- Many linked pages are still "coming soon" placeholders (Phase 3 onward).
- Quick View hides on hover-capable screens until hover or focus; it is always visible on touch.
- The rail uses native scrolling; there are no dots or autoplay.
- Count-up and reveal animations are skipped for reduced-motion users and for content already in view.

## Phase 3 notes

### Photography
- Source: Wikimedia Commons, searched through its API, restricted to CC BY, CC BY-SA, CC0 and public-domain files. 34 of the 48
  are CC BY-SA 4.0, which requires attribution and share-alike. Credits are on `/image-credits`, under every gallery image, and in
  `src/data/demo/imageCredits.json`.
- Process: candidates were downloaded as thumbnails, assembled into labelled contact sheets and reviewed by eye. Titles and
  licences were checked from the API.
- Rejected on review: all "Chanderi" candidates (they were photos of identifiable weavers at looms), a baobab bag (African, not
  Indian), planters photographed in the UK, a railway-station mural, branded retail products, and book scans returned by bag
  searches. Photos of identifiable people were not used.
- Product names were aligned to what each photo shows. For example the "Chanderi" sarees became Maheshwari sarees because the
  photos are titled Maheshwari, the "brass necklace" became terracotta jewellery, the diya and lamp are brass (not Dokra), and the
  masala dabba is marked not handmade.
- The photos are ILLUSTRATIVE of each craft and the product pages and the credits page say so.
- Wikimedia rate-limits clients. The sourcing scripts back off and retry; they live outside the repo (scratch area) because
  they are one-off tooling.

### Decisions
- Subcategories with no photographed product were removed rather than left empty (a test enforces every subcategory has products).
- Handmade is a real field: the masala dabba is `hand: false`, and the product page says "Not handmade" plainly.
- Delivery PIN check derives a window from the PIN and labels itself a demo. A PIN starting with 9 shows the not-deliverable state.
- Buy now adds to the cart and opens a modal stating payments are not enabled and nothing was charged. No fake order.
- The site has `noindex, nofollow` while it is a demo.

### Bugs found by tests and browser review
- A test leaked `?demoError=1` into the shared URL and made the mock API fail in every later test file; `setup.js` now resets
  the URL after each test and polyfills `scrollIntoView` for jsdom.
- `Checkbox` generated its own id for the label, so a caller-supplied `id` broke the label association. Fixed.
- The seller banner (a positioned element) painted over the seller name that overlapped it; only the avatar overlaps now.
- Blurb and craft description repeated each other; they are separate sections now.
- Some products had no dimensions and one subcategory was empty; caught by the integrity tests and fixed.

### Known limitations at the end of Phase 3
- `/sellers`, `/meet-our-sakhis`, `/cart`, `/wishlist`, `/checkout` and content pages are still placeholders (later phases).
- Filter groups for craft, material and seller start collapsed on desktop to keep the sidebar short.
- No accessibility audit tool run yet; Safari and Firefox untested.

## Phase 4 notes

- **No payment, by design.** The payment step is a method preference only. Orders are `NOT_COLLECTED`; confirmation copy is
  tested to never contain "payment successful" style claims.
- **Pricing authority.** The browser never sends trusted prices: the mock server re-prices from the catalogue, as the real API
  must in Milestone 2. A product that changed between cart and checkout returns `CART_CHANGED` and the page explains it.
- **Coupon threshold** for free shipping uses the pre-coupon subtotal. A saved coupon is ignored until config loads, to avoid a
  false "invalid code" flash.
- **Bundle**: importing the checkout API from `hooks/queries.js` pulled Zod into the main bundle (155 to 181 kB gzipped).
  `getCheckoutConfig` was split into its own file, restoring 156 kB.
- **Accessibility**: a radio's long description is `aria-describedby`, not part of its accessible name; coupon results are
  announced in a live region; clear actions use a confirmation dialog.
- **Tests**: all tests share one worker, so Testing Library's async wait is 10 s (`tests/setup.js`); the `?demoError=1` URL is
  reset after every test. Helpers live in `tests/shopHelpers.js`.
- **Limits**: coupons, shipping and taxes are sample behaviour; orders are stored only in the browser; no confirmation email or
  SMS exists; Safari, Firefox and axe audits are still to do.

## Phase 5 notes

- **Scope decision.** The brief lists 17 pages but also says "no dead links or unfinished placeholder sections". Footer and header also
  linked to Become a Seller, Track Order, Account, Journal, Seller Agreement and Grievance Redressal, so these were built (small, honest
  versions) rather than left as "coming soon" or silently removed. Phase numbering was updated: Phase 5 is now these pages.
- **Draft policies.** Wording was written so that nothing can be read as a commitment: no timelines, charges, return windows or
  percentages (a test enforces it). Where the live rule is undecided the page says so.
- **Forms.** "Nothing was sent" is stated in the form notice, the progress text and the confirmation. The delivery date is validated
  in local time (not UTC) so it is right in India around midnight.
- **Seller imagery.** Cover photos are real, openly licensed craft photographs (credited at /image-credits and noted on the profile as
  illustrative). Profile pictures stay as labelled initials: no stock portraits of people are used to stand in for makers.
- **FAQ deep links.** Uses native details elements. The hash target is rendered open and scrolled into view; other items stay uncontrolled.
- **Tests.** The mock API reads window.location for the demo error switch, so error-path tests set it with history.replaceState,
  not through the memory router. The links test allow-lists the style guide's deliberate 404 example.
- **Preview server.** During browser runs the local preview server occasionally dropped requests (ERR_EMPTY_RESPONSE) when pages were
  loaded in quick succession; re-running passed. It is a local tooling issue, not an app issue.
- **Limits.** Contact details, policies and FAQ are samples; no form delivers anything; Safari, Firefox and axe audits are still to do.

## Phase 6 notes

- **How the duplicate title was found.** A full-page capture showed two `<title>` tags in the head. React 19 adds the page's title but leaves the static one, and `document.title` returns the first.
  Unit tests could not see it because the test document has no static title, so the browser QA now asserts one unique title per route.
- **Why static head tags remain at all.** Crawlers and link-preview bots that do not run JavaScript read only `index.html`. They get site-wide defaults. Real users and Google (which runs JavaScript) get per-page tags.
- **Indexing is opt-in.** The site is a demo with sample data. The default build is `noindex` everywhere and robots blocks everything; the same switch controls the sitemap's robots rules. Private pages stay `noindex` even when indexing is on.
- **Image compression is one-way.** WebP to WebP re-encoding is lossy, so `scripts/optimise-images.mjs` writes a marker and refuses to run twice. The originals were backed up outside the repository; commit to version control before re-running with `--force`.
  On Windows, sharp holds file handles, so the script reads each file into memory before overwriting it.
- **Nginx details that matter.** `add_header` in a location replaces the server-level headers, so the headers file is included in every location. Hashed assets use `try_files $uri =404` so a missing script is a real 404 (never `index.html`).
  The SPA fallback does not try directories. `http2` is set on the `listen` line because Ubuntu 24.04 ships nginx 1.24, which does not know the newer `http2 on` directive.
- **Why the certificate needs a bootstrap config.** The real site refers to certificate files that do not exist before issuance, and nginx refuses to start with that. A minimal HTTP-only config obtains the certificate first.
- **Testing without a server.** `deploy/test-nginx.sh` runs the real config on a private nginx with a self-signed certificate (no root). The browser QA used a small static server that applies the same CSP and caching rules, because Edge cannot trust a self-signed certificate without extra flags.
- **Mouse-based checks.** Smooth scrolling made hover tests measure the wrong position; the QA script turns it off. Hover and focus were verified with real mouse and keyboard events, not by calling `focus()`.
- **Tooling gotchas.** Git Bash rewrites command-line arguments that start with `/` into Windows paths (use `MSYS_NO_PATHCONV=1`); PowerShell expands `$HOME` inside double-quoted `wsl` commands (use single quotes).
- **Limits.** Not deployed to a server; no axe or Lighthouse run; Safari and Firefox untested; link previews are site-wide only.

## Responsive and mobile-first optimisation

Goal: the storefront should feel like a shopping app in a mobile browser, have its own tablet layouts and keep the
desktop design. The seller portal pages share the storefront's UI primitives; they only change where a shared
primitive changes, and then only on touch screens.

### How it was audited (Stage 1)

The real storefront build ran against the real API and a throwaway local database (`E2E_SERVE_ONLY=1 node e2e/run.mjs`),
in Microsoft Edge with phone and tablet emulation. Pages: 27 public pages and 9 signed-in pages (account, profile,
notifications, support, cart with an item, checkout, wishlist). Viewports: 320, 360, 375, 390, 414, 430 (phones);
600, 768, 820, 912, 1024 (tablets); 1280, 1366, 1440, 1920 (desktop); landscape 667x375, 844x390, 932x430,
1024x768, 1180x820. Each page was measured for horizontal overflow, tap-target sizes, inputs under 16px, sticky
coverage, text under 12px, image loading, layout shift (CLS), LCP, console errors and failed requests, and
screenshotted at 360, 390, 768, 1024-landscape, 1366 and 844-landscape.

Two traps for anyone repeating this:
- `vite preview` proxies only `/api`, so product photos under `/media` are not served by the E2E stack (the API
  serves them; Nginx does in production). The audit routed `/media` to the API in the browser.
- The refresh token rotates. Reusing one saved browser session across parallel contexts trips token-reuse detection
  and signs everyone out; sign in once per context and visit signed-in pages in turn.

Main findings: no horizontal overflow anywhere; layout shift far above 0.1 on most listing, content, account, cart
and checkout pages (the footer rendered on a short loading page and was then pushed down); a 22.9-screen homepage
on phones; no bottom navigation; checkout summary below the pay button on phones; product page single-column up to
1024px; 32-40px tap targets; a 14px sort select (iOS zooms on focus); 10-11px badge text; no safe-area handling.

### Stage 2: responsive foundation

- **Device variants.** `coarse:` (touch screens) and `short:` (landscape phones) are Tailwind plugin variants, not
  `screens`, so the width breakpoints and their `max-*` variants keep working.
- **Touch targets.** `min-h-tap` / `min-w-tap` = 44px. Small buttons (`Button size="sm"`), small icon buttons
  (dialog close), the quantity stepper and every form field are 44px on touch screens; mouse sizes are unchanged.
- **No zoom on focus.** Form fields (`controlClasses`) are 16px text on touch screens even where a page asks for a
  compact control (the sort select used 14px).
- **Safe areas.** `viewport-fit=cover`; `.container-page` gutters are `max(gutter, safe-area-inset)`; drawers pad
  for the notch and the home indicator; `pb-safe-{n}` utility for bottom bars.
- **Readable badges.** Small badges use the 12px caption size (was 11px).
- **Layout shift.** `<main>` is at least one screen tall (`100svh`), so the footer stays below the fold while a page
  loads. On short pages (404, empty states) the footer now starts below the first screen; this is intended.

Results (same audit, 700 renders, before -> after): renders with CLS above 0.1: 174 -> 19; above 0.25: 129 -> 9;
inputs under 16px on touch screens: 154 -> 16; elements with text under 12px: 2,324 -> 160; horizontal overflow:
0 -> 0. Desktop screenshots at 1366px are unchanged apart from the footer position on short pages and 1px taller
small badges (the homepage is 32px longer).

Left for later stages (page-specific): remaining layout shift on checkout (form and summary sections move when the
quote arrives), the account page, and a font-swap shift in the homepage hero; footer links and chips at 32-40px; the
product-card "View details" link (74x17); the support attachment picker (14px).

### Client feedback Phase 2: app-like mobile and tablet storefront

Scope: the customer storefront only (`apps/storefront`). No API, database, environment, payment, order, stock,
pricing or coupon logic changed; the seller portal pages share some primitives (`Button`, `Pagination`,
`Breadcrumbs`, `PageHeader`, `Checkbox`) and only get the larger touch-screen tap areas from them (on touch screens a
checkbox label gains 10px above and below; nothing changes with a mouse).

**Breakpoints** (unchanged, mobile-first): `xs` 480, `sm` 640, `md` 768, `lg` 1024, `xl` 1280, `2xl` 1536.
Phones are below `sm`, tablets `sm`-`lg`, desktop from `lg`. Device variants: `coarse:` (touch) and `short:`
(landscape phones, at most 540px tall). The phone/tablet layout (bottom navigation, filter sheet, mobile header) is
used below `lg`; from `lg` the desktop header, nav row and filter sidebar are unchanged. A touch tablet in landscape
(1024px) gets the desktop layout with 44px tap areas.

**Mobile bottom navigation** (`components/layout/BottomNav.jsx`, rules in `bottomNavRoutes.js`): Home, Categories,
Wishlist (with count), Account, Cart (with count), below `lg`. Links go to the existing routes (`/`, `/wishlist`,
`/account`, `/cart`); there is no categories route, so Categories opens a bottom sheet with Shop All, the categories
from `useNavCategories` (live list with the API, built-in list otherwise) and the four identity pages. The current
item has `aria-current="page"`, a pink colour, a heavier icon and a top bar; counts are part of the accessible names
("Cart, 2 items"). Items are 44px+ tall, the bar pads for the home indicator (`safe-area-inset-bottom`) and the
side insets, and labels are in Hindi or English with the rest of the site. It is not shown on the product page (its
purchase bar takes the place), checkout, the seller portal or `/admin`. In landscape phones it is a 48px row with
icon and label side by side.

**Reserved bottom space** (`hooks/useBottomBar.js`, `styles/index.css`): a fixed bottom bar declares itself with
`useBottomBar(name)`, which sets `<html data-bottom-bar>`; the CSS turns that into `--bottom-nav-h` (bottom nav 3.75rem,
landscape 3rem, product purchase bar 4.5rem, plus the safe area; 0 from `lg`). The layout pads the page by it and
toasts sit above it, so nothing is hidden behind a bar. The product page's bar previously covered the end of the
footer; it no longer does.

**Mobile header**: menu, logo, search, language, account, cart (with count; opens the mini cart). Wishlist moved to
the bottom bar below `lg`; account is now shown on all phones (it was hidden below 640px). The logo is 44px below
480px so all six controls fit at 320px. In landscape phones the header is not sticky.

**Homepage** (phones): compact hero (smaller art, tighter spacing; no slider, that is Phase 3); categories, identity
labels, regional treasures, Sakhis, testimonials and journal are horizontal swipe rows with snapping and a peek of
the next card (`.rail-mobile` in `styles/index.css`, skeletons match), from `md` they are the original grids; new
arrivals shows 4 products (all 8 from `md`, "View all" leads to the rest); smaller mission art; section headings
one size smaller below `sm`. Height on a 390px phone: about 24 screens -> about 15.

**Footer** (phones): the five link groups are collapsible (button with `aria-expanded`), so the footer is five
headings instead of about two screens of links; from `sm` it is unchanged.

**Catalogue**: 2 columns on phones, 3 on tablets, sidebar + 3 on desktop (unchanged). Below `lg` the filters open in
a bottom sheet (was a left drawer) titled with the number of active filters, with Clear all and "Show N products";
filter and sort logic, URL parameters and the instant apply are unchanged. The Filters button and sort select share a
full-width row on phones. Filter options, chips, "show all" and pagination are 44px on touch screens.

**Product page**: the gallery changes slide on a horizontal swipe (40px, mostly horizontal; vertical scrolling stays
native through `touch-action: pan-y`), shows a "2 / 4" counter, has 44px arrows on touch screens and a scrolling
thumbnail row. The sticky purchase bar is unchanged in function; its height is reserved and it pads for the home
indicator. Variant, stock and cart calculations are unchanged.

**Cart and checkout**: phones and tablets get the total and a Checkout link at the top of the cart (same total and
link as the summary below; disabled in the same way when an item is unavailable). The cart, checkout, order
confirmation and order details grids no longer let a wide summary widen the page (the cart overflowed by 12px at
360px). No payment, order, pricing, stock or coupon logic changed.

**Other pages**: `PageHeader` (account, auth, cart, checkout, info, policy pages) is tighter on phones; FAQ, policy,
contact and product-detail links and chips are 44px on touch screens.

**Product cards**: wishlist and add-to-cart are 44px on touch screens; quick view is an icon-only 44px button on
phones; quick view is always visible on touch tablets (it only appeared on hover, which touch screens cannot do) and
now also appears on keyboard focus on desktop.

**Layout shift fix (scroll restoration)**: React Router gives every full page load the key "default", so the scroll
position saved on one page was restored on the next full load of any page in the tab (for example after opening a
link on a scrolled product page), which the audit measured as CLS up to 0.9. `MainLayout` now keys those entries by
URL, uses its own storage key and forgets the position of a fresh (non-reload) visit, so a reload keeps its place and
a new visit starts at the top; Back/Forward inside the app is unchanged.

**Files**: new `components/layout/BottomNav.jsx`, `bottomNavRoutes.js`, `BottomNav.test.jsx`, `hooks/useBottomBar.js`.
Changed: `app/layouts/MainLayout.jsx`, `styles/index.css`, `i18n/messages/nav.js` and `shop.js` (new keys in both
languages), layout (`Header`, `Footer`, `AnnouncementBar`, `PageHeader`, `SectionHeading`, `SearchBar`), UI
(`Breadcrumbs`, `Pagination`, `ToastProvider`), product (`ProductCard`, `pdp/ProductGallery`, `pdp/ProductSections`),
catalogue (`CatalogListing`, `FilterPanel`, `ResultsToolbar`, `ActiveFilters`, `ChipLinks`), cart (`CartLine`,
`CouponForm`), the homepage sections, and the pages `ProductPage`, `CartPage`, `CheckoutPage`, `LiveCheckoutPage`,
`OrderConfirmationPage`, `OrderDetailsPage`, `ContactPage`, `FaqPage`, `PolicyPage`.

**How it was tested**: the local `apps/api/.env` points to the VPS database, so no API was started and the E2E suite
(which starts the API) was not run. The storefront was built without a `.env` (demo catalogue, no API calls) and
served with `vite preview`; a Playwright script drove Microsoft Edge with device emulation (touch and mobile viewport
below 1024px) in Hindi and English. This is emulation only: no real phone or tablet, Safari or Firefox was tested.
Measured per page: horizontal overflow, page height, tap targets (44px on touch, 24px with a mouse; inline links in
running text, checkboxes with a label and links stretched over a card are exempt), inputs under 16px, text under 12px,
fixed bottom bars, CLS (unwindowed sum of shifts) and console errors.

**Final verification (20 viewports).** Viewports: 320x640, 360x760, 375x812, 390x844, 414x896, 430x932,
600x960, 768x1024, 820x1180, 912x1368, 1024x1366, 1024x768, 1180x820, 1280x800, 1366x768, 1440x900, 1920x1080,
844x390, 932x430 and 667x375 (landscape phones), each in Hindi and English. Touch emulation and device pixel ratio 2 are
used below 1024px wide and on the 1024x1366 tablet. Pages: home, shop, a category, a subcategory, a collection,
ODOP, GI tag, search, two product pages (one with variants), wishlist, cart, checkout, an order confirmation placed
through the demo checkout, the demo order page, account, sign-in, About, Meet Our Sakhis, FAQ, Contact, corporate
enquiry, refund policy, journal and track order. 40 combinations, 1,000 page renders.

| Check | Result |
|---|---|
| Horizontal overflow; elements outside the viewport; clipped text | 0; 0; 0 |
| Overlapping controls | 0 real overlaps (the 350 hits are the header search button, which sits inside the search box by design) |
| Bottom navigation: shown where expected, items at least 44px, labels not cut off | 0 failures |
| Fixed bars overlapping each other or covering content | 0 |
| Product page purchase bar: present below 1024px, absent from 1024px | 0 failures |
| Filter sheet (182 checks: bottom sheet, height, scroll lock, buttons, URL and count update, Escape, focus return) | 0 failures |
| Product card alignment in rows | 0 misaligned |
| Layout shift (CLS above 0.1) on load and after scrolling | 0 |
| Console errors | 0 |
| Inputs under 16px on touch screens (iOS zoom) | 0 |
| Broken or distorted images | 0 |

Fixed during this verification:
- A long "Visit ... store" button on the product page now wraps.
- The bottom navigation gives "Categories" enough room at 320px.
- Breadcrumbs that wrap get enough row gap for their touch areas.
- The product-page shipping link no longer reaches into the next accordion.
- The collection page waits for its chip row before showing, which removes its layout shift (was 0.17-0.23).
- The 11px "Demo" chip on the cart is now 12px.

**Touch targets.** Each control below the size guideline was put in one of four groups. The earlier figure of
1,060 came from a 5-viewport audit run before the last fixes. The totals below cover all 1,000 renders, so they
count every occurrence on every page and viewport.
1. Interactive controls needing improvement: 481 found and fixed, 0 left. Fixed:
   - checkbox and radio labels in checkout, consent boxes and filters (the label gets a 44px touch height);
   - the wishlist remove button and item links;
   - item links on the cart and the order confirmation;
   - the account and track-order "View" links;
   - the product rating link and "See all FAQs";
   - variant options and the coupon remove button.

   One "Subscribe" button is declared 44px (`min-h-11`) but measures a fraction under; it was left unchanged.
2. Decorative or non-interactive: 1,702 11px count badges on icons. They are `aria-hidden`, and the count is part
   of the control's accessible name. They are not targets and were not enlarged.
3. Small text that is not a standalone control: 1,152 links inside running text (sentences in policies, forms and
   FAQs). WCAG 2.5.8 exempts inline links, and enlarging them would break the text's line spacing.
4. Exceptions under WCAG 2.5.8:
   - 1,581 stretched links, where the whole product or category card is the target;
   - 1,258 checkboxes whose label is the larger equivalent target;
   - 915 full-height links at least 24px wide, such as a one-word breadcrumb.

No text was made larger only to pass the measurement.

**Images.** No image is distorted.
- 46 renders show a product photo smaller than its slot at device pixel ratio 2. The demo photos are 703-937px
  wide; live uploads are 1600px, so live product pages are not affected.
- 20 renders load a larger file than needed for the demo hero photo, which has no small version.

Both come from the bundled demo images, not from the layout.

**Functional regression:** phone 390x844 and desktop 1366x768, demo build, all passing, no console errors.
- Language: Hindi is the default; switching to English works; the choice survives navigation and a reload.
- Bottom navigation: links, active state and the categories sheet.
- Browsing: filter sheet, sort, page 2 and the product page.
- Variants: an option must be chosen before adding to the cart.
- Wishlist: heart, count, wishlist page and remove.
- Cart: quantity, the SAKHI10 coupon (Rs 398, then Rs 697, then Rs 637.20) and remove.
- Checkout: validation flags 8 fields; a demo order is placed.
- Desktop: header row, mega menu, filter sidebar, mini cart, and no bottom bars.

**Tests and build:** 513 unit tests pass (506 existing + 7 new for the bottom navigation). ESLint reports 0
errors and the one existing warning. The production build passes.

Page height on a 390px phone in Hindi, measured in screens:

| Page | Before | After |
|---|---|---|
| Homepage | 23.9 | 15.2 |
| Meet Our Sakhis | 10.1 | 9.4 |
| Product page | 8.1 | 7.3 |
| About | 7.2 | 6.3 |
| Shop | 6.0 | 5.2 |

**Limitations and open items**
- Testing used emulation only, in Microsoft Edge (Chromium). No real phone or tablet, and no Safari or Firefox,
  was tested. Real-device checks (iOS Safari safe areas and address bar, Android Chrome) are still needed.
- The end-to-end suite was not run: it starts the API with `apps/api/.env`, which points to the VPS database.
- API-backed pages were not rendered: the live catalogue, the signed-in account and order details
  (`/account/orders/:id` needs sign-in and the API), notifications, support and live checkout. They share their
  layout components with the demo pages that were tested.
- Homepage content from the demo data or the CMS (how it works, mission, testimonials, announcement messages)
  stays in its source language, as documented for Phase 1.
- Phones keep the "View details" link on product cards (a duplicate of the card link), so nothing is removed.
- On phones, live checkout keeps its order summary (which lists every item) after the form; the place-order button
  shows the total.

### Client feedback Phase 3: homepage banner carousel

Status: implemented and approved on branch `hindi-english-localization`. Migration 0021 is committed but not applied to
any real database. It was applied only to the throwaway local test databases described under "Testing".

**What already existed and was reused.**
- The `banners` table (migration 0008), including `mobile_image_key`, which nothing used until now.
- Admin CRUD, ordering (`sort_order`), scheduling (`starts_at`/`ends_at`), on/off (`is_active`) and the `cms.manage`
  permission.
- The image pipeline: content-type check, sharp re-encoding to WebP, `<key>.webp` fitted inside 1600px and
  `<key>-sm.webp` inside 600px.
- `GET /cms/homepage`, which returns only live banners, sorted.
- The Phase 1 language store.
- Nothing was duplicated and no dependency was added.

**Database (migration `0021_banner_translations.sql`).**
- New nullable columns on `banners`: `title_hi`, `subtitle_hi`, `alt_text_hi`, `cta_label`, `cta_label_hi`.
- The existing `title`, `subtitle` and `alt_text` keep their data and now mean the English text.
- `title` is no longer required on its own; a new check, `banners_has_title`, requires a heading in at least one language.
- Impact on existing rows: none. No data is changed on the way up. Every existing banner has a `title`, so it passes
  the check and shows exactly as before.
- The change is additive: the previous API, admin and storefront keep working on the new schema.
- Rollback (`migrate:down`): first copies a Hindi-only heading into `title`, so no heading is lost; then restores
  `NOT NULL` and drops the five columns. The Hindi and button-label text is lost on rollback, so back up first.
- Tested: the full revert of every migration and re-apply (`tests/migrations.test.js`) and the model drift check pass.
- The generated model (`definitions/content.js`) was regenerated from the migrated local test database and matches
  the generator byte for byte.

**API changes** (additive; existing clients keep working):
- `POST/PATCH /admin/cms/banners`:
  - New optional fields: `titleHi`, `subtitleHi`, `altTextHi` (limits 120/240/200, as for English), `ctaLabel` and
    `ctaLabelHi` (up to 40).
  - `title` became optional; a request needs `title` or `titleHi` (400 otherwise, also on a PATCH that would leave none).
- `POST /admin/banners/:id/image?variant=desktop|mobile`: the default is `desktop`, as before; `mobile` stores the phone
  image in `mobile_image_key`.
- New: `DELETE /admin/banners/:id/image?variant=desktop|mobile` removes that image (files and reference). It is
  audited as `banner.image_remove`, like categories.
- Both image routes keep `cms.manage` (RBAC unchanged), the existing size limit (`IMAGE_UPLOAD_MAX_BYTES`, default 8 MB)
  and the content-based type check (JPG, PNG, WebP; minimum 400px on the shorter side).
- Deleting a banner now also removes its phone image files.
- Banner responses (admin and `GET /cms/homepage`) add `titleHi`, `subtitleHi`, `altTextHi`, `ctaLabel`, `ctaLabelHi`,
  `mobileImageUrl` and `mobileImageSmallUrl`.
- OpenAPI updated.

**Admin** (`apps/admin/src/modules/cms/Banners.jsx`):
- The editor has an "English" and a "हिंदी (Hindi)" group, each with heading, description, button label and alt text.
  The Hindi inputs carry `lang="hi"`. A note explains the fallback rule; the form refuses a banner with no heading.
- Each banner card shows separate desktop and phone image slots: a preview in the shape the storefront uses (8:3 and
  3:2), upload or replace, remove (with a confirmation), and size guidance.
- The browser checks type and size before uploading; the API checks again.
- Badges show which languages are filled in. The state badge now tells "Ended" (past its end date) apart from "Scheduled".

**Storefront.**
- `HomePage` shows every live `HOME_HERO` banner, in the API's order, in `components/home/HeroCarousel.jsx`. With no
  live banner, and in the demo build (no CMS), the existing `HeroSection` stays unchanged. While the CMS loads, a
  placeholder with the carousel's shape holds the space.
- `lib/bannerText.js` picks each field in the visitor's language and falls back to the other language. Text shown
  from the other language carries its own `lang` attribute.
- With no button label in either language, the site's own "Shop now"/"अभी खरीदें" is used.
- The button shows only when the banner has a link.
- Switching language updates the slides at once, without a reload.
- The announcement bar uses the same fallback, so a Hindi-only `ANNOUNCEMENT` banner no longer shows empty.
- Layout:
  - Phones: picture 3:2, with the text and controls below it on a white card.
  - Tablets (768-1023px): 2:1, with the text over the picture on a dark gradient (text colours change when a slide has
    no picture).
  - Desktop: 8:3, at most 1216px wide.
  - Landscape phones: 3:1 (`short:`).
  - The heading is clamped to 3 lines and the description to 2-3, so text can never spill out of the picture.
  - The page keeps one `h1` (screen-reader only); slide headings are `h2`.
- Interaction:
  - Swipe uses the browser's own horizontal scrolling with scroll snapping (`overscroll-x-contain`, no touch handlers),
    so vertical page scrolling keeps working over the carousel.
  - Previous/next buttons and dots. Dot names read "Slide 2 of 3: heading"; the active dot has `aria-current`.
  - Arrow, Home and End keys work while focus is inside the carousel.
  - `aria-roledescription` carousel/slide; slides that are not shown are `inert`.
  - A polite live region announces the slide only after a user action.
  - Tap targets are 44px on touch screens.
- Motion: no autoplay. Under reduced motion, slides change without the sliding animation and the dot transition is off.
- Images:
  - A `<picture>` with a `(max-width: 767px)` source for the phone image when there is one; otherwise the desktop image
    is cropped with `object-cover`.
  - `srcset` lists the 600w and 1600w files.
  - The first image is `loading="eager"` with `fetchpriority="high"`; the others are `loading="lazy"`.
  - A fixed aspect-ratio box per breakpoint prevents layout shift.

**Testing.**
- `apps/api/.env` (VPS) was never used. API tests ran on `127.0.0.1:55432/sakhi_cart_test` (the project's embedded local
  PostgreSQL; the test helper refuses any database not ending in `_test`).
- Browser tests ran on the end-to-end runner's throwaway `sakhi_cart_e2e` on the same local server: `API_ENV_FILE=none`,
  fake payment gateway, recreated on every run.
- Test banners were created through the real admin API:
  - one in both languages with a phone image;
  - one Hindi-only with only a desktop image;
  - one English-only with no image;
  - plus an inactive, a future and an expired banner.
- Browser: Microsoft Edge with device emulation (touch and pixel ratio 2 below 1024px and on portrait tablets). Swipes
  are real touch events through the DevTools protocol. No real device was used.

| Check | Result |
|---|---|
| API tests (whole suite) | 344 passed, including 2 new banner tests (both languages, heading rule, phone image upload/remove, type check, RBAC, audit; old English-only banners unchanged) |
| Admin unit tests | 50 passed (4 new) |
| Storefront unit tests | 524 passed (10 new for the carousel: language and fallback, buttons, dots, keys, swipe, `inert`, image priority and phone source, single and text-only banners; 1 new for the language button name) |
| Lint | 0 errors (storefront keeps its one existing warning) |
| Production builds | storefront and admin pass |
| Live API: which banners are public | the 3 live banners in order; inactive, future and expired excluded |
| Carousel in the browser: 14 viewports (320, 360, 375, 390, 414, 430, 768, 820, 912, 1024, 1280, 1440, 1920 wide, and 844x390 landscape) x Hindi and English = 28 runs | overflow 0; text outside the picture 0; layout shift at most 0.004; largest paint is the first banner image; phones load the phone image, 768px and up the desktop image; swipe left/right moves one slide, never scrolls the page sideways, and vertical swipes still scroll the page; keys move slides and land exactly on a slide (offset at most 0.13px); console errors 0 apart from the existing signed-out `/auth/refresh` 401 |
| Language switch on a loaded page (390px) | Hindi heading changes to English at once, no reload |
| Fallback with no live banner (banners switched off, then back on) | standard hero shown, then the carousel |
| Admin in the browser against the live API | list and states, previews, saving English next to Hindi, no-heading refusal, phone image upload, refusal of a GIF, removal keeping the desktop image; no page errors |
| Existing end-to-end suite (isolated database) | 9 of 9 passed after the language button fix below, including the axe audits of the storefront, seller dashboard and admin panel (before the fix: 7 passed, and the 2 axe audits failed on that button) |

Carousel height on phones is 450-524px (56-70% of the screen), so the categories heading is visible below it. Tablets
use 34-39% of the screen and desktops 47-63%.

**Remaining issues and limitations.**
- Fixed after review: the Phase 1 language button's accessible name ("Language: English") did not contain its visible
  text ("EN"). axe reported `label-content-name-mismatch` (serious) on every storefront and seller page. The name now
  starts with the visible abbreviation: "EN, Language: English" and "हि, भाषा: हिन्दी" (`nav.language.current` gets
  `{short}`; WCAG 2.5.3, Label in Name). The language list and the menu drawer's buttons already used their visible
  text as their name.
- The local test harness: `vite preview` proxies `/api` but not `/media`, so uploaded images do not show in the
  end-to-end preview. The browser tests routed `/media` to the API; production serves `/media` through Nginx.
- A store that has no live banner sees the placeholder replaced by the standard hero once, on the first load.
- The phone and desktop images keep the pipeline's 1600px maximum. That is enough for 1216px on desktop screens at
  pixel ratio 1, but slightly soft on high-density desktop screens.
- Emulation only; real iOS Safari and Android devices are still to be checked.

**Migration commands, for when it is approved** (not run):
1. Never run `npm run db:migrate -w apps/api` on this machine without checking the target first: `apps/api/.env` points
   at the VPS database.
2. On a server, the normal release (`deploy/api/remote-release.sh`, docs/PRODUCTION_DEPLOYMENT.md section 7) takes a
   backup and applies pending migrations under a lock.
3. To run it by hand after a backup, in `/srv/sakhicart/api/current/apps/api`:
   ```
   node database/cli.js migrate:status   # 0021_banner_translations should be the only pending migration
   node database/cli.js migrate          # applies it
   node database/cli.js migrate:status   # all applied
   ```
4. Deploy the API first, then the admin panel and the storefront. The new admin and storefront need the new API
   fields; the old ones work with the new API.
5. Rollback (only if needed, and it loses the Hindi and button-label text): `node database/cli.js migrate:down`
   reverts just this migration. Production refuses it without `--confirm-production`, and the deployment guide prefers
   a code rollback, because the schema change is additive.

### Client feedback Phase 4: explore products by district

Status: implemented on branch `hindi-english-localization`, with the review fixes; committed and pushed. Migration 0022 is written and was
applied only to the throwaway local databases (`sakhi_cart_test`, `sakhi_cart_e2e` on 127.0.0.1:55432). It is not
applied to any real database.

**Audit (before any change).**
- States: `regions` (0002, `region_type` and `sort_order` from 0011). This is the state master; nothing duplicates it.
- Districts: there was no master. `sellers.district` is free text from onboarding (length check only), next to
  `sellers.state` (an enum of names from `utils/india.js`) and `sellers.region_id`.
- Products link to sellers (`products.seller_id`). `products.region_id` is the origin state; products have no district.
- What the storefront shows: `PUBLIC_FROM` / `PUBLIC_WHERE` in `search.service.js` (product ACTIVE or OUT_OF_STOCK,
  seller ACTIVE, category and parent category active).
- Reusable: `searchProducts` (parameterized filters, facets, pagination, no N+1), `CatalogListing` on the
  storefront, the `homepage_sections` table for section order, and the admin seller detail page.
- A migration was necessary: listing districts or filtering by one is impossible without a master, short of
  inventing data.

**Decision: a product's district is its seller's location.** Products have no district of their own, and the
seller's location is the existing relationship. If the client later wants a per-product origin district, that is a
separate change.

**Migration 0022_districts.sql**
- `districts` (id, region_id → regions, slug unique within its state, name, name_hi, aliases, sort_order,
  is_active). It holds the 41 current districts of Rajasthan, following the December 2024 reorganisation; **the client
  should confirm the list and the Hindi spellings**. The Rajasthan region row is inserted only if missing
  (`ON CONFLICT DO NOTHING`), because migrations run before the reference seeder.
- `sellers.district_id` (nullable, `ON DELETE SET NULL`), with the partial index `sellers_district_idx`.
- `sellers.district_source` (`AUTO` or `ADMIN`, null when unlinked): who set `district_id`.
- `sakhi_district_key()` and `sakhi_match_district()`: they match text against the district name, its Hindi name
  and listed spellings within the seller's state. The text is NFC-normalised; case, spaces, punctuation, the nukta,
  chandrabindu (read as anusvara) and the words district, dist., distt., zila, zilla, jila and ज़िला/जिला are
  ignored. An ambiguous match links nothing. The seller's own text is never changed.
- Trigger `sellers_district_link`: fills `district_id` (source `AUTO`) when a seller is created or their district,
  state or region changes. It never touches a link an admin set (source `ADMIN`), including an explicit "not
  linked", and a write that sets `district_id` itself is taken as an admin link.
- Existing rows: the only write fills the new column for sellers whose text matches. The `updated_at` trigger is
  paused for that statement, and no existing value changes.
- Adds the `districts` homepage section row after `regional`, **hidden** (`is_visible = false`), with config
  `{"state": "rajasthan"}`. Existing sections and their order are untouched. An admin turns it on in Content >
  Homepage sections; nothing turns it on automatically.
- Down: removes all of the above (it keeps the Rajasthan region row). The migrations test reverts every migration and
  re-applies it.
- Models were regenerated from the migrated local database: `District` and `Seller.districtId`. The generator now
  names the association `districtRecord`, because `district` is already an attribute of Seller.

**API**
- `GET /districts?state=&q=`: active districts with `productCount` and `sellerCount`, computed with the
  storefront visibility rule, so they match the listing. Counts are computed per listed district (a lateral
  subquery on `s.district_id`), so one district never costs a count of all of them. `q` searches English, Hindi and
  the listed spellings. An unknown state returns 404. Cached for 60 s, and rate-limited like search.
- `GET /districts/:state/:district`: one district. An unknown district, or a district under the wrong state,
  returns 404.
- `district=<uuid>` (repeatable) on `/catalogue/search` and `/products`: filters on `s.district_id`. Ids are
  checked against the master first: an unknown or inactive id returns 404, and a name instead of an id returns 400.
  The filter combines with every other filter and with text search.
- `PUT /admin/sellers/:id/district` (`sellers.review`, audited as `seller.district_link`): links a seller to a
  district of their own state, or unlinks with `null`; either way the source becomes `ADMIN`.
  `GET /admin/sellers/:id` now includes `district: { source, linked, options }`.
- Product rows (`/catalogue/search`, `/products`, `/products/by-ids`, product detail) carry
  `seller.districtRef` (slug, name, nameHi, state) when the seller has an active linked district, else null.
- Deleting a region that has districts returns the existing 409 `IN_USE` with `details.districts`; nothing cascades.
- SEO: `/districts` and district pages get server-rendered metadata. The sitemap lists districts that have products.

**Storefront**
- `DistrictSection` (homepage key `districts`): a block-print panel and a searchable grid of Rajasthan districts.
  Districts with products come first; the grid shows 8 tiles below lg and 12 from lg (done in CSS), with "Show all
  41". A tile shows the name in the visitor's language, the other language under it (each with its `lang`
  attribute), and the product count or "No products yet". The state comes from the section config (Rajasthan only as
  a fallback). The section hides itself if the state has no districts or is not in the catalogue (404); other
  failures show the usual error with a retry.
- The search box's `aria-controls` always points at an element: the list, or the "no match" message (`role=status`)
  that takes its id.
- `/districts` lists every district, grouped by state.
- `/districts/:state/:district` has breadcrumbs, the district name in both languages, an intro, product and seller
  counts, and a "Change district" select. It reuses `CatalogListing` (grid, filters with the bottom-sheet drawer on
  mobile, sorting, pagination) scoped to the district id from the API. A district with no products shows an empty
  state with links onward. An unknown district shows the not-found page.
- Seller location (PDP seller card and "by" line, the ODOP note, quick view): the linked district and its state in
  the visitor's language when the seller is linked, otherwise the seller's own text. The PDP "Origin" row now shows
  the product's origin state, which can differ from where the seller lives. No product schema change.
- Product card, cart, wishlist and checkout are unchanged.
- Demo build: `data/demo/districts.js` mirrors the master's Rajasthan rows, for the offline demo only. The API build
  never includes it.
- i18n: the new `districts` namespace (Hindi and English, same keys); `common.notFound.*.district`.

**Admin.** Sellers > seller > "Storefront district" shows the linked district, what the seller typed and whether the
link was matched automatically or set by an admin. With `sellers.review`, it offers the districts of the seller's
state. (Since Phase 6 a link can also be the seller's own choice from the list, `district_source = 'SELLER'`; from
Phase 7.2 the page says "Chosen by the seller" for it instead of "matched automatically".)

**Testing.** All tests ran on the local embedded PostgreSQL only; `apps/api/.env` was never used.
- API: 371/371 after the review fixes, including 27 district tests (`tests/districts.test.js`): master data, linking, list and detail,
  counts against the visibility rule, search, invalid and unknown ids, pagination, the admin link and its permissions.
- Storefront: 544/544, including 12 tests in `pages/catalog/Districts.test.jsx`, 6 in
  `components/home/DistrictSection.test.jsx` (config state, 404 hides, real errors, aria-controls, seller location)
  and 2 new smoke routes.
- Admin: 52/52, including 2 district tests (also checking the AUTO/ADMIN source line).
- E2E: 14/14, including `05-districts.spec.mjs` (the section ships hidden and an admin turns it on, homepage to district flow, counts checked against the
  database, empty and unknown districts, API validation, axe on the district pages).
- Responsive checks in Edge emulation (not real devices) at 320, 375, 390, 430, 640, 768, 1024, 1280 and 1440 px, in
  Hindi and English, on the homepage section, `/districts`, a district with products and an empty district:
  - no horizontal overflow and no console errors;
  - every tile and control at least 44 px tall on touch screens, and no truncated names;
  - the section does not overlap the hero or sit under the header, and the footer stays clear of the bottom
    navigation;
  - the filter drawer opens and closes on mobile;
  - Hindi names render in Noto Sans Devanagari.

  A first run found names cut short at 320–375 px and a clipped search hint. Both were fixed: the icon is hidden
  below 480 px, names wrap to two lines, and the hint is shorter.

**Review fixes (after the Phase 4 review).** Section hidden on migrate; 404 for the highlighted state
hides the section; NFC and suffix normalisation with `district_source` so admin links are never overwritten; per-
district counts and the search rate limiter on `GET /districts`; districts count as region usage; linked district
for the seller location; valid `aria-controls` with an announced empty state. New non-controversial spelling aliases:
चितौड़गढ़, चित्तोड़गढ़ (Chittorgarh), चुरू (Churu), धोलपुर (Dholpur), झुंझुनू (Jhunjhunu), करोली (Karauli),
कोटपुतली-बहरोड़ (Kotputli-Behror), गंगानगर (Sri Ganganagar). The district list itself is unchanged.

**Open for the client (not decided in code):**
- The district list: 41 districts after the December 2024 reorganisation. Confirm it.
- The nine abolished districts (Anupgarh, Dudu, Gangapur City, Jaipur Rural, Jodhpur Rural, Kekri, Neem Ka Thana,
  Sanchore, Shahpura) are not mapped to their new districts. Sellers who write them stay unlinked until an admin
  links them, or the client says how they map.
- Jalore or Jalor as the English name (both spellings already match).
- The Hindi spelling of Salumbar (currently सलूंबर; the English "Salumber" already matches).

**Applying migration 0022 (only after approval, never from a workstation with `apps/api/.env`):**
1. Take a backup. `node database/cli.js migrate:status` should show `0022_districts` pending, after `0021` if that
   is not applied yet.
2. `node database/cli.js migrate`. Then list the sellers left unlinked
   (`SELECT id, display_name, district, state FROM sellers WHERE district_id IS NULL AND district IS NOT NULL`) and
   link them in the admin panel, or add their spelling to `districts.aliases` in a follow-up migration.
   When the client is ready, turn on "Explore products by district" in Content > Homepage sections.
3. Deploy the API before the storefront and the admin panel. Older frontends work with the new API.
4. Rollback: `node database/cli.js migrate:down` reverts 0022 alone; the change is additive.

**Known limitations**
- Only Rajasthan has districts. Other states need a migration (and the same backfill `UPDATE`) to add theirs.
- There is no admin screen to edit the district master itself; changes go through migrations.
- Sellers whose spelling does not match stay unlinked until an admin links them. Seller onboarding still asks for
  district as free text; a district dropdown belongs to Phase 6 (simplified registration).
- The Hindi wording and the district list need review by the client.

### Client feedback Phase 5: GI tag authenticity verification

Status: implemented, committed and pushed on branch `hindi-english-localization` (`0f0a7da`). Migration 0023 was applied only to the
throwaway local databases (`sakhi_cart_test`, `sakhi_cart_e2e` on 127.0.0.1:55432). It is not applied to any real
database.

**Audit (before any change).** Most of the GI groundwork already existed, so Phase 5 extends it instead of adding a
parallel system:
- `product_provenance` (migrations 0003 and 0011) holds one claim per product and type (ODOP, GI, SHG, HANDMADE), with
  `reference_code`, `claim_text`, `verification_status`, the reviewer, review note and dates.
- `provenance_evidence` holds private evidence files (PDF, JPG, PNG; checked by content, not extension; PDFs with
  scripts or embedded files refused; checksum; soft delete). Files stream only through authorised endpoints, as
  attachments with `Cache-Control: no-store` and `nosniff`.
- The `sakhi_provenance_guard` trigger refuses VERIFIED without a reviewer who is not a member of the seller, and
  without evidence. `product_status_history` (kind `CLAIM`) is the append-only history.
- Permission `products.verify_claims` (SUPER_ADMIN and CATALOGUE_MANAGER only) already guarded claim review.
- Audit (`recordAudit`), notifications (`notify()` → outbox, events and templates in the database) and uploads
  (`inspectUpload`) were reused unchanged.
- Gaps: no GI-specific fields (GI name, proprietor, authorised user, origin, validity), no submit step (adding evidence
  made a claim PENDING), no "under review" or "correction required" states, no withdrawal, no expiry, no GI page for
  sellers or reviewers, and the storefront badge said only "GI Tag".

**Statuses.** The existing values are kept so that other claim types and existing rows are untouched:

| Requirement | Stored as | Meaning |
|---|---|---|
| NOT_SUBMITTED | `UNVERIFIED` | A draft (or no claim row at all). Never public |
| PENDING | `PENDING` | Submitted, waiting for a reviewer. Locked for the seller |
| UNDER_REVIEW | `UNDER_REVIEW` | A reviewer has started. Locked for the seller |
| CORRECTION_REQUIRED | `CORRECTION_REQUIRED` | Remarks given; the seller edits and resubmits |
| APPROVED | `VERIFIED` | Badge shown while `valid_until` is empty or not past (India date) and the GI name and origin are present (see "Legacy GI claims") |
| REJECTED | `REJECTED` | Reason given; the seller can start again |
| WITHDRAWN | `WITHDRAWN` | Withdrawn by the seller, from any submitted or approved state |

The review flow (`submit`, `start-review`, `request-correction`, withdraw, expiry) applies to GI only
(`REVIEW_FLOW_TYPES` in `rules.js`). ODOP, SHG and Handmade keep their previous behaviour.

**Migration 0023_gi_verification.sql** (sequential after 0022, transactional, reversible, additive):
- New nullable columns on `product_provenance`: `gi_name`, `gi_proprietor`, `gi_authorised_user` (2–200 characters),
  `gi_authorised_user_number` (1–80), `origin_place` (2–200), `origin_region_id` (→ `regions`, `ON DELETE SET NULL`),
  `valid_until` (date). A check allows them only on GI rows.
- The status check gains `UNDER_REVIEW`, `CORRECTION_REQUIRED` and `WITHDRAWN`; the "reason required" check now
  covers `REJECTED` and `CORRECTION_REQUIRED`.
- Indexes: `product_provenance_review_queue_idx` (type, status, submitted_at; open statuses only) and
  `product_provenance_origin_region_idx`.
- Four notification events (`gi_verification.submitted`, `.approved`, `.rejected`, `.correction_requested`; audience
  SELLER) inserted with `ON CONFLICT DO NOTHING`. Their English templates come from `notifications/catalog.js`
  through seeder 010, as for every other event.
- Down: removes the unused GI templates and events, drops the indexes, maps `UNDER_REVIEW` → `PENDING`,
  `CORRECTION_REQUIRED` → `REJECTED` (the remarks become the reason) and `WITHDRAWN` → `UNVERIFIED`, restores the
  old checks and drops the columns. Existing rows survive both directions.
- **Data loss on rollback (L4):** the down migration DROPS `gi_name`, `gi_proprietor`, `gi_authorised_user`,
  `gi_authorised_user_number`, `origin_place`, `origin_region_id` and `valid_until`. Every GI detail and validity date
  entered after 0023 was applied is permanently lost, and the withdrawn status and its note are lost too
  (`WITHDRAWN` becomes `UNVERIFIED` with the note cleared). The claim rows, evidence files and history stay. Back up
  `product_provenance` (or the database) before rolling back if any of that data must be kept.
- Models regenerated from the migrated local database (`ProductProvenance` fields and `originRegion`).

**Seller workflow** (storefront seller portal, `/seller/gi-verification`, `seller_products.manage`):
1. Product list with GI status, counts, remarks and one action per product (start, open, correct and resubmit).
2. GI details: GI product name (required), place and/or state of origin (one of them required), registration or
   application number (**optional**), registered proprietor, authorised user and number, validity date, notes.
   Saving creates or updates a draft.
3. Documents: PDF, JPG or PNG up to 5 MB, checked in the browser for a quick message and again on the server by content.
4. Review and submit: a summary and a checklist (GI name, origin, at least one document, validity not past). Submit
   is refused (400, with the missing items) until it is complete.
5. Tracking: the status, the reviewer's remarks or reason, and the seller-visible history. While PENDING or
   UNDER_REVIEW the application is locked (409 `CLAIM_IN_REVIEW`); the seller can withdraw it. Changing a substantive
   field or the documents of an approved, rejected or withdrawn application turns it back into a draft, so the badge
   disappears until a new approval. A GI claim that was ever submitted cannot be deleted (409 `USE_WITHDRAW`).
   Exception (L2, current behaviour): **uploading an extra document to an approved application does not return it to
   review.** It stays approved with its badge, and no reviewer is asked to look at the new file. (Removing a document
   or changing a detail does reset it.)
6. The product edit page links GI to this page; the other claim types keep their cards.

**Admin workflow** (admin panel, GI verification, `products.verify_claims`):
- Queue `/gi-verifications`: tabs To review (PENDING + UNDER_REVIEW, the default), Correction required, Approved,
  Rejected, Withdrawn, All, with counts; search by product, seller, GI name or reference; open items first.
  Never-submitted drafts are not listed.
- Case `/gi-verifications/:id`: all GI fields (including the private proprietor and authorised-user details),
  documents (downloads are audited), checklist, product and seller (links shown only with `products.view` /
  `sellers.view`), full history including internal entries.
- Actions: Start review; Approve (optional validity date, not in the past; optional note); Request correction
  (remarks of at least 5 characters, required); Reject or, on an approved claim, Revoke approval (reason required).
  Approval needs a submitted status (409 `NOT_SUBMITTED`) and a complete checklist (409 `INCOMPLETE`); the database
  trigger still refuses a reviewer who belongs to the seller (403 `CONFLICT_OF_INTEREST` from the API first).
- Start review is optional (L3, current behaviour): a reviewer can approve, reject or request corrections directly
  from PENDING. Start review only marks the claim UNDER_REVIEW so the seller and other reviewers can see it is taken.
- Validity date on other claim types (L1, current behaviour): the shared verify endpoint also accepts `validUntil`
  for ODOP, SHG and Handmade claims (the column is not limited to GI). If a reviewer gives one, that claim's badge
  also stops after the date. The admin panel only offers the date on GI applications.
- The product page's claim card for GI links to the case instead of offering Verify, so there is one review path.
- The admin panel has no translation system (Phase 1 decision), so these pages are in English.

**RBAC.** No new permission and no seeder change: reviewers use `products.verify_claims`, held only by SUPER_ADMIN
and CATALOGUE_MANAGER. Seller endpoints use `seller_products.manage` and the existing ownership checks (another
seller's product or document is 404). The admin routes and menu item use the same permission as the API.

**Audit actions.** `product.claim_save`, `product.claim_evidence_add` / `_remove`, `product.claim_submit` (with
`resubmitted`), `product.claim_withdraw`, `product.claim_start_review`, `product.claim_request_correction`,
`product.claim_verify` (with `validUntil`), `product.claim_reject`, `product.claim_evidence_view`,
`product.claim_document_view`. Every status change also writes `product_status_history`.

**Notifications.** Through the existing outbox: submitted (in-app), approved, rejected and correction requested
(e-mail and in-app) to the seller's people. Templates are English only, like all templates today; in production
they start as PENDING_APPROVAL and must be approved in Notifications before they are sent.

**Storefront badge.** A claim shows a badge only when all of these hold:
1. it is `VERIFIED` (approved by a platform reviewer);
2. `valid_until` is empty, or today or later (India date);
3. for a GI claim, additionally: the GI name is present and not blank, and there is an origin (`origin_place` not
   blank, or `origin_region_id` set). These are the same two fields the approval checklist requires.

The rule exists twice with the same meaning:
- `BADGE_CLAIM` in `search.service.js` (SQL) drives product cards and quick view (`verifiedClaims`), the badges on
  the product page, the `identity=gi` filter and its facet count, `/catalogue/search`, `/products/by-ids`, and the
  `badgeActive` flag on the seller's and the reviewers' GI lists.
- `badgeActive()` in `shared.js` (JS) drives the product page's `verifiedProvenance` (the GI section) and the
  `badgeActive` flag on claims.

The storefront checks the values again: the GI section needs a GI name and an origin (`isCompleteGi` in
`lib/provenance.js`), never just the presence of a `gi` object. The live product mapping drops GI from a product's
badges when its GI entry is incomplete. Sellers cannot set the status; any substantive seller change to an approved
claim resets it to a draft. The label is "Verified GI" / "सत्यापित जीआई" on product cards,
quick view and the product page. The product page adds a GI section: what a GI is, the GI name, origin, reference
number, the date Sakhi Cart checked the documents, validity, and a disclaimer that the badge is not a certificate from
the government or the GI Registry. No government logo is used. The public API exposes only the GI name, origin,
reference number and dates; proprietor, authorised user, documents, file names and notes stay private.

**Legacy GI claims (review finding H1).** GI claims approved before migration 0023 are `VERIFIED` but have no GI
name and no origin, because those fields did not exist. In the local development data they come from the demo
seeder (`007_demo_catalogue.js`, reference `DEMO-ONLY`).
- They show **no** GI badge, are not counted or listed by the GI filter, and get **no** GI section on the product page.
- Their records are not deleted, changed or revoked; they stay `VERIFIED` with their history.
- The seller's GI page shows them as "GI details needed" / "जीआई विवरण चाहिए". The admin queue and case page show
  "Approved · GI details incomplete, no badge" (an approval past its date still shows "Approved · expired").
- There is **no automatic correction workflow** for them. A reviewer cannot "request correction" on an approved
  claim: that action works only on a submitted one. There are two supported ways back:
  1. The seller adds the GI name and origin on the GI page. Saving a substantive change turns the approved claim
     into a draft (the "Details changed" history entry). The seller then submits it, and a reviewer approves it
     through the normal queue.
  2. If the business wants a recorded decision first, a reviewer revokes the approval (Reject, reason required). The
     seller then completes the details and resubmits.

  The badge returns only after that new approval.

**i18n.** The seller GI page, its validation and status messages, and the product page GI section are in Hindi
(default) and English (`i18n/messages/gi.js`). The seller portal's other pages remain English (Phase 1 scope), so
the GI menu item is the one translated item there. The Hindi wording should be reviewed by a native speaker.

**Testing.** All tests ran on the local embedded PostgreSQL only (`127.0.0.1:55432`, databases `sakhi_cart_test` and
`sakhi_cart_e2e`, checked before each run); `apps/api/.env` was never used.
- API: 386/386, including 15 tests in `tests/giVerification.test.js` (draft and checklist, required fields, optional
  registration number, upload type and content checks, document access by owner, other seller, anonymous, other admin
  roles and reviewers, every reviewer endpoint refused without `products.verify_claims`, conflict of interest,
  start review, correction and resubmission, approve, reject, withdraw, audit rows, notifications, badge visibility
  for every status and for expiry, no private fields in public output, queue filters and search, and after the review
  fix H1: an eligibility matrix of complete, legacy without GI name, legacy without origin, expired and pending claims
  across the product page, cards, `/products?identity=gi`, `/catalogue/search` and the GI facet, with the legacy
  records left untouched and completable; and ODOP, SHG and Handmade unchanged), the updated GI test
  in `tests/catalogue.test.js`, and the migrations test that reverts every migration (0023 included) and re-applies
  them.
- Storefront: 561/561, including 17 tests in `features/catalogue/GiVerification.test.jsx` (list, draft, client file
  checks, submit and lock, corrections, withdraw, translated errors, Hindi and English, product page GI section and
  badge only when verified, and after H1: `isCompleteGi`, no badge and no GI section for a GI entry without a name or
  origin, the product mapping dropping only GI, and the seller's "GI details needed" status).
- Admin: 63/63, including 10 tests in `tests/gi.test.jsx` (route permissions, queue tabs, counts, search, case view,
  start review, approve with validity, remarks and reason required, checklist gating, revoke, expired approval,
  an approval without GI details shown as incomplete rather than expired, links hidden without permission) and the GI link on the product page.
- E2E: 17/17, including `06-gi-verification.spec.mjs`: a seller submits through the UI with a PDF; no badge and no
  `identity=gi` listing while pending; an ORDER_OPERATIONS admin sees neither the menu item nor the page; a reviewer
  finds, reviews and approves it; audit rows exist; the product page then shows the GI section with the disclaimer;
  the public API has no private fields; axe finds no serious or critical issue on the seller, admin and product pages.
- Responsive checks in Edge emulation (not real devices) at 320, 375, 390, 430, 640, 768, 1024, 1280 and 1440 px: seller
  GI list, an approved application and a new application (Hindi and English), the product page GI section (Hindi and
  English), and the admin queue and case page (English): 90 page checks with no horizontal overflow, no element
  outside the viewport, no clipped labels, no console or HTTP errors, every seller control at least 44 px tall on
  touch screens, Hindi in Noto Sans Devanagari and English in Poppins.
- Found and fixed during verification: the admin checklist read the API's checklist array as an object (every item
  showed as missing and the Approve button was never disabled; the API refused incomplete approvals regardless), and
  the seller list's link names had a stray space before the colon for screen readers.
- Lint: no errors (one pre-existing warning in `PortalShell.jsx`). Storefront and admin production builds succeed.

**Applying migration 0023 (only after approval, never from a workstation with `apps/api/.env`):**
1. Take a backup. `node database/cli.js migrate:status` should list 0021, 0022 (if not yet applied) and
   `0023_gi_verification` as pending, in that order.
2. `node database/cli.js migrate`, then run seeder 010 only if the project's release process runs seeders (it adds
   the four English templates; in production they wait for approval).
3. Deploy the API before the storefront and the admin panel.
4. Existing GI claims keep their status. Claims that were PENDING before have no GI name, so reviewers see them in
   the queue with an incomplete checklist and should request corrections. VERIFIED ones stay VERIFIED but lose
   their GI badge until they are completed and approved again (see "Legacy GI claims"). Before deploying, count them
   so the catalogue team knows how many products lose the badge:
   `SELECT count(*) FROM product_provenance WHERE provenance_type = 'GI' AND verification_status = 'VERIFIED'`.
5. Rollback: `node database/cli.js migrate:down` reverts 0023 alone, with the status mapping above. **Warning: this
   permanently deletes all GI details and validity dates entered since 0023** (see "Data loss on rollback").

**Known limitations**
- The admin GI pages and the notification templates are English only.
- There is no automatic check against the GI Registry; reviewers check documents by hand.
- Validity is a single date. There is no reminder before it expires; the badge simply disappears.
- One GI application per product (the existing one-claim-per-type rule).
- GI claims approved before Phase 5 have no GI name or origin, so they show no GI badge. No automatic correction
  workflow exists: the seller completes the details (or a reviewer revokes first) and the claim is approved again
  (see "Legacy GI claims").
- L1: approving an ODOP, SHG or Handmade claim through the API accepts a validity date (the admin panel does not offer
  one). Left as is.
- L2: uploading an extra document to an approved GI application keeps it approved; nobody reviews the new file
  automatically. Left as is.
- L3: approval, rejection and corrections are possible directly from PENDING, without Start review. Left as is.
- L4: rolling back 0023 permanently loses the GI details and validity dates entered after it was applied (see
  "Data loss on rollback").
- The product page still shows the pre-existing note "In this demo …" under provenance on every build; that text
  predates Phase 5 and was left unchanged.

### Client feedback Phase 6: simplified seller registration

Status: implemented, committed and pushed on branch `hindi-english-localization`
(`74108a633ba23d2c5ed7eb2439f0e8abca43c4f5`, "feat: simplify seller registration and strengthen onboarding"). Migration 0024 was applied only to the
throwaway local databases (`sakhi_cart_test`, `sakhi_cart_e2e` on 127.0.0.1:55432). It is not applied to any real
database. No seeders were run against a real database.

**Audit (before any change).**
- Sign-up (`POST /auth/seller/register`) required full name, e-mail, password, group name and seller type, and verified
  by e-mail (or phone). It created a user (PENDING), a seller (DRAFT, PENDING) and the link in one transaction.
- `sellers.seller_type` was NOT NULL; `display_name` NOT NULL; state and district were free text, `region_id` and
  `district_id` (Phase 4, linked by trigger from the text) nullable.
- The application page (`/seller/application`) already let a DRAFT seller fill in the profile in parts
  (`PATCH /seller/application` sends only what changed) and showed a completion checklist from
  `onboarding/rules.js`. Submission (`APPLICATION_INCOMPLETE`) and approval (`APPROVAL_BLOCKED`, `INVALID_STATE`)
  already depended on that checklist, so making sign-up shorter does not need any change to the gate.
- The Phase 4 masters (`regions`, `districts`) have Hindi district names; only Rajasthan has districts so far.

**Mandatory and optional.** Required: `fullName` (seller name), `phone` (Indian mobile, normalised to +91),
`regionId`, `districtId`. Optional, validated when given (blank means not given): `displayName` (group or
enterprise name; defaults to the seller name), `sellerType`, `email`, `password` (same strength rule as before).
Unknown fields are refused (strict schema).

**Location.** `onboarding/location.js` (`sellerLocation`) checks that the region is active, the district is active
and belongs to that region, and returns `regionId`, `districtId`, the state and district names and
`districtSource = 'SELLER'`, so the Phase 4 trigger never re-matches it from text. Errors are field errors:
"Choose your state from the list.", "Choose your district from the list.", "This district is not in the state you
chose." `GET /seller-onboarding/options` now returns `locations`: states with active districts (id, slug, name,
nameHi). The sign-up and application forms offer only these. **Client decision: Rajasthan only for now**; other
states appear automatically once their districts are added to the master. The application PATCH accepts
`regionId` + `districtId` together (one without the other is refused). Sellers whose state is not in the master
(legacy, typed) keep the typed state and district fields; typing a state there sets `region_id` when the name
matches.

**Verification and security.** Seller sign-up always verifies the mobile number by one-time code (e-mail verification
is no longer offered to sellers). Registration still answers 202 the same way whether or not the number is taken; a
repeat before verification refreshes the pending account and its draft seller. The resend cooldown, attempt limits,
rate limits and session handling are unchanged. A seller without a password signs in with a code to the mobile
number (existing seller sign-in); password sign-in for such an account is refused as before. No RBAC change.
The account is matched and verified by the mobile number only; the e-mail typed at sign-up is the application's
contact e-mail, never the account's sign-in e-mail (see "Review fixes").

**Migration 0024** (`0024_simplified_seller_registration.sql`):
- `sellers.seller_type` drops NOT NULL, with a check `sellers_type_required_after_draft` (type may be empty only
  while DRAFT), so a seller can never leave DRAFT without a type even if code is bypassed.
- `sellers_district_source_check` allows `'SELLER'` as well as `'AUTO'` and `'ADMIN'`.
- Down: maps SELLER to AUTO, sets a missing type to OTHER (with `trg_sellers_updated_at` disabled), restores the
  old check and NOT NULL. The Sequelize model was edited by hand (`sellerType` allows null).

**Profile completion.** The existing application page is used (no new screen). The completion card shows a percentage
and each item done or missing, in Hindi or English; a note tells a DRAFT seller what remains before submission. The
form marks required items with *, saves in parts, and picks state and district from the master. Documents and bank
details work as before. The page heading and section titles are translated.

**Approval safeguards (unchanged).** Submission needs the full checklist (details including type, contact with
e-mail, address with PIN code, categories, description and story of 50+ characters, required documents). Approval
needs UNDER_REVIEW, a complete checklist and approved documents. `sellers_active_requires_approval` and the new
type check back this up in the database. Tests cover a 4-field seller being refused at submit and approve.

**Admin.** Seller detail has a "Registration and profile completion" section: seller name, mobile, state, district
(from the list or typed), a progress bar and the missing items, each marked as needed for approval or optional (bank
details). A missing type shows as "Type not chosen yet". English only, like the rest of the admin panel.

**Tests.** API: `tests/sellerRegistration.test.js` (17) plus updated `auth.flows` and onboarding helpers. Storefront:
`features/seller/sellerJoin.test.jsx` (17). Admin: one new seller test. Responsive: Edge emulation (not real
devices) at 320, 375, 390, 430, 640, 768, 1024, 1280 and 1440 px, Hindi and English, for the sign-up form (empty and
with a state chosen) and the application page of a seller who signed up through the UI with only the four fields:
no overflow, no clipped labels, touch targets of 44px or more on mobile, no console errors.

**Known limitations**
- Only Rajasthan can register until districts for other states are added to the master.
- The status banner, documents panel, bank form and history on the application page, and the approved seller's
  profile page, remain English (seller portal outside Phase 1 scope). The onboarding guide was translated, and its
  steps corrected, in Phase 7.2 (D-02).
- API messages are English; the storefront translates field errors and known codes, other messages show as sent.
- E-mail is still required before submission (approval rules unchanged by request); the contact e-mail satisfies it.
- The admin panel is English only. Hindi wording needs a native speaker's review.
- Sellers who sign up from Phase 6 on sign in with their mobile number (code, or password if they set one), not with an
  e-mail address, and seller e-mail notifications skip them (SMS and in-app still reach them) until an account e-mail
  exists. There is no route yet to add and verify an account e-mail later (none existed before Phase 6 either).
- Follow-up, separate from Phase 6 (pre-existing, not changed): signing up again with the same unverified mobile
  number replaces the pending account's name and password (and its draft's details) before the code is entered; this
  applies to customer sign-up too. To be decided and handled on its own.

**Approved product decision: seller sign-up identity (client approval, 26 December 2026)**
- The mobile number is the verified identity of a newly registered seller.
- An e-mail given at sign-up is saved only as `sellers.contact_email`; `users.email` stays empty for new sellers.
- New sellers sign in with a one-time code to their mobile number, or with their password if they set one.
- Existing verified sellers keep their e-mail sign-in unchanged.
- Legacy unverified accounts are never refreshed, merged, activated or modified because of an e-mail someone submits.
- No account merging and no e-mail verification feature in this phase.

**Review fixes (after the Phase 6 read-only review)**

*Older unverified e-mail accounts (Medium 1).* Before Phase 6 a seller could sign up with e-mail only; if they never
verified it, their account is PENDING with no mobile number. Signing up again with the same e-mail and a mobile number
used to refresh that old account (matched by e-mail) while the code went to the mobile number, so verification could
never find it. Now:
- `registerSeller` matches existing accounts by the mobile number only. An account found only by e-mail is never
  refreshed, changed, merged or activated; the old record is kept as it is.
- The e-mail typed at sign-up is never made the new account's sign-in e-mail (`users.email` stays empty), because no
  code is sent to it and it is therefore unproven: nobody can occupy someone else's address, and a verified seller's
  e-mail keeps signing in only its owner. It is stored as the application contact e-mail (`sellers.contact_email`),
  free text the seller could always type on the application page.
- This is the same for every e-mail (unused, held by a legacy account, or by a verified seller), so the answer, and
  what the applicant later sees, never reveals whether an e-mail is registered. The code step says, in Hindi or English,
  that the e-mail is saved as the contact e-mail and is not used to sign in.
- No e-mail verification or account-merge route was added (none exists in the architecture); adding one is a separate
  decision. Tests: four API tests (`sellerRegistration.test.js`), E2E `07-seller-registration.spec.mjs`.

*Model generation preflight (Medium 2).* `scripts/generate-models.js` now prints the target host and database name
(never credentials) and refuses, before writing anything, unless the connected database has applied every migration
in `database/migrations`; it lists the missing ones. `npm run db:models -- --check` compares without writing.
`tests/models.test.js` now renders every model file with the generator's own code from the fully migrated test
database and compares it with the checked-in files (types, nullability, defaults, relations), checks nullability
column by column, and pins the Phase 4 to 6 fields. `tests/modelGeneration.test.js` builds throwaway local databases
missing 0024, and missing 0022 to 0024, and shows the generator script refuses both and writes nothing.
Rules: apply migrations in order 0022 → 0023 → 0024 (deploying this code needs all three); generate models only from
an isolated local database with every migration applied, never from a shared or production database. Rolling 0024
back turns `district_source = 'SELLER'` into `'AUTO'` and gives drafts without a type the type `OTHER`.

*Seller sign-up E2E (Medium 3).* `e2e/tests/07-seller-registration.spec.mjs`: the form in Hindi (default) and English;
sign-up with only the four fields, Rajasthan and a district, optional fields empty; the code is read from the throwaway
database (the API stores an HMAC of each code; `run.mjs` shares the run's throwaway OTP key with the tests as
`E2E_OTP_SECRET`, and `latestCode` tries the 10^6 codes against it), so there is no test-only route in the API; the
application page; the seller is DRAFT, no type, linked to the chosen Rajasthan district, source SELLER; submit
disabled and no admin approval action. A second test covers the legacy account and a verified seller's e-mail, and
that a registered mobile number gets the same answer as a new one.

*Unlinked typed district (Low).* A seller whose typed district did not match the master (no `district_id`) sees, on
the application page, that it is saved as typed and not linked to the district list, with the state preselected; it
is not changed until they choose a district from the list (then the ids are sent together) or an administrator links
it (Phase 4 admin action). A "contact us" link offers help. New registrations still must choose a district.

*Pre-existing test instability (not changed in Phase 6; fixed in Phase 7.2, Batch B).* `finance/marketplace.test.js`
could fail when PostgreSQL's clock read a few milliseconds ahead of Node's (just-delivered earnings were then recorded
PENDING with hold days 0); `catalogue.test.js` "uses the search and filter indexes" depended on the planner's index
choice. Neither touches Phase 6 code; no finance or catalogue logic was changed. See "Client feedback Phase 7".

### Client feedback Phase 7: integration audit and fixes

Status: 7.1 (read-only audit) complete. 7.2 implementation complete on branch `hindi-english-localization`: Batch A
complete, Batch B complete, Batch C (documentation) complete; A and B regression-tested. Release activities (merge,
migrations on real databases, deployment) pending. No migration, no seeder and no
real database were involved; every test ran on the isolated local databases (`sakhi_cart_test`, `sakhi_cart_e2e` on
127.0.0.1:55432).

**7.1 audit.** Test suites, an emulated responsive and language scan at 320 to 1440 px in Hindi and English, and a code
review across the storefront, seller onboarding, GI, admin, API contracts and migrations 0021 to 0024. No P0 or P1
defect; nine findings:

| ID | Severity | Finding | Fixed in |
|---|---|---|---|
| D-01 | P2 | Product page wider than a phone (an unbroken photo-credit URL) | 7.2 A |
| D-02 | P2 | Become a Seller onboarding guide English only, and still said "mobile number or e-mail" | 7.2 A |
| D-03 | P2 (tests) | Finance settlement test depended on the PostgreSQL and Node clocks agreeing | 7.2 B |
| D-04 | P3 | Admin seller page called seller-chosen districts "matched automatically" | 7.2 A |
| D-05 | P3 | Product page seller-type badge English in Hindi mode | 7.2 A |
| D-06 | P3 | Seller sign-in page English only | 7.2 A |
| D-07 | P3 | Sign-in method tabs and empty-result category chips 36px on touch screens | 7.2 A |
| D-08 | P3 | Outdated documentation (checkout described as a demo, Phase 6 "not committed") | 7.2 C |
| D-09 | P3 (tests) | Catalogue planner test required one exact index | 7.2 B |

**7.2 Batch A (storefront and admin).**
- D-01: the photo-credit paragraph in `components/product/pdp/ProductGallery.jsx` uses `overflow-wrap:anywhere`, so a long
  URL breaks inside the line and cannot widen the page. The credit and its link are unchanged; the demo data is untouched.
- D-02: `features/seller/OnboardingGuide.jsx` reads its five steps from `sellerJoin.guide.steps` (Hindi and English); the
  hard-coded English list in `labels.js` is gone. Step 1 lists the required fields (seller name, mobile number, state,
  district), the 6-digit mobile code, the optional ones (group name, type, e-mail, password) and says the e-mail is a
  contact e-mail, not a sign-in name. The order is unchanged, so the application page still highlights the right step.
- D-05: the badge in `components/product/pdp/ProductSections.jsx` uses `t.taxonomy('groupType', …)` like the seller page;
  an unknown type keeps its label.
- D-06: `pages/seller/SellerSignInPage.jsx` takes all its text from `sellerJoin.signIn`. Sign-in errors are translated by
  field and by every code the sign-in endpoints return (`signInError` in `features/seller/joinHelpers.js`), with a
  translated generic message for anything else. `SignInForm` got an optional `formatError` prop; customer sign-in keeps
  its default, and authentication, sessions and API contracts are unchanged.
- D-04: `apps/admin/src/modules/sellers/SellerDetailPage.jsx` describes AUTO ("Matched automatically from seller's
  entry"), SELLER ("Chosen by the seller") and ADMIN ("Assigned by admin") links; district assignment is unchanged.
- D-07: `coarse:min-h-tap` (44px on touch screens, unchanged with a mouse) on the tabs in `features/auth/SignInForm.jsx`
  and the chips in `components/catalog/NoResults.jsx`.
- Tests: `features/seller/sellerSignIn.test.jsx` (new), plus additions in `ProductPage.test.jsx`, `i18n.test.jsx`,
  `Auth.test.jsx` and the admin `sellers.test.jsx`. Emulated check at 320, 375, 414, 768 and 1024 px in Hindi and
  English: document width never exceeded the viewport (the product page measured 503 px at 320 px before the fix).

**7.2 Batch B (tests only).**
- D-03: the ledger takes an earning's delivery time from the shipment, then the DELIVERED status-history row, then
  `seller_orders.updated_at`, and compares it with Node's clock. The test helper wrote no history row, so the fallback
  `updated_at`, stamped by a trigger with PostgreSQL's `now()`, was used; with the database clock a few milliseconds
  ahead and a zero-day hold, earnings were PENDING and settlement found nothing. `delivered()` in
  `tests/finance/marketplace.test.js` now records the delivery as the order workflow does (a DELIVERED history row) at a
  fixed moment a minute earlier. Finance services, SQL and eligibility rules are unchanged.
- D-09: the full suite had chosen a bitmap scan of `products_public_published_idx` followed by a sort. That index has the
  same public-status predicate as `products_public_price_idx`, and the two nearly tie in cost on a test-sized table.
  `tests/catalogue.test.js` now requires one of the two public partial indexes, an explicit price sort when it is not
  the price index, and no sequential scan, and checks that `products_public_price_idx` exists with
  `(base_price_minor, id)` and the public-status predicate. No planner setting was added; indexes and catalogue SQL are
  unchanged.

**Results after Batches A and B.** API 416/416 (two full runs), storefront 593/593, admin 67/67, end-to-end 20/20,
finance folder 30/30, catalogue 24/24, finance settlement test 16 consecutive clean runs (it failed 3 of 3 before),
planner test 10 consecutive clean runs. Storefront and admin production builds pass (the API has no build step). Lint:
no errors; one previously existing storefront warning (`PortalShell.jsx`).

**Still not done.** Real devices, Safari and Firefox (all responsive checks were browser emulation); a live payment
provider (Razorpay test mode; the automated suites use simulated gateways); real SMS, e-mail and WhatsApp delivery;
migrations 0021 to 0024 on any real database; deployment. The pending-registration overwrite follow-up (signing up again
with an unverified mobile number replaces that pending account's name and password) is still open and separate.

## Hindi and English (client feedback, Phase 1)

Goal: the storefront opens in Hindi, a language menu at the top right switches to English, and the choice is kept
when moving between pages and on the next visit.

### Audit before the change

- No translation layer existed: the English text was written directly in the storefront components (about 110
  files), the Zod schemas and a few helpers. `<html lang="en">`, Poppins only, `en-IN` number and date formats.
- Database and CMS content (products, sellers, categories, regions, banners, CMS pages, FAQ, policies) has one
  text column per field. API messages are English.
- No new dependency was needed: the store already uses Zustand, which holds the language.

### How it works

- `src/i18n/config.js`: the two languages (`hi` default, `en`), their `Intl` locales and Open Graph locales.
- `src/i18n/langStore.js`: the chosen language (Zustand). It is saved in `localStorage` under `sakhi-cart-lang`
  as the plain value `hi` or `en`, and sets `<html lang>`. Read before the first render (`main.jsx` imports it), so
  there is no flash of the other language.
- `src/i18n/messages/*.js`: one file per area (common, nav, shell, taxonomy, validation, home, product, catalog,
  cart, shop, account, support, pages, enquiry), each `{ en: {...}, hi: {...} }`. English is the complete set.
- `src/i18n/translate.js`: lookup with fallback (Hindi, then English, then the key itself with a warning in
  development), `{name}` values, plurals (`{ one, other }` chosen with `Intl.PluralRules`) and rich text
  (`<b>…</b>`, `<link>…</link>`). Tags are read from the message before values are filled in, so a product title
  containing `<b>` stays plain text.
- `useT()` returns `t(key, values)` plus `t.maybe` (a key, or text that is already final such as an API message),
  `t.or(key, fallback)` (for API values such as an order status the catalogue may not know), `t.taxonomy(kind,
  slug, name)` (seeded categories, subcategories, regions, crafts, collections, group types by slug, else the name
  from the data) and `t.rich`. `getT(lang)` gives the same outside React.
- Validation: the Zod schemas return message keys (`validation.email`), or `keyed(key, values)` when a value is
  needed. `FormField`, `ConsentField` and `FormProblem` translate them, so a form's errors follow the language
  switch without being re-validated.
- Numbers, prices and dates use the active language's `Intl` locale (`lib/format.js`). Prices stay `₹1,299`
  with Latin digits in both languages.
- Typography: `html[lang='hi']` and `:lang(hi)` use Noto Sans Devanagari, with taller headings (line-height 1.35)
  and normal letter spacing; body line-height 1.7. English keeps Poppins.
- The header shows a compact menu (icon, `हि` / `EN`); the mobile drawer shows the two languages as buttons. Both
  carry `lang` attributes and `aria-pressed`.

### Tests

- Unit tests run in English (`tests/setup.js` sets `en` before each test), so the existing assertions still hold.
- `src/i18n/i18n.test.jsx`: every English key has a Hindi entry and the reverse; no empty messages; Hindi
  placeholders are a subset of the English ones and the rich-text tags match; every Hindi message that differs from
  English contains Devanagari; plural selection and fallback; Hindi is the default; the header switch changes the
  page and saves the choice.
- End-to-end: the Playwright config starts the shop in English (`storageState` with `sakhi-cart-lang=en`), and
  `ENGLISH_SHOP` in `e2e/tests/helpers.mjs` does the same for contexts a test creates itself.

### Results

- Lint: 0 errors (1 earlier warning in `features/catalogue/PortalShell.jsx`). Unit tests: 506 of 506 pass after
  the fixes below. Build: passes.
- Browser check of the production build (demo data, Microsoft Edge) at 320, 768 and 1280 px on 15 pages: `lang="hi"`
  on first visit, Hindi headings and navigation, no horizontal overflow, no console errors; switching to English
  and reloading keeps English (`sakhi-cart-lang=en`).
- End-to-end tests were not run in this phase: `e2e/run.mjs` starts the API, whose `.env` points at the VPS
  database. The config change is syntax-checked only.
- Bundle: both languages' messages are about 218 KB raw and 50 KB gzipped, loaded with the first page (in the
  shared `PageMeta` chunk, 207 KB / 54 KB gzipped). Loading only the active language is a possible later saving.

### Limitations and risks

1. **Database and CMS content is not translated.** Product names and descriptions, seller names and stories,
   banner and announcement text, CMS pages (About, Mission body), FAQ answers, policy text, journal stories,
   coupon descriptions and API error and status messages stay in the language they were written in. A Hindi page
   therefore still shows English product names until that content exists in Hindi.
   Proposal (needs approval, not started): a `content_translations` table (`entity_type`, `entity_id`, `field`,
   `locale`, `value`, `status`, `updated_by`, unique on the first four) or `*_hi` columns on the few fields that
   matter most (product title and short description, category, region and craft names, banner title and text).
   The API would take `?lang=hi` or `Accept-Language` and fall back to the original text; admin and seller forms
   would get a Hindi field. Migration impact: additive only (new table or nullable columns), no change to existing
   rows, no downtime; the API response shape stays the same.
2. **Seller portal and admin panel stay in English.** Exceptions in Hindi and English: the seller sign-up and
   profile-completion screens (Phase 6), the seller GI verification page (Phase 5), and, from Phase 7.2, the whole
   seller sign-in page (headings, sign-up link, demo notice and sign-in errors) and `OnboardingGuide` on Become a
   Seller and the application page. The rest of the seller portal is English. The admin-moved page and the style
   guide are staff pages and stay English.
3. **One URL for both languages.** There are no `/hi/` paths or `hreflang` alternates; search engines see the
   default (Hindi) page, and the API's server-rendered titles and descriptions for crawlers are English. Separate
   language URLs would be a routing change.
4. **State names in address forms** stay as the English values the schemas and API validate against.
5. **Hindi wording needs a native speaker's review**, especially legal-sounding notices (demo, consent, refund,
   payment wording) and the GI / ODOP / SHG terms. Plural forms in Hindi mostly use the same word.
6. Option lists for the enquiry forms (topics, product interests, budgets, group types) are translated for
   display; the stored and submitted value is still the English one, so the API and admin are unaffected.

### Audit notes for the next phases (no changes made)

- Phase 2 (mobile): see "Responsive and mobile-first optimisation" above; Stages 3 onward are pending. Hindi text
  is longer than English in buttons; the 320 px check showed no overflow, but bottom navigation labels will need
  short Hindi words.
- Phase 3 (banner carousel): the `banners` table (migration 0008) already has placements; the storefront reads
  `HOME_HERO` and `ANNOUNCEMENT`. A carousel can use several `HOME_HERO` rows ordered by their sort field, with the
  current static hero as the fallback. Banner text is CMS content (limitation 1 above).
- Phase 4 (districts): done; see "Client feedback Phase 4" (migration 0022, not applied).
- Phase 5 (GI verification): GI claims with evidence and an independent verification guard already exist
  (migration 0011, catalogue module). The phase should build on them rather than add a parallel flow.
- Phase 6 (seller registration): done; see "Client feedback Phase 6" (migration 0024, not applied). The completeness
  rules were left unchanged; only sign-up was relaxed.
