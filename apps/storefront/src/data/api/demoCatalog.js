/**
 * The Milestone 1 demo catalogue: products, sellers and taxonomy from src/data/demo, queried in the browser.
 * Used when no API is configured (VITE_API_BASE_URL unset) or VITE_CATALOGUE_SOURCE=demo. The build includes either this
 * module or liveCatalog.js, never both (see the #catalogue-source alias in vite.config.js), so an API build carries no demo
 * product data.
 */
import {
  categories, collections, crafts, districts, groupTypeLabels, products, regions, sellers, announcements,
  missionPillars, howItWorks, testimonials, journal, impactCopy, sampleReviews, allCredits,
} from '../demo/index.js';
import { DEFAULT_PAGE_SIZE, buildFacets, filterProducts, paginate, sortProducts } from '../../features/catalog/query.js';
import { buildSearchIndex, buildSuggestions, didYouMean, searchProducts } from '../../features/catalog/search.js';
import { journalSummary } from './content.js';
import { notFound, respond } from './client.js';

export const catalogueSource = 'demo';

const index = buildSearchIndex(products);
const bySlug = (list, slug) => list.find((x) => x.slug === slug);

const facetLabels = {
  categories: (v) => categories.find((c) => c.slug === v)?.name,
  sellers: (v) => sellers.find((x) => x.slug === v)?.displayName,
  crafts: (v) => crafts.find((c) => c.slug === v)?.name,
  regions: (v) => regions.find((r) => r.slug === v)?.name,
  materials: (v) => v.charAt(0).toUpperCase() + v.slice(1),
};
const facetFilterKey = { categories: 'category', sellers: 'seller', crafts: 'craft', regions: 'region', materials: 'material' };

/** A selected option with no matching products would vanish from its group and could not be unselected. */
function keepSelectedOptions(facets, filters) {
  for (const [facet, key] of Object.entries(facetFilterKey)) {
    for (const value of [].concat(filters[key] ?? [])) {
      if (!facets[facet].some((o) => o.value === value)) {
        facets[facet].push({ value, label: facetLabels[facet](value) ?? value, count: 0 });
      }
    }
  }
  return facets;
}

/**
 * params: q, sort, page, pageSize, collection, scope (fixed filters of the page, e.g. a category or seller)
 * and any user filters (category, seller, craft, region, material, identity, minPrice, maxPrice, inStock...).
 * Facets are computed over the scope + text query, with disjunctive counting over the user filters.
 */
function runQuery(params = {}) {
  const { q, sort, page, pageSize, collection: collectionSlug, scope = {}, ...filters } = params;
  // Same contract as the API: a district filter must name real districts.
  for (const id of [...[].concat(scope.district ?? []), ...[].concat(filters.district ?? [])]) {
    if (!districts.some((d) => d.id === id)) throw notFound('District');
  }
  let scopeFilters = { ...scope };
  let collectionSort;
  if (collectionSlug) {
    const collection = bySlug(collections, collectionSlug);
    if (!collection) throw notFound('Collection');
    scopeFilters = { ...collection.filters, ...scope };
    collectionSort = collection.sort;
  }

  const hits = q ? searchProducts(index, q) : null;
  const base = hits ? hits.map((h) => h.product) : products;
  const scoped = filterProducts(base, scopeFilters);
  const facets = keepSelectedOptions(buildFacets(scoped, filters), filters);

  const filtered = filterProducts(scoped, filters);
  const effectiveSort = sort ?? collectionSort ?? (hits ? 'relevance' : 'popularity');
  const sorted = sortProducts(filtered, effectiveSort);
  const result = paginate(sorted, page, pageSize ?? DEFAULT_PAGE_SIZE);
  return {
    ...result,
    facets,
    scopeTotal: scoped.length,
    query: q ?? '',
    sort: effectiveSort,
    didYouMean: q && result.total === 0 && scoped.length === 0 ? didYouMean(index, q) : null,
  };
}

export const listProducts = (params) => respond(() => runQuery(params));

export const getProduct = (slug) =>
  respond(() => {
    const product = bySlug(products, slug);
    if (!product) throw notFound('Product');
    return product;
  });

export const getRelatedProducts = (slug, limit = 8) =>
  respond(() => {
    const product = bySlug(products, slug);
    if (!product) throw notFound('Product');
    const score = (p) => (p.categorySlug === product.categorySlug ? 3 : 0) + (p.craftSlug === product.craftSlug ? 2 : 0) + (p.sellerId === product.sellerId ? 1 : 0);
    return products
      .filter((p) => p.id !== product.id && score(p) > 0)
      .sort((a, b) => score(b) - score(a) || b.popularityScore - a.popularityScore)
      .slice(0, limit);
  });

export const listCategories = () =>
  respond(() =>
    categories.map((c) => {
      const mine = products.filter((p) => p.categorySlug === c.slug);
      const top = [...mine].sort((a, b) => b.popularityScore - a.popularityScore)[0];
      return { ...c, productCount: mine.length, image: top?.images[0] ?? null };
    }),
  );

export const getCategory = (slug) =>
  respond(() => {
    const category = bySlug(categories, slug);
    if (!category) throw notFound('Category');
    return {
      ...category,
      productCount: products.filter((p) => p.categorySlug === slug).length,
      subcategories: category.subcategories.map((sub) => ({
        ...sub,
        productCount: products.filter((p) => p.categorySlug === slug && p.subcategorySlug === sub.slug).length,
      })),
    };
  });

const withCollectionStats = (c) => {
  const first = runQuery({ collection: c.slug, pageSize: 1 });
  return { ...c, productCount: first.total, image: first.items[0]?.images[0] ?? null };
};

export const listCollections = () => respond(() => collections.map(withCollectionStats));

export const getCollection = (slug) =>
  respond(() => {
    const collection = bySlug(collections, slug);
    if (!collection) throw notFound('Collection');
    return withCollectionStats(collection);
  });

function withSellerStats(seller) {
  const region = regions.find((r) => r.slug === seller.regionSlug);
  const mine = products.filter((p) => p.sellerId === seller.id);
  return {
    ...seller,
    regionName: region.name,
    groupTypeLabel: groupTypeLabels[seller.groupType],
    crafts: seller.craftSlugs.map((s) => crafts.find((c) => c.slug === s)),
    productCount: mine.length,
    // An illustrative craft photo (the seller's most popular product) used as the cover image; see /image-credits.
    coverImage: [...mine].sort((x, y) => y.popularityScore - x.popularityScore)[0]?.images?.[0] ?? null,
    categories: [...new Map(mine.map((p) => [p.categorySlug, { slug: p.categorySlug, name: p.categoryName }])).values()],
    art: crafts.find((c) => c.slug === seller.craftSlugs[0]).art,
    isDemo: true,
  };
}

export const listSellers = ({ region, craft, groupType, limit } = {}) =>
  respond(() => {
    let list = sellers.map(withSellerStats);
    if (region) list = list.filter((s) => s.regionSlug === region);
    if (craft) list = list.filter((s) => s.craftSlugs.includes(craft));
    if (groupType) list = list.filter((s) => s.groupType === groupType);
    return limit ? list.slice(0, limit) : list;
  });

export const getSeller = (slug) =>
  respond(() => {
    const seller = bySlug(sellers, slug);
    if (!seller) throw notFound('Seller');
    return withSellerStats(seller);
  });

export const listCrafts = () =>
  respond(() =>
    crafts.map((c) => ({
      ...c,
      regionName: regions.find((r) => r.slug === c.regionSlug).name,
      productCount: products.filter((p) => p.craftSlug === c.slug).length,
    })),
  );

/** Regions with the crafts and products found there (seller location). Only regions with products. */
export const listRegions = () =>
  respond(() =>
    regions
      .map((r) => {
        const here = products.filter((p) => p.regionSlug === r.slug);
        const craftSlugs = [...new Set(here.map((p) => p.craftSlug))];
        return {
          ...r,
          productCount: here.length,
          sellerCount: sellers.filter((s) => s.regionSlug === r.slug).length,
          crafts: craftSlugs.map((s) => crafts.find((c) => c.slug === s)),
          art: crafts.find((c) => c.slug === craftSlugs[0])?.art,
          image: [...here].sort((a, b) => b.popularityScore - a.popularityScore)[0]?.images[0] ?? null,
        };
      })
      .filter((r) => r.productCount > 0)
      .sort((a, b) => b.productCount - a.productCount),
  );

// ---- Districts (Phase 4) ---------------------------------------------------------------------------

/** A district with the counts the API gives: demo products and sellers located there. */
function withDistrictStats(d) {
  const here = products.filter((p) => p.districtId === d.id);
  const region = regions.find((r) => r.slug === d.regionSlug);
  return {
    id: d.id, slug: d.slug, name: d.name, nameHi: d.nameHi,
    state: { slug: d.regionSlug, name: region?.name ?? d.regionSlug },
    productCount: here.length,
    sellerCount: new Set(here.map((p) => p.sellerId)).size,
  };
}

export const listDistricts = ({ state, q } = {}) =>
  respond(() => {
    if (state && !regions.some((r) => r.slug === state)) throw notFound('State');
    const term = q?.trim().toLowerCase();
    return districts
      .filter((d) => !state || d.regionSlug === state)
      .filter((d) => !term || d.name.toLowerCase().includes(term) || d.nameHi.includes(term))
      .map(withDistrictStats);
  });

export const getDistrict = (state, slug) =>
  respond(() => {
    const d = districts.find((x) => x.regionSlug === state && x.slug === slug);
    if (!d) throw notFound('District');
    return withDistrictStats(d);
  });

export const searchSuggestions = (query) =>
  respond(() => buildSuggestions({ query, products, categories, crafts, sellers }), { delay: 80 });

// ---- Editorial content ------------------------------------------------------------------------

export const getHomeContent = () =>
  respond(() => ({ missionPillars, howItWorks, testimonials, announcements, journal: journal.map(journalSummary) }));

/** Figures are computed from the demo dataset itself, so nothing is invented. Labelled illustrative. */
export const getImpactSummary = () =>
  respond(() => ({
    label: impactCopy.label,
    isDemo: true,
    figures: [
      { key: 'sellers', value: sellers.length, label: 'sample seller groups' },
      { key: 'products', value: products.length, label: 'sample products' },
      { key: 'states', value: new Set(sellers.map((s) => s.regionSlug)).size, label: 'states represented' },
      { key: 'crafts', value: crafts.length, label: 'craft traditions' },
    ],
  }));

// ---- Detail lookups used by the catalogue pages -----------------------------------------------

/** Preserves the order of `ids`; unknown ids are skipped (e.g. a product removed since it was viewed). */
export const getProductsByIds = (ids = []) =>
  respond(() => ids.map((id) => products.find((p) => p.id === id)).filter(Boolean));

/** Sample reviews and demo rating. Everything returned here is demo content. */
export const getProductReviews = (slug) =>
  respond(() => {
    const product = bySlug(products, slug);
    if (!product) throw notFound('Product');
    return { rating: product.rating, isDemo: true, reviews: sampleReviews(product) };
  });

export const getRegion = (slug) =>
  respond(() => {
    const region = bySlug(regions, slug);
    if (!region) throw notFound('Region');
    const here = products.filter((p) => p.regionSlug === slug);
    const craftSlugs = [...new Set(here.map((p) => p.craftSlug))];
    return {
      ...region,
      productCount: here.length,
      crafts: craftSlugs.map((s) => crafts.find((c) => c.slug === s)),
      sellers: sellers.filter((s) => s.regionSlug === slug).map(withSellerStats),
    };
  });

export const getCraft = (slug) =>
  respond(() => {
    const craft = bySlug(crafts, slug);
    if (!craft) throw notFound('Craft');
    return {
      ...craft,
      regionName: regions.find((r) => r.slug === craft.regionSlug).name,
      productCount: products.filter((p) => p.craftSlug === slug).length,
      sellers: sellers.filter((s) => s.craftSlugs.includes(slug)).map(withSellerStats),
    };
  });

/** Credits for every photograph, with the products that use it. Required for CC BY / CC BY-SA attribution. */
export const getImageCredits = () =>
  respond(() =>
    Object.entries(allCredits)
      .map(([key, credit]) => ({
        key,
        ...credit,
        products: products.filter((p) => p.images.some((i) => i.key === key)).map((p) => ({ id: p.id, slug: p.slug, title: p.title })),
      }))
      .sort((a, b) => a.title.localeCompare(b.title)),
  );
