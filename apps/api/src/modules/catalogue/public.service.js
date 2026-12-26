import { models } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { CLAIM_LABELS } from './rules.js';
import { LIST_COLUMNS, PUBLIC_FROM, PUBLIC_WHERE, searchProducts, toImage, toListItem } from './search.service.js';
import { badgeActive, rows } from './shared.js';

/** Public catalogue reads used by the storefront. Only products on the storefront (ACTIVE / OUT_OF_STOCK, active seller). */

const MAX_QUANTITY = 10; // per line on the storefront; the exact stock count is never published

export async function getProductBySlug(slug) {
  const [row] = await rows(`SELECT ${LIST_COLUMNS}, p.description, p.care_instructions, p.dimensions, p.weight_grams, p.origin_state,
                                   cr.description AS craft_description, s.short_bio AS seller_bio, s.story AS seller_story
                              ${PUBLIC_FROM} WHERE ${PUBLIC_WHERE} AND p.slug = :slug`, { slug });
  if (!row) throw ApiError.notFound('Product not found.');

  const [media, variants, claims] = await Promise.all([
    models.ProductMedia.findAll({ where: { productId: row.id }, order: [['isPrimary', 'DESC'], ['sortOrder', 'ASC'], ['createdAt', 'ASC']] }),
    models.ProductVariant.findAll({ where: { productId: row.id, isActive: true }, include: [{ model: models.InventoryItem, as: 'inventoryItem' }], order: [['sortOrder', 'ASC'], ['createdAt', 'ASC']] }),
    models.ProductProvenance.findAll({ where: { productId: row.id, verificationStatus: 'VERIFIED' }, include: [{ model: models.Region, as: 'originRegion' }], order: [['provenanceType', 'ASC']] }),
  ]);

  // Option groups ("Size: S, M, L") in the order the seller listed the variants.
  const groups = new Map();
  for (const v of variants) {
    for (const [name, value] of Object.entries(v.optionValues ?? {})) {
      if (!groups.has(name)) groups.set(name, []);
      if (!groups.get(name).includes(value)) groups.get(name).push(value);
    }
  }

  return {
    ...toListItem(row),
    description: row.description,
    careInstructions: row.care_instructions,
    dimensions: row.dimensions,
    weightGrams: row.weight_grams,
    originState: row.origin_state,
    craft: row.craft_slug ? { slug: row.craft_slug, name: row.craft_name, description: row.craft_description } : null,
    sellerStory: row.seller_bio ?? null,
    media: media.map((m) => toImage({ key: m.objectKey, small: m.smallKey, width: m.width, height: m.height, alt: m.altText, credit: m.credit, licence: m.licence })),
    optionGroups: [...groups].map(([name, values]) => ({ name, values })),
    variants: variants.map((v) => {
      const stock = v.inventoryItem;
      const available = stock ? stock.onHand - stock.reserved : 0;
      const backorder = Boolean(stock?.allowBackorder);
      return {
        id: v.id,
        sku: v.sku,
        title: v.title,
        options: v.optionValues,
        priceMinor: v.priceMinor,
        compareAtPriceMinor: v.compareAtPriceMinor,
        inStock: stock ? available > 0 || backorder : false,
        lowStock: stock ? !backorder && available > 0 && available <= stock.lowStockThreshold : false,
        maxQuantity: backorder ? MAX_QUANTITY : Math.max(Math.min(available, MAX_QUANTITY), 0),
      };
    }),
    // Only claims a platform reviewer verified. Unverified and rejected claims are never published.
    // A verified claim past its validity date is not published either. For GI, the verified GI name, the origin and the
    // dates are public; the proprietor and authorised-user details and every document stay private.
    verifiedProvenance: claims.filter(badgeActive).map((c) => ({
      type: c.provenanceType,
      label: CLAIM_LABELS[c.provenanceType],
      referenceCode: c.referenceCode,
      ...(c.provenanceType === 'GI' && {
        gi: {
          name: c.giName ?? null,
          originPlace: c.originPlace ?? null,
          originRegion: c.originRegion ? { slug: c.originRegion.slug, name: c.originRegion.name } : null,
          verifiedAt: c.verifiedAt,
          validUntil: c.validUntil ?? null,
        },
      }),
    })),
  };
}

export async function relatedProducts(slug, limit = 8) {
  const [product] = await rows(`SELECT p.id, p.category_id, c.parent_id, p.craft_id, p.seller_id ${PUBLIC_FROM} WHERE ${PUBLIC_WHERE} AND p.slug = :slug`, { slug });
  if (!product) throw ApiError.notFound('Product not found.');
  const related = await rows(
    `SELECT ${LIST_COLUMNS} ${PUBLIC_FROM}
      WHERE ${PUBLIC_WHERE} AND p.id <> :id
        AND (p.category_id = :categoryId OR c.parent_id = coalesce(CAST(:parentId AS uuid), CAST(:categoryId AS uuid)) OR p.craft_id = :craftId OR p.seller_id = :sellerId)
      ORDER BY (CASE WHEN p.category_id = :categoryId THEN 3 WHEN c.parent_id = coalesce(CAST(:parentId AS uuid), CAST(:categoryId AS uuid)) THEN 2 ELSE 0 END
              + CASE WHEN p.craft_id = :craftId THEN 2 ELSE 0 END + CASE WHEN p.seller_id = :sellerId THEN 1 ELSE 0 END) DESC,
               (p.status = 'ACTIVE') DESC, p.is_featured DESC, p.rating_count DESC, p.id
      LIMIT :limit`,
    { id: product.id, categoryId: product.category_id, parentId: product.parent_id, craftId: product.craft_id, sellerId: product.seller_id, limit },
  );
  return related.map(toListItem);
}

/** Products by id, in the order asked (recently viewed, wishlist). Unknown or unlisted ids are skipped. */
export async function productsByIds(ids) {
  if (!ids.length) return [];
  const found = await rows(`SELECT ${LIST_COLUMNS} ${PUBLIC_FROM} WHERE ${PUBLIC_WHERE} AND p.id IN (:ids)`, { ids });
  const byId = new Map(found.map((r) => [r.id, toListItem(r)]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

// ---- Taxonomy --------------------------------------------------------------------------------------------------------

/** Per-category public product counts and a representative photo (the most popular product's). */
async function categoryStats() {
  const stats = await rows(
    `SELECT c.id, c.parent_id, count(p.id)::int AS product_count,
            (SELECT json_build_object('key', m.object_key, 'small', m.small_key, 'width', m.width, 'height', m.height, 'alt', m.alt_text)
               FROM products p2 JOIN categories c2 ON c2.id = p2.category_id JOIN sellers s2 ON s2.id = p2.seller_id AND s2.status = 'ACTIVE'
               JOIN product_media m ON m.product_id = p2.id
              WHERE (c2.id = c.id OR c2.parent_id = c.id) AND p2.status IN ('ACTIVE','OUT_OF_STOCK')
              ORDER BY p2.is_featured DESC, p2.rating_count DESC, m.is_primary DESC, m.sort_order LIMIT 1) AS image
       FROM categories c
       LEFT JOIN categories child ON child.parent_id = c.id
       LEFT JOIN products p ON (p.category_id = c.id OR p.category_id = child.id) AND p.status IN ('ACTIVE','OUT_OF_STOCK')
            AND EXISTS (SELECT 1 FROM sellers s WHERE s.id = p.seller_id AND s.status = 'ACTIVE')
      WHERE c.is_active
      GROUP BY c.id, c.parent_id`,
  );
  return new Map(stats.map((s) => [s.id, s]));
}

const toCategory = (c, stats) => ({
  id: c.id,
  slug: c.slug,
  name: c.name,
  description: c.description,
  productCount: stats.get(c.id)?.product_count ?? 0,
  // An image an administrator uploaded wins; otherwise the most popular product's photo.
  image: c.imageKey ? toImage({ key: c.imageKey, small: c.imageKey.replace(/\.webp$/, '-sm.webp'), alt: c.name }) : toImage(stats.get(c.id)?.image ?? null),
});

export async function listCategories() {
  const [categories, stats] = await Promise.all([
    models.Category.findAll({ where: { isActive: true }, order: [['sortOrder', 'ASC'], ['name', 'ASC']] }),
    categoryStats(),
  ]);
  return categories
    .filter((c) => !c.parentId)
    .map((c) => ({ ...toCategory(c, stats), children: categories.filter((s) => s.parentId === c.id).map((s) => toCategory(s, stats)) }));
}

export async function getCategory(slug) {
  const category = (await listCategories()).find((c) => c.slug === slug);
  if (!category) throw ApiError.notFound('Category not found.');
  return category;
}

export async function listCollections({ homepage } = {}) {
  const collections = await models.Collection.findAll({
    where: { isActive: true, ...(homepage && { showOnHomepage: true }) },
    order: homepage ? [['homepageRank', 'ASC'], ['title', 'ASC']] : [['sortOrder', 'ASC'], ['title', 'ASC']],
  });
  return Promise.all(
    collections.map(async (c) => {
      const first = await searchProducts({ collection: c.slug, page: 1, pageSize: 1, facets: false });
      return {
        id: c.id, slug: c.slug, title: c.title, description: c.description, type: c.collectionType, showOnHomepage: c.showOnHomepage,
        productCount: first.total, image: first.items[0]?.image ?? null,
      };
    }),
  );
}

export async function getCollection(slug) {
  const collection = (await listCollections()).find((c) => c.slug === slug);
  if (!collection) throw ApiError.notFound('Collection not found.');
  return collection;
}

const REGION_STATS = `
  SELECT r.id, r.slug, r.name, r.description, r.region_type, r.sort_order,
         count(DISTINCT p.id)::int AS product_count,
         (SELECT count(*)::int FROM sellers s2 WHERE s2.region_id = r.id AND s2.status = 'ACTIVE') AS seller_count,
         coalesce(json_agg(DISTINCT jsonb_build_object('slug', cr.slug, 'name', cr.name)) FILTER (WHERE cr.id IS NOT NULL), '[]') AS crafts,
         (SELECT json_build_object('key', m.object_key, 'small', m.small_key, 'width', m.width, 'height', m.height, 'alt', m.alt_text)
            FROM products p3 JOIN sellers s3 ON s3.id = p3.seller_id AND s3.status = 'ACTIVE' JOIN product_media m ON m.product_id = p3.id
           WHERE p3.region_id = r.id AND p3.status IN ('ACTIVE','OUT_OF_STOCK')
           ORDER BY p3.is_featured DESC, p3.rating_count DESC, m.is_primary DESC, m.sort_order LIMIT 1) AS image
    FROM regions r
    LEFT JOIN products p ON p.region_id = r.id AND p.status IN ('ACTIVE','OUT_OF_STOCK')
         AND EXISTS (SELECT 1 FROM sellers s WHERE s.id = p.seller_id AND s.status = 'ACTIVE')
    LEFT JOIN crafts cr ON cr.id = p.craft_id
   WHERE r.is_active`;

const toRegion = (r) => ({
  id: r.id, slug: r.slug, name: r.name, description: r.description, type: r.region_type, productCount: r.product_count,
  sellerCount: r.seller_count, crafts: r.crafts, image: toImage(r.image),
});

/** Regions that have products on the storefront, busiest first. */
export async function listRegions() {
  const regions = await rows(`${REGION_STATS} GROUP BY r.id HAVING count(DISTINCT p.id) > 0 ORDER BY product_count DESC, r.sort_order, r.name`);
  return regions.map(toRegion);
}

export async function getRegion(slug) {
  const [region] = await rows(`${REGION_STATS} AND r.slug = :slug GROUP BY r.id`, { slug });
  if (!region) throw ApiError.notFound('Region not found.');
  return { ...toRegion(region), sellers: await listSellers({ region: slug }) };
}

export async function listCrafts() {
  const crafts = await rows(
    // Outer aliases k / home: PUBLIC_FROM already uses cr and r inside the count subquery.
    `SELECT k.id, k.slug, k.name, k.description, home.slug AS region_slug, home.name AS region_name,
            (SELECT count(*)::int ${PUBLIC_FROM} WHERE ${PUBLIC_WHERE} AND p.craft_id = k.id) AS product_count
       FROM crafts k LEFT JOIN regions home ON home.id = k.primary_region_id
      WHERE k.is_active ORDER BY k.sort_order, k.name`,
  );
  return crafts.map((c) => ({ id: c.id, slug: c.slug, name: c.name, description: c.description, region: c.region_slug ? { slug: c.region_slug, name: c.region_name } : null, productCount: c.product_count }));
}

export async function getCraft(slug) {
  const craft = (await listCrafts()).find((c) => c.slug === slug);
  if (!craft) throw ApiError.notFound('Craft not found.');
  return { ...craft, sellers: await listSellers({ craft: slug }) };
}

// ---- Sellers (public profiles) --------------------------------------------------------------------------------------

const SELLER_TYPES = { shg: 'SHG', artisan: 'ARTISAN', 'home-entrepreneur': 'HOME_ENTREPRENEUR', cooperative: 'COOPERATIVE', other: 'OTHER' };

/** Approved, active sellers with what they sell. Only public profile fields; never contact details or documents. */
export async function listSellers({ region, craft, groupType, limit, slug } = {}) {
  const where = ["s.status = 'ACTIVE'"];
  const replacements = {};
  if (slug) { where.push('s.slug = :slug'); replacements.slug = slug; }
  if (region) { where.push('r.slug = :region'); replacements.region = region; }
  if (groupType) { where.push('s.seller_type = :type'); replacements.type = SELLER_TYPES[groupType] ?? groupType; }
  if (craft) { where.push(`EXISTS (SELECT 1 FROM products pc JOIN crafts c2 ON c2.id = pc.craft_id WHERE pc.seller_id = s.id AND c2.slug = :craft AND pc.status IN ('ACTIVE','OUT_OF_STOCK'))`); replacements.craft = craft; }
  const sellers = await rows(
    `SELECT s.id, s.slug, s.display_name, s.seller_type, s.short_bio, s.story, s.city, s.district, s.state, s.member_count,
            s.logo_key, s.cover_key,
            r.slug AS region_slug, r.name AS region_name,
            (SELECT count(*)::int FROM products p WHERE p.seller_id = s.id AND p.status IN ('ACTIVE','OUT_OF_STOCK')) AS product_count,
            (SELECT coalesce(json_agg(DISTINCT jsonb_build_object('slug', cr.slug, 'name', cr.name)) FILTER (WHERE cr.id IS NOT NULL), '[]')
               FROM products p JOIN crafts cr ON cr.id = p.craft_id WHERE p.seller_id = s.id AND p.status IN ('ACTIVE','OUT_OF_STOCK')) AS crafts,
            (SELECT coalesce(json_agg(DISTINCT jsonb_build_object('slug', coalesce(pc.slug, c.slug), 'name', coalesce(pc.name, c.name))), '[]')
               FROM products p JOIN categories c ON c.id = p.category_id LEFT JOIN categories pc ON pc.id = c.parent_id
              WHERE p.seller_id = s.id AND p.status IN ('ACTIVE','OUT_OF_STOCK')) AS categories,
            (SELECT json_build_object('key', m.object_key, 'small', m.small_key, 'width', m.width, 'height', m.height, 'alt', m.alt_text)
               FROM products p JOIN product_media m ON m.product_id = p.id WHERE p.seller_id = s.id AND p.status IN ('ACTIVE','OUT_OF_STOCK')
              ORDER BY p.is_featured DESC, p.rating_count DESC, m.is_primary DESC, m.sort_order LIMIT 1) AS cover
       FROM sellers s LEFT JOIN regions r ON r.id = s.region_id
      WHERE ${where.join(' AND ')}
      ORDER BY product_count DESC, s.display_name
      ${limit ? 'LIMIT :limit' : ''}`,
    { ...replacements, limit },
  );
  return sellers.map(toSeller);
}

const toSeller = (s) => ({
  id: s.id,
  slug: s.slug,
  displayName: s.display_name,
  sellerType: s.seller_type,
  shortBio: s.short_bio,
  story: s.story,
  city: s.city,
  district: s.district,
  state: s.state,
  memberCount: s.member_count,
  region: s.region_slug ? { slug: s.region_slug, name: s.region_name } : null,
  productCount: s.product_count,
  crafts: s.crafts,
  categories: s.categories,
  // The seller's own cover picture when they have uploaded one, otherwise their best product photograph.
  coverImage: s.cover_key ? toImage({ key: s.cover_key, small: s.cover_key.replace(/\.webp$/, '-sm.webp'), alt: s.display_name }) : toImage(s.cover),
  coverIsOwn: Boolean(s.cover_key),
  logoImage: s.logo_key ? toImage({ key: s.logo_key, small: s.logo_key.replace(/\.webp$/, '-sm.webp'), alt: s.display_name }) : null,
});

export async function getSeller(slug) {
  const [seller] = await listSellers({ slug });
  if (!seller) throw ApiError.notFound('Seller not found.');
  return seller;
}

// ---- Figures and credits ---------------------------------------------------------------------------------------------

/** Live counts for the homepage impact strip: only what is on the storefront right now. Nothing is estimated. */
export async function storefrontStats() {
  const [row] = await rows(
    `SELECT count(DISTINCT p.seller_id)::int AS sellers, count(DISTINCT p.id)::int AS products,
            count(DISTINCT coalesce(s.region_id, p.region_id))::int AS states, count(DISTINCT p.craft_id)::int AS crafts
       ${PUBLIC_FROM} WHERE ${PUBLIC_WHERE}`,
  );
  return row;
}

/** Credits for product photographs that carry one (openly licensed pictures need attribution), with their products. */
export async function imageCredits() {
  const list = await rows(
    `SELECT m.object_key, m.small_key, m.width, m.height, m.alt_text, m.credit, m.licence, p.id AS product_id, p.slug, p.title
       FROM product_media m JOIN products p ON p.id = m.product_id
       JOIN sellers s ON s.id = p.seller_id AND s.status = 'ACTIVE'
       JOIN categories c ON c.id = p.category_id AND c.is_active
       LEFT JOIN categories pc ON pc.id = c.parent_id
      WHERE ${PUBLIC_WHERE} AND m.credit IS NOT NULL
      ORDER BY m.credit, p.title`,
  );
  return list.map((r) => ({
    image: toImage({ key: r.object_key, small: r.small_key, width: r.width, height: r.height, alt: r.alt_text }),
    credit: r.credit,
    licence: r.licence,
    product: { id: r.product_id, slug: r.slug, title: r.title },
  }));
}
