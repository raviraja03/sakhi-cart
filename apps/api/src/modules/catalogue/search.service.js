import { models, sequelize } from '../../db/models/index.js';
import { mediaUrl } from '../../integrations/mediaStore.js';
import { ApiError } from '../../utils/ApiError.js';
import { rows } from './shared.js';

/**
 * Public catalogue search and listing, done in PostgreSQL:
 *  - Text: weighted full-text search (`search_vector`, GIN index) with prefix matching, ranked by ts_rank_cd. When nothing
 *    matches, a trigram fallback (`search_text`, GIN gin_trgm_ops index) finds misspellings ("madhubni", "bandhni").
 *  - Filters: category / subcategory / seller / craft / region / district (seller location; ids validated against the
 *    district master) / material / identity (VERIFIED claims only) / stock / price.
 *    Values within a group are OR-ed, groups are AND-ed.
 *  - Facets are DISJUNCTIVE: each group is counted with every filter except its own, so the numbers say what selecting an
 *    option would give and a group's other options stay visible.
 * Every value reaches SQL as a bind parameter; user text is never concatenated into SQL.
 */

export const PUBLIC_FROM = `
  FROM products p
  JOIN sellers s ON s.id = p.seller_id AND s.status = 'ACTIVE'
  JOIN categories c ON c.id = p.category_id AND c.is_active
  LEFT JOIN categories pc ON pc.id = c.parent_id
  LEFT JOIN crafts cr ON cr.id = p.craft_id
  LEFT JOIN regions r ON r.id = p.region_id`;
export const PUBLIC_WHERE = "p.status IN ('ACTIVE','OUT_OF_STOCK') AND (pc.id IS NULL OR pc.is_active)";

const IDENTITY_TYPES = { handmade: 'HANDMADE', odop: 'ODOP', gi: 'GI', 'gi-tag': 'GI', shg: 'SHG', 'shg-products': 'SHG' };
/**
 * A claim that shows as a badge: approved by a platform reviewer and, if it has a validity date, not past it (calendar
 * date in India). Pending, under-review, sent-back, rejected and withdrawn claims never show. A GI claim also needs its
 * GI name and its origin (a place or a state): a GI claim approved before migration 0023 has neither and shows no badge
 * until it is completed and approved again. Same rule as badgeActive() in shared.js.
 */
export const BADGE_CLAIM = "pv.verification_status = 'VERIFIED' AND (pv.valid_until IS NULL OR pv.valid_until >= (now() AT TIME ZONE 'Asia/Kolkata')::date)"
  + " AND (pv.provenance_type <> 'GI' OR (btrim(coalesce(pv.gi_name, '')) <> '' AND (btrim(coalesce(pv.origin_place, '')) <> '' OR pv.origin_region_id IS NOT NULL)))";
const verifiedClaim = (typeParam) =>
  `EXISTS (SELECT 1 FROM product_provenance pv WHERE pv.product_id = p.id AND ${BADGE_CLAIM} AND pv.provenance_type = ${typeParam})`;

/** Throws 404 unless every id names an active district of an active state. Ids come from the client: never trusted. */
export async function assertDistricts(ids) {
  const unique = [...new Set(ids)];
  if (!unique.length) return;
  const [{ count }] = await rows(
    'SELECT count(*)::int AS count FROM districts d JOIN regions r ON r.id = d.region_id AND r.is_active WHERE d.is_active AND d.id IN (:ids)',
    { ids: unique },
  );
  if (count !== unique.length) throw ApiError.notFound('District not found.');
}

const asList = (v) => (v === undefined || v === null || v === '' ? [] : [].concat(v));

/** Text search terms: letters and digits only (so tsquery syntax cannot be injected), at most 8 words. */
export function searchTerms(q) {
  return (String(q ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((t) => t.length <= 40).slice(0, 8);
}
const tsQuery = (terms) => terms.map((t) => `${t}:*`).join(' & ');

/** Builds the condition for one filter group, or null. `bind` registers a value and returns its placeholder. */
function groupCondition(group, filters, bind) {
  const values = asList(filters[group]);
  switch (group) {
    case 'category': return values.length ? `(c.slug IN (${bind(values)}) OR pc.slug IN (${bind(values)}))` : null;
    case 'subcategory': return values.length ? `(c.parent_id IS NOT NULL AND c.slug IN (${bind(values)}))` : null;
    case 'seller': return values.length ? `s.slug IN (${bind(values)})` : null;
    case 'craft': return values.length ? `cr.slug IN (${bind(values)})` : null;
    case 'region': return values.length ? `r.slug IN (${bind(values)})` : null;
    case 'district': return values.length ? `s.district_id IN (${bind(values)})` : null;
    case 'material': return values.length ? `p.materials && ARRAY[${bind(values.map((m) => m.toLowerCase()))}]::text[]` : null;
    case 'identity': {
      const types = [...new Set(values.map((v) => IDENTITY_TYPES[v]).filter(Boolean))];
      return types.length ? `(${types.map((t) => verifiedClaim(bind(t))).join(' OR ')})` : null;
    }
    case 'inStock': return filters.inStock ? "p.status = 'ACTIVE'" : null;
    case 'price': {
      const parts = [];
      if (typeof filters.minPrice === 'number') parts.push(`p.base_price_minor >= ${bind(filters.minPrice)}`);
      if (typeof filters.maxPrice === 'number') parts.push(`p.base_price_minor <= ${bind(filters.maxPrice)}`);
      return parts.length ? parts.join(' AND ') : null;
    }
    case 'flags': {
      const flags = asList(filters.flags);
      const parts = [];
      if (flags.includes('new')) parts.push("p.published_at >= now() - interval '30 days'");
      if (flags.includes('bestSeller') || flags.includes('featured')) parts.push('p.is_featured');
      return parts.length ? parts.join(' AND ') : null;
    }
    case 'tag': return filters.tag ? `${bind(String(filters.tag).toLowerCase())} = ANY (p.tags)` : null;
    default: return null;
  }
}

const FILTER_GROUPS = ['category', 'subcategory', 'seller', 'craft', 'region', 'district', 'material', 'identity', 'inStock', 'price', 'flags', 'tag'];

/** Collects bind values; an array placeholder expands to a list ('a', 'b'), usable in IN (...) and ARRAY[...]. */
class Binder {
  constructor() {
    this.values = {};
    this.n = 0;
  }
  bind = (value) => {
    const key = `v${(this.n += 1)}`;
    this.values[key] = value;
    return `:${key}`;
  };
}

/** Collection rules are stored filters plus an optional sort; manual collections list their products explicitly. */
async function collectionScope(slug) {
  const collection = await models.Collection.findOne({ where: { slug, isActive: true } });
  if (!collection) throw ApiError.notFound('Collection not found.');
  if (collection.collectionType === 'RULE') return { collection, filters: collection.rule?.filters ?? {}, sort: collection.rule?.sort };
  return { collection, manualId: collection.id, sort: collection.rule?.sort ?? 'manual' };
}

const SORTS = {
  relevance: (rank) => `${rank} DESC, p.is_featured DESC, p.rating_count DESC, p.published_at DESC, p.id`,
  newest: () => 'p.published_at DESC, p.id',
  'price-asc': () => 'p.base_price_minor ASC, p.id',
  'price-desc': () => 'p.base_price_minor DESC, p.id',
  popularity: () => 'p.is_featured DESC, p.featured_rank ASC, p.rating_count DESC, p.rating_average DESC, p.published_at DESC, p.id',
  manual: () => 'cp.sort_order ASC, p.id',
};
const SORT_ALIASES = { price_asc: 'price-asc', price_desc: 'price-desc' };

export const LIST_COLUMNS = `
  p.id, p.slug, p.title, p.short_description, p.base_price_minor, p.compare_at_price_minor, p.currency, p.status, p.made_to_order,
  p.lead_time_days, p.materials, p.colour, p.tags, p.is_featured, p.published_at, p.rating_average, p.rating_count, p.is_handmade,
  c.slug AS category_slug, c.name AS category_name, pc.slug AS parent_slug, pc.name AS parent_name,
  s.id AS seller_id, s.slug AS seller_slug, s.display_name AS seller_name, s.city AS seller_city, s.district AS seller_district, s.state AS seller_state, s.seller_type,
  cr.slug AS craft_slug, cr.name AS craft_name, r.slug AS region_slug, r.name AS region_name,
  (SELECT json_build_object('slug', sd.slug, 'name', sd.name, 'nameHi', sd.name_hi, 'state', json_build_object('slug', sdr.slug, 'name', sdr.name))
     FROM districts sd JOIN regions sdr ON sdr.id = sd.region_id AND sdr.is_active WHERE sd.id = s.district_id AND sd.is_active) AS seller_district_ref,
  (SELECT json_build_object('key', m.object_key, 'small', m.small_key, 'width', m.width, 'height', m.height, 'alt', m.alt_text, 'credit', m.credit, 'licence', m.licence)
     FROM product_media m WHERE m.product_id = p.id ORDER BY m.is_primary DESC, m.sort_order, m.created_at LIMIT 1) AS image,
  (SELECT coalesce(array_agg(pv.provenance_type ORDER BY pv.provenance_type), '{}') FROM product_provenance pv
    WHERE pv.product_id = p.id AND ${BADGE_CLAIM}) AS verified,
  (SELECT json_build_object('available', coalesce(sum(greatest(i.on_hand - i.reserved, 0)), 0),
          'low', coalesce(bool_and(i.allow_backorder OR i.on_hand - i.reserved <= i.low_stock_threshold), false))
     FROM product_variants v JOIN inventory_items i ON i.variant_id = v.id WHERE v.product_id = p.id AND v.is_active) AS stock,
  (SELECT json_build_object('count', count(*), 'defaultId', (array_agg(v.id ORDER BY v.is_default DESC, v.sort_order, v.created_at, v.id))[1])
     FROM product_variants v WHERE v.product_id = p.id AND v.is_active) AS variant_info`;

export function stockStatus(row) {
  if (row.made_to_order) return 'made_to_order';
  if (row.status === 'OUT_OF_STOCK') return 'out_of_stock';
  return row.stock?.low ? 'low_stock' : 'in_stock';
}

export const toImage = (img) =>
  img && { url: mediaUrl(img.key), smallUrl: mediaUrl(img.small ?? img.key), width: img.width, height: img.height, altText: img.alt, credit: img.credit, licence: img.licence };

/** The public list item. Only VERIFIED claims appear in `verifiedClaims`; there is no other provenance field. */
export function toListItem(row) {
  const discount = row.compare_at_price_minor > row.base_price_minor
    ? Math.round(((row.compare_at_price_minor - row.base_price_minor) / row.compare_at_price_minor) * 100) : 0;
  const top = row.parent_slug ? { slug: row.parent_slug, name: row.parent_name } : { slug: row.category_slug, name: row.category_name };
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    shortDescription: row.short_description,
    priceMinor: row.base_price_minor,
    compareAtPriceMinor: row.compare_at_price_minor,
    discountPercent: discount,
    currency: row.currency,
    stockStatus: stockStatus(row),
    madeToOrder: row.made_to_order,
    leadTimeDays: row.lead_time_days,
    category: top,
    subcategory: row.parent_slug ? { slug: row.category_slug, name: row.category_name } : null,
    // districtRef: the seller's linked district from the master (null when not linked); district stays the seller's text.
    seller: { id: row.seller_id, slug: row.seller_slug, displayName: row.seller_name, city: row.seller_city, district: row.seller_district, state: row.seller_state, sellerType: row.seller_type, districtRef: row.seller_district_ref ?? null },
    craft: row.craft_slug ? { slug: row.craft_slug, name: row.craft_name } : null,
    region: row.region_slug ? { slug: row.region_slug, name: row.region_name } : null,
    materials: row.materials,
    colour: row.colour,
    tags: row.tags,
    isFeatured: row.is_featured,
    isNew: Boolean(row.published_at && Date.now() - new Date(row.published_at).getTime() < 30 * 86_400_000),
    publishedAt: row.published_at,
    rating: { average: Number(row.rating_average), count: row.rating_count },
    isHandmade: row.verified.includes('HANDMADE'),
    verifiedClaims: row.verified,
    image: toImage(row.image),
    // Cards add the default variant directly; a product with several variants opens a chooser first.
    variantCount: row.variant_info?.count ?? 0,
    defaultVariantId: row.variant_info?.defaultId ?? null,
  };
}

// ---- Trigram helpers (for "did you mean") ------------------------------------------------------------------------------
const trigrams = (word) => {
  const padded = `  ${word} `;
  const set = new Set();
  for (let i = 0; i < padded.length - 2; i += 1) set.add(padded.slice(i, i + 3));
  return set;
};
export function similarity(a, b) {
  const ta = trigrams(a);
  const tb = trigrams(b);
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared += 1;
  return shared / (ta.size + tb.size - shared);
}
function correctedQuery(terms, texts) {
  const words = [...new Set(texts.join(' ').match(/[\p{L}\p{N}]+/gu) ?? [])];
  let changed = false;
  const fixed = terms.map((term) => {
    if (words.includes(term)) return term;
    let best = { word: term, score: 0.3 };
    for (const word of words) {
      const score = similarity(term, word);
      if (score > best.score) best = { word, score };
    }
    if (best.word !== term) changed = true;
    return best.word;
  });
  return changed ? fixed.join(' ') : null;
}

// ---- Listing ------------------------------------------------------------------------------------------------------------

/**
 * params: q, sort, page, pageSize, collection (slug), scope (fixed filters of the page, e.g. { category } or { seller }),
 * ids, featured, facets (default true), and the user filters (category, subcategory, seller, craft, region, district, material,
 * identity, inStock, minPrice, maxPrice, flags, tag).
 */
export async function searchProducts(params) {
  const { q, page = 1, pageSize = 24, collection: collectionSlug, scope = {}, ids, facets: wantFacets = true, ...userFilters } = params;
  let scopeFilters = { ...scope };
  let collectionSort;
  let manualId = null;
  let collection = null;
  if (collectionSlug) {
    const found = await collectionScope(collectionSlug);
    collection = found.collection;
    scopeFilters = { ...(found.filters ?? {}), ...scope };
    collectionSort = found.sort;
    manualId = found.manualId ?? null;
  }
  // A district filter must name real districts: an unknown or inactive id is a 404, never an empty list.
  const districtIds = [...asList(scopeFilters.district), ...asList(userFilters.district)];
  if (districtIds.length) await assertDistricts(districtIds);
  const terms = searchTerms(q);
  if (q && !terms.length) return emptyResult({ page, pageSize, q, sort: 'relevance' });

  const run = async (mode) => {
    const b = new Binder();
    const scopeParts = [PUBLIC_WHERE];
    let rank = '0';
    if (terms.length && mode === 'text') {
      const tsq = b.bind(tsQuery(terms));
      scopeParts.push(`p.search_vector @@ to_tsquery('english', ${tsq})`);
      rank = `ts_rank_cd(p.search_vector, to_tsquery('english', ${tsq}))`;
    }
    if (terms.length && mode === 'fuzzy') {
      const text = b.bind(terms.join(' '));
      scopeParts.push(`${text} <% p.search_text`);
      rank = `word_similarity(${text}, p.search_text)`;
    }
    if (manualId) scopeParts.push(`cp.collection_id = ${b.bind(manualId)}`);
    if (ids) scopeParts.push(`p.id IN (${b.bind(ids)})`);
    if (params.featured) scopeParts.push('p.is_featured');
    for (const group of FILTER_GROUPS) {
      const cond = groupCondition(group, scopeFilters, b.bind);
      if (cond) scopeParts.push(cond);
    }
    const from = `${PUBLIC_FROM}${manualId ? ' JOIN collection_products cp ON cp.product_id = p.id' : ''}`;
    const userParts = Object.fromEntries(FILTER_GROUPS.map((g) => [g, groupCondition(g, userFilters, b.bind)]).filter(([, c]) => c));
    const where = (except) => [...scopeParts, ...Object.entries(userParts).filter(([g]) => g !== except).map(([, c]) => c)].join(' AND ');

    const requested = SORT_ALIASES[params.sort] ?? params.sort;
    const sort = requested && SORTS[requested] && (requested !== 'manual' || manualId) ? requested
      : collectionSort && SORTS[collectionSort] && (collectionSort !== 'manual' || manualId) ? collectionSort
        : terms.length ? 'relevance' : 'popularity';
    const size = Math.min(Math.max(pageSize, 1), 100);
    const exec = (sql) => rows(sql, b.values);

    // In fuzzy mode the index condition (<%) needs a lower threshold than the 0.6 default; SET LOCAL needs a transaction.
    const query = async (fn) => (mode === 'fuzzy'
      ? sequelize.transaction(async (t) => {
        await sequelize.query('SET LOCAL pg_trgm.word_similarity_threshold = 0.45', { transaction: t });
        return fn((sql) => rows(sql, b.values, t));
      })
      : fn(exec));

    return query(async (sql) => {
      const [{ total }] = await sql(`SELECT count(*)::int AS total ${from} WHERE ${where()}`);
      const pageCount = Math.max(Math.ceil(total / size), 1);
      const current = Math.min(Math.max(page, 1), pageCount);
      const items = await sql(
        `SELECT ${LIST_COLUMNS} ${from} WHERE ${where()} ORDER BY ${SORTS[sort](rank)} LIMIT ${size} OFFSET ${(current - 1) * size}`,
      );
      let facetData = null;
      if (wantFacets) facetData = await buildFacets(sql, from, where, scopeParts.join(' AND '));
      return { items, total, page: current, pageSize: size, pageCount, sort, facets: facetData };
    });
  };

  let result = await run('text');
  let didYouMean = null;
  let matchedBy = terms.length ? 'text' : 'none';
  if (terms.length && result.total === 0) {
    const fuzzy = await run('fuzzy');
    if (fuzzy.total > 0) {
      result = fuzzy;
      matchedBy = 'fuzzy';
      didYouMean = correctedQuery(terms, fuzzy.items.map((i) => `${i.title} ${i.craft_name ?? ''} ${i.category_name}`.toLowerCase()));
    }
  }
  return {
    items: result.items.map(toListItem),
    total: result.total,
    page: result.page,
    pageSize: result.pageSize,
    pageCount: result.pageCount,
    sort: result.sort,
    query: q ?? '',
    matchedBy,
    didYouMean,
    facets: result.facets,
    collection: collection && { slug: collection.slug, title: collection.title },
  };
}

function emptyResult({ page, pageSize, q, sort }) {
  return {
    items: [], total: 0, page, pageSize, pageCount: 1, sort, query: q ?? '', matchedBy: 'none', didYouMean: null,
    facets: { categories: [], sellers: [], crafts: [], regions: [], materials: [], identity: [], availability: { inStock: 0, all: 0 }, price: { min: 0, max: 0 } },
    collection: null,
  };
}

async function buildFacets(sql, from, where, scopeOnly) {
  const group = (select, groupBy, except, extraWhere = '') =>
    sql(`SELECT ${select}, count(DISTINCT p.id)::int AS count ${from} WHERE ${where(except)} ${extraWhere} GROUP BY ${groupBy} ORDER BY count DESC, 2 LIMIT 100`);
  const [categories, sellers, crafts, regions, materials, [identity], [availability], [price]] = await Promise.all([
    group('coalesce(pc.slug, c.slug) AS value, coalesce(pc.name, c.name) AS label', 'coalesce(pc.slug, c.slug), coalesce(pc.name, c.name)', 'category'),
    group('s.slug AS value, s.display_name AS label', 's.slug, s.display_name', 'seller'),
    group('cr.slug AS value, cr.name AS label', 'cr.slug, cr.name', 'craft', 'AND cr.id IS NOT NULL'),
    group('r.slug AS value, r.name AS label', 'r.slug, r.name', 'region', 'AND r.id IS NOT NULL'),
    sql(`SELECT m AS value, initcap(m) AS label, count(DISTINCT p.id)::int AS count ${from} CROSS JOIN LATERAL unnest(p.materials) AS m
          WHERE ${where('material')} GROUP BY m ORDER BY count DESC, m LIMIT 100`),
    sql(`SELECT ${['HANDMADE', 'ODOP', 'GI', 'SHG'].map((t) => `count(DISTINCT p.id) FILTER (WHERE ${verifiedClaim(`'${t}'`)})::int AS "${t}"`).join(', ')}
          ${from} WHERE ${where('identity')}`),
    sql(`SELECT count(DISTINCT p.id) FILTER (WHERE p.status = 'ACTIVE')::int AS "inStock", count(DISTINCT p.id)::int AS "all" ${from} WHERE ${where('inStock')}`),
    sql(`SELECT coalesce(min(p.base_price_minor), 0)::int AS min, coalesce(max(p.base_price_minor), 0)::int AS max ${from} WHERE ${scopeOnly}`),
  ]);
  return {
    categories,
    sellers,
    crafts,
    regions,
    materials,
    identity: [
      { value: 'handmade', label: 'Handmade', count: identity.HANDMADE },
      { value: 'odop', label: 'ODOP', count: identity.ODOP },
      { value: 'gi', label: 'GI Tag', count: identity.GI },
      { value: 'shg', label: 'SHG Products', count: identity.SHG },
    ],
    availability,
    price,
  };
}

// ---- Suggestions (search box) -------------------------------------------------------------------------------------------

export async function suggestions(q) {
  const terms = searchTerms(q);
  if (!terms.length) return { products: [], categories: [], crafts: [], sellers: [] };
  const like = `%${terms.join(' ').replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const [products, categories, crafts, sellers] = await Promise.all([
    rows(
      `SELECT ${LIST_COLUMNS} ${PUBLIC_FROM}
        WHERE ${PUBLIC_WHERE} AND (p.search_vector @@ to_tsquery('english', :tsq) OR :text <% p.search_text)
        ORDER BY ts_rank_cd(p.search_vector, to_tsquery('english', :tsq)) DESC, word_similarity(:text, p.search_text) DESC, p.id LIMIT 6`,
      { tsq: tsQuery(terms), text: terms.join(' ') },
    ),
    rows('SELECT slug, name, parent_id IS NOT NULL AS is_sub FROM categories WHERE is_active AND name ILIKE :like ORDER BY parent_id NULLS FIRST, sort_order, name LIMIT 4', { like }),
    rows('SELECT slug, name FROM crafts WHERE is_active AND name ILIKE :like ORDER BY sort_order, name LIMIT 4', { like }),
    rows("SELECT slug, display_name AS name FROM sellers WHERE status = 'ACTIVE' AND display_name ILIKE :like ORDER BY display_name LIMIT 4", { like }),
  ]);
  return {
    products: products.map(toListItem).map((p) => ({ id: p.id, slug: p.slug, title: p.title, priceMinor: p.priceMinor, image: p.image, category: p.category })),
    categories,
    crafts,
    sellers,
  };
}
