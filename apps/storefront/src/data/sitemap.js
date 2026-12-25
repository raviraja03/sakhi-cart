import { categories, collections, crafts, districts, journal, policies, products, regions, sellers } from './demo/index.js';

/**
 * Every public, indexable path of the storefront, built from the same data the pages use so the sitemap
 * cannot drift from the real routes (a test checks every path resolves). Build-time only: used by
 * scripts/generate-seo.mjs. Transactional and personal pages (cart, checkout, wishlist, account, search,
 * order confirmation, order tracking) are deliberately absent: they are noindex.
 * In Milestone 2 this list comes from the API.
 */
const fixed = [
  '/', '/shop', '/collections', '/handmade', '/odop', '/gi-tag', '/shg-products', '/meet-our-sakhis', '/about',
  '/our-mission', '/corporate-enquiry', '/become-a-seller', '/contact', '/faq', '/journal', '/image-credits',
  '/districts',
];

export function sitemapPaths() {
  const paths = [
    ...fixed,
    ...categories.flatMap((c) => [`/category/${c.slug}`, ...(c.subcategories ?? []).map((s) => `/category/${c.slug}/${s.slug}`)]),
    ...collections.map((c) => `/collections/${c.slug}`),
    ...sellers.map((s) => `/sellers/${s.slug}`),
    ...regions.map((r) => `/regions/${r.slug}`),
    ...crafts.map((c) => `/crafts/${c.slug}`),
    // Only districts that have products (an empty district page is not worth indexing).
    ...districts.filter((d) => products.some((p) => p.districtId === d.id)).map((d) => `/districts/${d.regionSlug}/${d.slug}`),
    ...products.map((p) => `/products/${p.slug}`),
    ...journal.map((j) => `/journal/${j.slug}`),
    ...policies.map((p) => `/${p.slug}`),
  ];
  return [...new Set(paths)];
}

/** Paths crawlers should never fetch, for robots.txt. */
export const privatePaths = ['/cart', '/checkout', '/wishlist', '/account', '/track-order', '/order-confirmation/', '/search'];
