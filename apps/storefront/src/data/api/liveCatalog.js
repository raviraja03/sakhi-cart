/**
 * The storefront catalogue backed by the real API (/api/v1). Same functions and result shapes as the demo catalogue in
 * catalog.js, so pages and hooks do not change. Used when VITE_API_BASE_URL is set.
 *
 * What stays from the demo even with the API: editorial homepage content, the impact figures and the generated craft
 * artwork (pattern and palette by craft or category) shown when a product has no photograph.
 */
import { apiBaseUrl } from '../auth/authClient.js';
import { categories as demoCategories, crafts as demoCrafts, groupTypeLabels } from '../demo/index.js';
import { ApiError } from './client.js';

async function get(path, params) {
  const query = params ? `?${toQuery(params)}` : '';
  let response;
  try {
    response = await fetch(`${apiBaseUrl}${path}${query}`, { headers: { Accept: 'application/json' } });
  } catch {
    throw new ApiError('NETWORK_ERROR', 'We could not reach the server. Check your connection and try again.', 0);
  }
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    /* non-JSON body */
  }
  if (!response.ok) {
    const e = payload?.error;
    throw new ApiError(e?.code ?? 'REQUEST_FAILED', e?.message ?? 'Something went wrong. Please try again.', response.status, e?.fields ?? e?.details ?? null);
  }
  return payload?.data;
}

/** Repeated keys for lists (category=a&category=b), skipping empty values. */
export function toQuery(params) {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    for (const v of [].concat(value)) if (v !== undefined && v !== null && v !== '' && v !== false) q.append(key, String(v));
  }
  return q.toString();
}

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
    credit: img.credit ? { author: img.credit, license: img.licence ?? '' } : null,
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
  const verified = p.verifiedClaims ?? [];
  const location = [p.seller?.district ?? p.seller?.city, p.region?.name ?? p.seller?.state].filter(Boolean).join(', ');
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
    skus: p.variants ?? [],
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

const GROUP_TYPE = { SHG: 'shg', ARTISAN: 'artisan-group', COOPERATIVE: 'cooperative', HOME_ENTREPRENEUR: 'home-entrepreneur', OTHER: 'other' };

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
    art: artFor(craftSlugs[0], s.categories?.[0]?.slug),
    verificationStatus: 'verified', // only approved, active sellers are public
    isDemo: false,
  };
}

const GROUP_TYPE_PARAM = { shg: 'shg', 'artisan-group': 'artisan', cooperative: 'cooperative', 'home-entrepreneur': 'home-entrepreneur', other: 'other' };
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
export const listRegions = async () => (await get('/regions')).map(mapRegion);
export const getRegion = async (slug) => mapRegion(await get(`/regions/${encodeURIComponent(slug)}`));
