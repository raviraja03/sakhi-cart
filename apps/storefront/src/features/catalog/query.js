import { isVerified } from '../../lib/provenance.js';

export const SORTS = ['relevance', 'newest', 'price-asc', 'price-desc', 'popularity'];
export const MAX_PAGE_SIZE = 48;
export const DEFAULT_PAGE_SIZE = 12;

const asArray = (v) => (v === undefined || v === null || v === '' ? [] : Array.isArray(v) ? v : [v]);

/**
 * Identity filters use VERIFIED provenance only: an unverified ODOP/GI/SHG claim must never
 * put a product on the ODOP / GI Tag / SHG pages (PRD §8.3).
 */
export function matchesIdentity(product, identity) {
  const key = identity === 'gi-tag' ? 'gi' : identity === 'shg-products' ? 'shg' : identity;
  return isVerified(product.provenance?.[key]);
}

/**
 * Applies structural filters (not text search). Values of the same kind are OR-ed;
 * different kinds are AND-ed.
 */
export function filterProducts(products, f = {}) {
  const categories = asArray(f.category);
  const subcategories = asArray(f.subcategory);
  const sellers = asArray(f.seller);
  const crafts = asArray(f.craft);
  const regions = asArray(f.region);
  const districts = asArray(f.district);
  const identities = asArray(f.identity);
  const flags = asArray(f.flags);
  const materials = asArray(f.material).map((m) => m.toLowerCase());
  const tag = f.tag;

  return products.filter((p) => {
    if (categories.length && !categories.includes(p.categorySlug)) return false;
    if (subcategories.length && !subcategories.includes(p.subcategorySlug)) return false;
    if (sellers.length && !sellers.includes(p.sellerSlug)) return false;
    if (crafts.length && !crafts.includes(p.craftSlug)) return false;
    if (regions.length && !regions.includes(p.regionSlug)) return false;
    if (districts.length && !districts.includes(p.districtId)) return false;
    if (identities.length && !identities.some((i) => matchesIdentity(p, i))) return false;
    if (flags.includes('new') && !p.isNew) return false;
    if (flags.includes('bestSeller') && !p.isBestSeller) return false;
    if (tag && !p.tags.includes(tag)) return false;
    if (materials.length && !p.materials.some((m) => materials.includes(m.toLowerCase()))) return false;
    if (typeof f.minPrice === 'number' && p.pricePaise < f.minPrice) return false;
    if (typeof f.maxPrice === 'number' && p.pricePaise > f.maxPrice) return false;
    if (f.inStock && p.stockStatus === 'out_of_stock') return false;
    return true;
  });
}

export function sortProducts(products, sort = 'relevance') {
  const list = [...products];
  switch (sort) {
    case 'newest': return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    case 'price-asc': return list.sort((a, b) => a.pricePaise - b.pricePaise);
    case 'price-desc': return list.sort((a, b) => b.pricePaise - a.pricePaise);
    case 'popularity': return list.sort((a, b) => b.popularityScore - a.popularityScore);
    default: return list; // 'relevance': caller keeps search ranking (or catalogue order)
  }
}

export function paginate(items, page = 1, pageSize = DEFAULT_PAGE_SIZE) {
  const size = Math.min(Math.max(Number(pageSize) || DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);
  const total = items.length;
  const pageCount = Math.max(Math.ceil(total / size), 1);
  const current = Math.min(Math.max(Number(page) || 1, 1), pageCount);
  return { items: items.slice((current - 1) * size, current * size), total, page: current, pageSize: size, pageCount };
}

function count(products, keyFn, labelFn) {
  const map = new Map();
  for (const p of products) {
    for (const key of [].concat(keyFn(p))) {
      if (!key) continue;
      const entry = map.get(key) ?? { value: key, label: labelFn(p, key), count: 0 };
      entry.count += 1;
      map.set(key, entry);
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

const IDENTITIES = [
  ['handmade', 'Handmade'],
  ['odop', 'ODOP'],
  ['gi', 'GI Tag'],
  ['shg', 'SHG Products'],
];

/**
 * Facet counts for the filter UI, using DISJUNCTIVE faceting: each group is counted over products that match
 * every active filter EXCEPT that group's own, so the numbers show what selecting an option would give while
 * the group's other options stay visible. `scoped` is the already-scoped, text-matched product list.
 */
export function buildFacets(scoped, filters = {}) {
  const without = (...keys) => {
    const copy = { ...filters };
    keys.forEach((k) => delete copy[k]);
    return filterProducts(scoped, copy);
  };
  const prices = scoped.map((p) => p.pricePaise);
  const materialLabel = (_p, key) => key.charAt(0).toUpperCase() + key.slice(1);
  return {
    categories: count(without('category'), (p) => p.categorySlug, (p) => p.categoryName),
    sellers: count(without('seller'), (p) => p.sellerSlug, (p) => p.sellerName),
    crafts: count(without('craft'), (p) => p.craftSlug, (p) => p.craftName),
    regions: count(without('region'), (p) => p.regionSlug, (p) => p.regionName),
    materials: count(without('material'), (p) => p.materials.map((m) => m.toLowerCase()), materialLabel),
    identity: IDENTITIES.map(([value, label]) => ({
      value, label, count: without('identity').filter((p) => matchesIdentity(p, value)).length,
    })),
    availability: { inStock: without('inStock').filter((p) => p.stockStatus !== 'out_of_stock').length, all: without('inStock').length },
    price: prices.length ? { min: Math.min(...prices), max: Math.max(...prices) } : { min: 0, max: 0 },
  };
}
