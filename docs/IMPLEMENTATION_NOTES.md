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
