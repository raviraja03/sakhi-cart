import { Op, literal } from 'sequelize';
import { env } from '../../config/env.js';
import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { toLimitOffset } from '../../utils/pagination.js';

const mediaUrl = (key) => (key && env.mediaBaseUrl ? `${env.mediaBaseUrl}/${key}` : null);

const toMedia = (m) => ({
  id: m.id,
  type: m.mediaType,
  url: mediaUrl(m.objectKey),
  altText: m.altText,
  width: m.width,
  height: m.height,
  credit: m.credit,
  licence: m.licence,
  isPrimary: m.isPrimary,
});

const toSellerSummary = (s) => ({
  id: s.id,
  slug: s.slug,
  displayName: s.displayName,
  sellerType: s.sellerType,
  state: s.state,
  city: s.city,
});

const toListItem = (p, primaryMedia) => ({
  id: p.id,
  slug: p.slug,
  title: p.title,
  shortDescription: p.shortDescription,
  priceMinor: p.basePriceMinor,
  compareAtPriceMinor: p.compareAtPriceMinor,
  currency: p.currency,
  isHandmade: p.isHandmade,
  ratingAverage: Number(p.ratingAverage),
  ratingCount: p.ratingCount,
  seller: p.seller ? toSellerSummary(p.seller) : undefined,
  image: primaryMedia ? toMedia(primaryMedia) : null,
});

async function categoryIdsFor(slug) {
  const category = await models.Category.findOne({ where: { slug, isActive: true }, attributes: ['id'] });
  if (!category) return [];
  const children = await models.Category.findAll({ where: { parentId: category.id, isActive: true }, attributes: ['id'] });
  return [category.id, ...children.map((c) => c.id)];
}

/** Public catalogue listing: only ACTIVE products from ACTIVE sellers are ever returned (TRD 9.2). */
export async function listProducts(query) {
  const where = { status: 'ACTIVE' };
  const sellerWhere = { status: 'ACTIVE' };

  if (query.category) {
    const ids = await categoryIdsFor(query.category);
    if (!ids.length) return { items: [], total: 0 };
    where.categoryId = { [Op.in]: ids };
  }
  if (query.seller) sellerWhere.slug = query.seller;
  if (query.handmade !== undefined) where.isHandmade = query.handmade;
  if (query.minPrice !== undefined || query.maxPrice !== undefined) {
    where.basePriceMinor = {
      ...(query.minPrice !== undefined ? { [Op.gte]: query.minPrice } : {}),
      ...(query.maxPrice !== undefined ? { [Op.lte]: query.maxPrice } : {}),
    };
  }
  if (query.q) {
    // sequelize.escape quotes the value; the search term is never concatenated unescaped.
    where[Op.and] = [literal(`"Product"."search_vector" @@ plainto_tsquery('simple', ${sequelize.escape(query.q)})`)];
  }

  const order = {
    newest: [['publishedAt', 'DESC'], ['id', 'ASC']],
    price_asc: [['basePriceMinor', 'ASC'], ['id', 'ASC']],
    price_desc: [['basePriceMinor', 'DESC'], ['id', 'ASC']],
  }[query.sort];

  const { rows, count } = await models.Product.findAndCountAll({
    where,
    include: [{ model: models.Seller, as: 'seller', where: sellerWhere, required: true }],
    order,
    ...toLimitOffset(query),
  });

  const media = rows.length
    ? await models.ProductMedia.findAll({ where: { productId: rows.map((r) => r.id), isPrimary: true } })
    : [];
  const byProduct = new Map(media.map((m) => [m.productId, m]));
  return { items: rows.map((p) => toListItem(p, byProduct.get(p.id))), total: count };
}

export async function getProductBySlug(slug) {
  const product = await models.Product.findOne({
    where: { slug, status: 'ACTIVE' },
    include: [
      { model: models.Seller, as: 'seller', where: { status: 'ACTIVE' }, required: true },
      { model: models.Category, as: 'category' },
      { model: models.Craft, as: 'craft' },
      { model: models.Region, as: 'region' },
      { model: models.ProductMedia, as: 'productMedia', separate: true, order: [['sortOrder', 'ASC']] },
      { model: models.ProductProvenance, as: 'productProvenance', separate: true },
      {
        model: models.ProductVariant,
        as: 'productVariants',
        where: { isActive: true },
        required: false,
        include: [{ model: models.InventoryItem, as: 'inventoryItem' }],
      },
    ],
    order: [[{ model: models.ProductVariant, as: 'productVariants' }, 'sortOrder', 'ASC']],
  });
  if (!product) throw ApiError.notFound('Product not found.');

  return {
    ...toListItem(product, product.productMedia.find((m) => m.isPrimary)),
    description: product.description,
    category: product.category && { id: product.category.id, slug: product.category.slug, name: product.category.name },
    craft: product.craft && { slug: product.craft.slug, name: product.craft.name },
    region: product.region && { slug: product.region.slug, name: product.region.name },
    materials: product.materials,
    colour: product.colour,
    careInstructions: product.careInstructions,
    originState: product.originState,
    dimensions: product.dimensions,
    weightGrams: product.weightGrams,
    // Only claims an administrator has verified are exposed as provenance. A seller's own tick-box is `isHandmade`.
    verifiedProvenance: product.productProvenance
      .filter((p) => p.verificationStatus === 'VERIFIED')
      .map((p) => ({ type: p.provenanceType, referenceCode: p.referenceCode })),
    media: product.productMedia.map(toMedia),
    variants: product.productVariants.map((v) => {
      const stock = v.inventoryItem;
      const available = stock ? stock.onHand - stock.reserved : 0;
      return {
        id: v.id,
        sku: v.sku,
        title: v.title,
        options: v.optionValues,
        priceMinor: v.priceMinor,
        compareAtPriceMinor: v.compareAtPriceMinor,
        inStock: stock ? available > 0 || stock.allowBackorder : false,
        lowStock: stock ? available > 0 && available <= stock.lowStockThreshold : false,
      };
    }),
  };
}
