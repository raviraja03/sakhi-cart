import { randomBytes } from 'node:crypto';
import { QueryTypes, UniqueConstraintError } from 'sequelize';
import { mediaUrl } from '../../integrations/mediaStore.js';
import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { slugify } from '../auth/normalize.js';
import { CLAIM_LABELS, LIVE_STATUSES, REVIEW_FLOW_TYPES, giChecklist, submissionChecklist, todayIST } from './rules.js';

export const rows = (sql, replacements, transaction) => sequelize.query(sql, { replacements, transaction, type: QueryTypes.SELECT });

/** A URL-safe slug that is unique in `model`. Products keep their slug for life so links never break. */
export async function uniqueSlug(model, text, transaction) {
  const base = slugify(text).slice(0, 70) || 'item';
  if (!(await model.count({ where: { slug: base }, transaction }))) return base;
  for (let i = 0; i < 5; i += 1) {
    const candidate = `${base}-${randomBytes(3).toString('hex')}`;
    if (!(await model.count({ where: { slug: candidate }, transaction }))) return candidate;
  }
  throw ApiError.conflict('Could not create a unique web address. Please change the title slightly.');
}

export const generateSku = () => `SC-${Date.now().toString(36).toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`;

/** Maps duplicate SKUs (case-insensitive unique index) to a clear field error. */
export async function withSkuCheck(fn) {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof UniqueConstraintError && error.parent?.constraint === 'product_variants_sku_unique') {
      throw ApiError.validation({ sku: 'This SKU is already used. SKUs must be unique across the marketplace.' });
    }
    throw error;
  }
}

export async function addHistory(productId, entry, { transaction, userId }) {
  await models.ProductStatusHistory.create({ productId, actorUserId: userId ?? null, ...entry }, { transaction });
}

/** Moves a product to `to`, recording the change. The database may pick OUT_OF_STOCK instead of ACTIVE. */
export async function changeStatus(product, to, { transaction, userId, note = null, visibleToSeller = true, extra = {} }) {
  const from = product.status;
  await product.update({ status: to, ...extra }, { transaction });
  await product.reload({ transaction, attributes: ['id', 'status', 'basePriceMinor', 'compareAtPriceMinor'] });
  await addHistory(product.id, { kind: 'STATUS', fromStatus: from, toStatus: product.status, note, visibleToSeller }, { transaction, userId });
  return product;
}

/** A content edit to a live product sends it back to review (off sale). Returns true when that happened. */
export async function sendBackToReview(product, reason, { transaction, userId }) {
  if (!LIVE_STATUSES.includes(product.status)) return false;
  await changeStatus(product, 'PENDING_REVIEW', { transaction, userId, note: reason, extra: { submittedAt: new Date() } });
  return true;
}

export async function loadCategoryRefs({ categoryId, craftId, regionId }, transaction) {
  const fields = {};
  if (categoryId) {
    const category = await models.Category.findByPk(categoryId, { transaction });
    if (!category || !category.isActive) fields.categoryId = 'Choose an active category.';
  }
  if (craftId) {
    const craft = await models.Craft.findByPk(craftId, { transaction });
    if (!craft || !craft.isActive) fields.craftId = 'Choose an active craft.';
  }
  let region = null;
  if (regionId) {
    region = await models.Region.findByPk(regionId, { transaction });
    if (!region || !region.isActive) fields.regionId = 'Choose an active region or state.';
  }
  if (Object.keys(fields).length) throw ApiError.validation(fields);
  return { region };
}

// ---- Views ----------------------------------------------------------------------------------------------------------

export const toMedia = (m) => ({
  id: m.id,
  url: mediaUrl(m.objectKey),
  smallUrl: mediaUrl(m.smallKey ?? m.objectKey),
  width: m.width,
  height: m.height,
  altText: m.altText,
  credit: m.credit,
  licence: m.licence,
  isPrimary: m.isPrimary,
  sortOrder: m.sortOrder,
});

export const toVariant = (v) => {
  const stock = v.inventoryItem;
  const available = stock ? stock.onHand - stock.reserved : 0;
  return {
    id: v.id,
    sku: v.sku,
    title: v.title,
    options: v.optionValues,
    priceMinor: v.priceMinor,
    compareAtPriceMinor: v.compareAtPriceMinor,
    weightGrams: v.weightGrams,
    isActive: v.isActive,
    isDefault: v.isDefault,
    sortOrder: v.sortOrder,
    stock: stock
      ? { onHand: stock.onHand, reserved: stock.reserved, available, lowStockThreshold: stock.lowStockThreshold, lowStock: !stock.allowBackorder && available <= stock.lowStockThreshold }
      : null,
  };
};

export const toEvidence = (e) => ({ id: e.id, filename: e.originalFilename, mimeType: e.mimeType, sizeBytes: e.sizeBytes, uploadedAt: e.createdAt });

/** A GI claim's public details: its GI name and its origin (a place or a state). Claims approved before 0023 lack them. */
export const giDetailsComplete = (c) => Boolean(c.giName?.trim()) && Boolean(c.originPlace?.trim() || c.originRegionId);

/**
 * A verified claim shows a badge until its valid_until date (inclusive), if it has one. A GI claim also needs complete
 * GI details. Same rule as BADGE_CLAIM in search.service.js.
 */
export const badgeActive = (c) => c.verificationStatus === 'VERIFIED' && (!c.validUntil || c.validUntil >= todayIST())
  && (c.provenanceType !== 'GI' || giDetailsComplete(c));

export const toClaim = (c) => ({
  id: c.id,
  type: c.provenanceType,
  label: CLAIM_LABELS[c.provenanceType],
  claimText: c.claimText,
  referenceCode: c.referenceCode,
  status: c.verificationStatus,
  reviewNote: c.reviewNote,
  submittedAt: c.submittedAt,
  reviewedAt: c.reviewedAt,
  verifiedAt: c.verifiedAt,
  onboardingDocumentId: c.evidenceDocumentId,
  evidence: (c.provenanceEvidence ?? []).filter((e) => !e.deletedAt).map(toEvidence),
  // GI tag verification (Phase 5). Null on other claim types.
  giName: c.giName ?? null,
  giProprietor: c.giProprietor ?? null,
  giAuthorisedUser: c.giAuthorisedUser ?? null,
  giAuthorisedUserNumber: c.giAuthorisedUserNumber ?? null,
  originPlace: c.originPlace ?? null,
  originRegionId: c.originRegionId ?? null,
  validUntil: c.validUntil ?? null,
  reviewFlow: REVIEW_FLOW_TYPES.includes(c.provenanceType),
  badgeActive: badgeActive(c),
  checklist: REVIEW_FLOW_TYPES.includes(c.provenanceType) ? giChecklist(c, (c.provenanceEvidence ?? []).filter((e) => !e.deletedAt).length) : null,
});

const toHistory = (h) => ({
  id: h.id, kind: h.kind, fromStatus: h.fromStatus, toStatus: h.toStatus, claimType: h.provenanceType, note: h.note,
  internal: !h.visibleToSeller, by: h.actorUser?.fullName ?? null, at: h.createdAt,
});

export const PRODUCT_INCLUDES = [
  { model: models.Category, as: 'category', include: [{ model: models.Category, as: 'parent' }] },
  { model: models.Craft, as: 'craft' },
  { model: models.Region, as: 'region' },
  { model: models.Seller, as: 'seller' },
  { model: models.ProductMedia, as: 'productMedia', separate: true, order: [['sortOrder', 'ASC'], ['createdAt', 'ASC']] },
  { model: models.ProductVariant, as: 'productVariants', separate: true, order: [['sortOrder', 'ASC'], ['createdAt', 'ASC']], include: [{ model: models.InventoryItem, as: 'inventoryItem' }] },
  { model: models.ProductProvenance, as: 'productProvenance', separate: true, include: [{ model: models.ProvenanceEvidence, as: 'provenanceEvidence' }] },
];

/** Full product as the seller (or, with internal history, a moderator) sees it. */
export async function productView(product, { audience = 'seller', transaction } = {}) {
  const history = await models.ProductStatusHistory.findAll({
    where: { productId: product.id, ...(audience === 'seller' && { visibleToSeller: true }) },
    include: [{ model: models.User, as: 'actorUser', attributes: ['fullName'] }],
    order: [['createdAt', 'DESC'], ['id', 'DESC']],
    limit: 100,
    transaction,
  });
  const variants = product.productVariants ?? [];
  const media = product.productMedia ?? [];
  const category = product.category;
  return {
    id: product.id,
    slug: product.slug,
    title: product.title,
    status: product.status,
    shortDescription: product.shortDescription,
    description: product.description,
    category: category && { id: category.id, name: category.name, slug: category.slug, parent: category.parent && { id: category.parent.id, name: category.parent.name, slug: category.parent.slug } },
    categoryId: product.categoryId,
    craft: product.craft && { id: product.craft.id, name: product.craft.name, slug: product.craft.slug },
    craftId: product.craftId,
    region: product.region && { id: product.region.id, name: product.region.name, slug: product.region.slug },
    regionId: product.regionId,
    seller: product.seller && { id: product.seller.id, displayName: product.seller.displayName, slug: product.seller.slug, sellerType: product.seller.sellerType, status: product.seller.status },
    materials: product.materials,
    colour: product.colour,
    careInstructions: product.careInstructions,
    dimensions: product.dimensions,
    weightGrams: product.weightGrams,
    tags: product.tags,
    hsnCode: product.hsnCode,
    madeToOrder: product.madeToOrder,
    leadTimeDays: product.leadTimeDays,
    priceMinor: product.basePriceMinor,
    compareAtPriceMinor: product.compareAtPriceMinor,
    isFeatured: product.isFeatured,
    moderationNote: product.moderationNote,
    submittedAt: product.submittedAt,
    approvedAt: product.approvedAt,
    publishedAt: product.publishedAt,
    archivedAt: product.archivedAt,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
    variants: variants.map(toVariant),
    media: media.map(toMedia),
    claims: (product.productProvenance ?? []).map(toClaim),
    checklist: submissionChecklist(product, { variants, media }),
    history: history.map(toHistory),
  };
}
