/**
 * The storefront catalogue backed by the real API (/api/v1). Same functions and result shapes as the demo catalogue in
 * catalog.js, so pages and hooks do not change. Used when VITE_API_BASE_URL is set.
 *
 * Only the build for the API includes this module (see #catalogue-source in vite.config.js); it never loads the demo
 * products. What it still takes from src/data: the generated craft artwork (pattern and palette by craft or category,
 * shown when a product has no photograph), the editorial homepage copy, and the credits of the site's own photographs.
 */
import { categories as demoCategories, crafts as demoCrafts } from '../demo/reference.js';
import { howItWorks, missionPillars } from '../demo/content.js';
import siteCredits from '../demo/imageCredits.json';
import { listJournal } from './content.js';
import { isCompleteGi } from '../../lib/provenance.js';
import { apiGet, toQuery } from './http.js';

export { toQuery };

export const catalogueSource = 'api';

const get = apiGet;

// ---- Mapping -------------------------------------------------------------------------------------------------------

const DEFAULT_ART = { pattern: 'blockprint', palette: 'saffron' };
const artFor = (craftSlug, categorySlug) =>
  demoCrafts.find((c) => c.slug === craftSlug)?.art ?? demoCategories.find((c) => c.slug === categorySlug)?.art ?? DEFAULT_ART;

/** The API names subcategories "<category>-<sub>"; storefront URLs use the short "<sub>". */
export const shortSub = (slug, parent) => (slug && parent && slug.startsWith(`${parent}-`) ? slug.slice(parent.length + 1) : slug ?? null);
export const fullSub = (sub, parent) => (sub && parent && !sub.startsWith(`${parent}-`) ? `${parent}-${sub}` : sub);

const capital = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

export function mapImage(img, alt) {
  if (!img?.url) return null;
  return {
    key: img.url,
    src: img.url,
    srcSet: img.smallUrl && img.smallUrl !== img.url ? `${img.smallUrl} 600w, ${img.url} ${img.width ?? 1600}w` : undefined,
    width: img.width,
    height: img.height,
    alt: img.altText || alt,
    focus: null,
    illustrative: false, // a seller's own photograph of the product
    // A stored credit reads "Author (https://source)"; the page shows the author and links to /image-credits.
    credit: img.credit ? { author: img.credit.replace(/ \(https?:\/\/[^)]+\)$/, ''), license: img.licence ?? '' } : null,
  };
}

function dimensionsText(d) {
  if (!d) return null;
  if (d.text) return d.text;
  const parts = [d.length, d.width, d.height].filter(Boolean);
  return parts.length ? `${parts.join(' x ')} ${d.unit ?? 'cm'}` : null;
}

const claim = (verified, type) => ({ status: verified.includes(type) ? 'verified' : 'none' });

export function mapProduct(p) {
  const images = p.media?.length ? p.media.map((m) => mapImage(m, p.title)).filter(Boolean) : [mapImage(p.image, p.title)].filter(Boolean);
  // The product page also gets verifiedProvenance: a GI entry there without a GI name and origin is not a verified GI
  // (the API already leaves such claims out of both lists; same rule as isCompleteGi).
  const giEntry = p.verifiedProvenance?.find((v) => v.type === 'GI');
  const verified = (p.verifiedClaims ?? []).filter((type) => type !== 'GI' || !giEntry || isCompleteGi(giEntry.gi));
  // Seller location: the linked district from the district master when there is one, otherwise the seller's own text.
  // The product's origin state stays separate (regionName / regionSlug).
  const district = p.seller?.districtRef ?? null;
  const location = district
    ? [district.name, district.state?.name].filter(Boolean).join(', ')
    : [p.seller?.district ?? p.seller?.city, p.seller?.state ?? p.region?.name].filter(Boolean).join(', ');
  return {
    id: p.id,
    slug: p.slug,
    title: p.title,
    shortDescription: p.shortDescription ?? '',
    description: p.description ?? p.shortDescription ?? '',
    categorySlug: p.category?.slug,
    categoryName: p.category?.name,
    subcategorySlug: shortSub(p.subcategory?.slug, p.category?.slug),
    subcategoryName: p.subcategory?.name ?? null,
    sellerId: p.seller?.id,
    sellerSlug: p.seller?.slug,
    sellerName: p.seller?.displayName,
    sellerLocation: location,
    sellerDistrict: district,
    craftSlug: p.craft?.slug ?? null,
    craftName: p.craft?.name ?? null,
    craftDescription: p.craft?.description ?? null,
    regionSlug: p.region?.slug ?? null,
    regionName: p.region?.name ?? null,
    materials: (p.materials ?? []).map(capital),
    colour: p.colour ?? null,
    dimensions: dimensionsText(p.dimensions),
    weightGrams: p.weightGrams ?? null,
    careInstructions: p.careInstructions ?? null,
    pricePaise: p.priceMinor,
    comparePricePaise: p.compareAtPriceMinor ?? null,
    discountPercent: p.discountPercent ?? 0,
    currency: p.currency ?? 'INR',
    sku: p.variants?.[0]?.sku ?? null,
    stockStatus: p.stockStatus,
    leadTimeDays: p.leadTimeDays ?? null,
    variants: p.optionGroups ?? [],
    // Sellable variants (product page): id, options, price, stock. List items only know the default variant and how many exist.
    skus: (p.variants ?? []).map((v) => ({ ...v, pricePaise: v.priceMinor, comparePricePaise: v.compareAtPriceMinor ?? null })),
    defaultVariantId: p.defaultVariantId ?? p.variants?.[0]?.id ?? null,
    variantCount: p.variantCount ?? p.variants?.length ?? 0,
    hasVariants: (p.optionGroups?.length ?? 0) > 0 || (p.variantCount ?? 0) > 1,
    images,
    art: artFor(p.craft?.slug, p.category?.slug),
    tags: p.tags ?? [],
    isNew: Boolean(p.isNew),
    isBestSeller: Boolean(p.isFeatured),
    popularityScore: 0,
    createdAt: p.publishedAt,
    // Real ratings only; none are shown until there are reviews.
    rating: p.rating?.count ? { average: p.rating.average, count: p.rating.count, isDemo: false } : null,
    provenance: { handmade: claim(verified, 'HANDMADE'), odop: claim(verified, 'ODOP'), gi: claim(verified, 'GI'), shg: claim(verified, 'SHG') },
    verifiedProvenance: p.verifiedProvenance ?? [],
    isDemo: false,
  };
}

const mapFacetOption = (o) => ({ value: o.value, label: o.label, count: o.count });

// ---- Products --------------------------------------------------------------------------------------------------------

const SORT = { relevance: 'relevance', newest: 'newest', 'price-asc': 'price-asc', 'price-desc': 'price-desc', popularity: 'popularity' };

/** Same parameters as the demo listProducts: q, sort, page, pageSize, collection, scope and user filters. */
export async function listProducts(params = {}) {
  const { q, sort, page, pageSize, collection, scope = {}, ...filters } = params;
  // The page's fixed scope (e.g. its category) wins over a user filter of the same group; pages hide that group anyway.
  const merged = { ...filters, ...scope };
  const parent = [].concat(merged.category ?? [])[0];
  if (merged.subcategory) merged.subcategory = [].concat(merged.subcategory).map((s) => fullSub(s, parent));
  const data = await get('/catalogue/search', {
    ...merged,
    q,
    sort: SORT[sort],
    collection,
    page,
    pageSize,
    inStock: merged.inStock ? 'true' : undefined,
  });
  return {
    items: data.items.map(mapProduct),
    total: data.total,
    page: data.page,
    pageSize: data.pageSize,
    pageCount: data.pageCount,
    facets: {
      categories: data.facets.categories.map(mapFacetOption),
      sellers: data.facets.sellers.map(mapFacetOption),
      crafts: data.facets.crafts.map(mapFacetOption),
      regions: data.facets.regions.map(mapFacetOption),
      materials: data.facets.materials.map(mapFacetOption),
      identity: data.facets.identity,
      availability: data.facets.availability,
      price: data.facets.price,
    },
    scopeTotal: data.facets.availability.all,
    query: data.query,
    sort: data.sort,
    didYouMean: data.didYouMean,
    matchedBy: data.matchedBy,
  };
}

export const getProduct = async (slug) => mapProduct(await get(`/products/${encodeURIComponent(slug)}`));
export const getRelatedProducts = async (slug) => (await get(`/products/${encodeURIComponent(slug)}/related`)).map(mapProduct);
export const getProductsByIds = async (ids = []) => (ids.length ? (await get('/products/by-ids', { ids: ids.join(',') })).map(mapProduct) : []);

/** No customer reviews exist yet (reviews are a later phase). Nothing invented is shown. */
export const getProductReviews = async (slug) => {
  const product = await getProduct(slug);
  return { rating: product.rating, isDemo: false, reviews: [] };
};

export async function searchSuggestions(query) {
  const data = await get('/search/suggestions', { q: query });
  return {
    products: data.products.map((p) => mapProduct({ ...p, verifiedClaims: [] })),
    categories: data.categories.map((c) => ({ slug: c.slug, name: c.name })),
    crafts: data.crafts,
    sellers: data.sellers.map((s) => ({ slug: s.slug, displayName: s.name })),
  };
}

// ---- Taxonomy ----------------------------------------------------------------------------------------------------------

function mapCategory(c) {
  const demo = demoCategories.find((d) => d.slug === c.slug);
  return {
    id: c.id,
    slug: c.slug,
    name: c.name,
    description: c.description ?? demo?.description ?? '',
    art: demo?.art ?? DEFAULT_ART,
    productCount: c.productCount,
    image: mapImage(c.image, c.name),
    subcategories: (c.children ?? []).map((s) => ({ slug: shortSub(s.slug, c.slug), name: s.name, productCount: s.productCount })),
  };
}

export const listCategories = async () => (await get('/categories')).map(mapCategory);
export const getCategory = async (slug) => mapCategory(await get(`/categories/${encodeURIComponent(slug)}`));

const mapCollection = (c) => ({ ...c, image: mapImage(c.image, c.title), filters: {} });
export const listCollections = async () => (await get('/collections')).map(mapCollection);
export const getCollection = async (slug) => mapCollection(await get(`/collections/${encodeURIComponent(slug)}`));

const GROUP_TYPE = { SHG: 'shg', ARTISAN: 'artisan-group', COOPERATIVE: 'cooperative', HOME_ENTREPRENEUR: 'individual', OTHER: 'other' };
const groupTypeLabels = { shg: 'Self Help Group', 'artisan-group': 'Artisan group', cooperative: 'Cooperative', individual: 'Individual entrepreneur', other: 'Seller' };

function mapSeller(s) {
  const groupType = GROUP_TYPE[s.sellerType] ?? 'other';
  const craftSlugs = (s.crafts ?? []).map((c) => c.slug);
  return {
    id: s.id,
    slug: s.slug,
    displayName: s.displayName,
    groupType,
    groupTypeLabel: groupTypeLabels[groupType] ?? 'Seller',
    regionSlug: s.region?.slug ?? null,
    regionName: s.region?.name ?? s.state ?? '',
    district: s.district ?? s.city ?? '',
    tagline: s.shortBio ?? '',
    story: s.story ?? s.shortBio ?? '',
    craftSlugs,
    crafts: (s.crafts ?? []).map((c) => ({ ...c, art: artFor(c.slug) })),
    categories: s.categories ?? [],
    productCount: s.productCount,
    coverImage: mapImage(s.coverImage, s.displayName),
    coverIsOwn: Boolean(s.coverIsOwn), // the seller's own photo, not an illustrative craft photo
    logoImage: s.logoImage ? mapImage(s.logoImage, s.displayName) : null,
    art: artFor(craftSlugs[0], s.categories?.[0]?.slug),
    verificationStatus: 'verified', // only approved, active sellers are public
    isDemo: false,
  };
}

const GROUP_TYPE_PARAM = { shg: 'shg', 'artisan-group': 'artisan', cooperative: 'cooperative', individual: 'home-entrepreneur', other: 'other' };
export const listSellers = async ({ region, craft, groupType, limit } = {}) =>
  (await get('/sellers', { region, craft, groupType: GROUP_TYPE_PARAM[groupType], limit })).map(mapSeller);
export const getSeller = async (slug) => mapSeller(await get(`/sellers/${encodeURIComponent(slug)}`));

const mapCraft = (c) => ({
  ...c,
  regionSlug: c.region?.slug ?? null,
  regionName: c.region?.name ?? '',
  art: artFor(c.slug),
  ...(c.sellers && { sellers: c.sellers.map(mapSeller) }),
});
export const listCrafts = async () => (await get('/crafts')).map(mapCraft);
export const getCraft = async (slug) => mapCraft(await get(`/crafts/${encodeURIComponent(slug)}`));

const mapRegion = (r) => ({
  ...r,
  image: mapImage(r.image, r.name),
  crafts: (r.crafts ?? []).map((c) => ({ ...c, art: artFor(c.slug) })),
  art: artFor(r.crafts?.[0]?.slug),
  ...(r.sellers && { sellers: r.sellers.map(mapSeller) }),
});
// District master (Phase 4): names in English and Hindi, with counts that match the district listing.
const mapDistrict = (d) => ({ id: d.id, slug: d.slug, name: d.name, nameHi: d.nameHi, state: d.state, productCount: d.productCount, sellerCount: d.sellerCount });
export const listDistricts = async ({ state, q } = {}) => (await get('/districts', { state, q })).map(mapDistrict);
export const getDistrict = async (state, slug) => mapDistrict(await get(`/districts/${encodeURIComponent(state)}/${encodeURIComponent(slug)}`));

export const listRegions = async () => (await get('/regions')).map(mapRegion);
export const getRegion = async (slug) => mapRegion(await get(`/regions/${encodeURIComponent(slug)}`));

// ---- Homepage content, figures and credits ----------------------------------------------------------------------------

/**
 * Editorial homepage copy. There are no real customer testimonials yet, so none are shown (the section hides itself).
 * Journal cards come from the CMS (artisan stories and articles) plus the built-in craft guides.
 */
export async function getHomeContent() {
  const journal = await listJournal();
  return { missionPillars, howItWorks, testimonials: [], announcements: [], journal: journal.slice(0, 3) };
}

/** Live figures: only what is on the storefront right now. */
export async function getImpactSummary() {
  const stats = await get('/catalogue/stats');
  return {
    title: 'Sakhi Cart today',
    description: 'Counted live from the marketplace: the sellers, products, states and craft traditions on the storefront now.',
    label: 'These figures update as sellers join and products are listed.',
    isDemo: false,
    figures: [
      { key: 'sellers', value: stats.sellers, label: stats.sellers === 1 ? 'seller group' : 'seller groups' },
      { key: 'products', value: stats.products, label: stats.products === 1 ? 'product' : 'products' },
      { key: 'states', value: stats.states, label: stats.states === 1 ? 'state represented' : 'states represented' },
      { key: 'crafts', value: stats.crafts, label: stats.crafts === 1 ? 'craft tradition' : 'craft traditions' },
    ],
  };
}

/** The homepage hero uses three of the site's own openly licensed photographs; they are credited with the products'. */
const HERO_PHOTOS = ['ikat-saree', 'bluepottery-vase', 'madhubani-peacock'];
const SOURCE_IN_CREDIT = /^(.*) \((https?:\/\/[^)]+)\)$/;

export async function getImageCredits() {
  const rows = await get('/catalogue/image-credits');
  const products = rows.map((r) => {
    const [, author, source] = SOURCE_IN_CREDIT.exec(r.credit) ?? [null, r.credit, null];
    return { key: r.image?.url ?? r.product.id, title: r.image?.altText || r.product.title, author, source, license: r.licence ?? '', licenseUrl: null, products: [r.product] };
  });
  const site = HERO_PHOTOS.filter((k) => siteCredits[k]).map((k) => ({ key: k, ...siteCredits[k], products: [] }));
  return [...products, ...site];
}
