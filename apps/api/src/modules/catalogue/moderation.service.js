import { models, sequelize } from '../../db/models/index.js';
import { mediaUrl } from '../../integrations/mediaStore.js';
import { ApiError } from '../../utils/ApiError.js';
import { toLimitOffset } from '../../utils/pagination.js';
import { recordAudit } from '../audit/audit.service.js';
import { MODERATOR_TRANSITIONS, PUBLIC_STATUSES } from './rules.js';
import { PRODUCT_INCLUDES, addHistory, changeStatus, loadCategoryRefs, productView, rows } from './shared.js';
import { notify } from '../notifications/notify.service.js';

/**
 * Product moderation (platform staff). Approval is always an explicit decision by a person with products.approve;
 * nothing is approved automatically. Every decision is recorded in the product's history and the audit log.
 */

async function lockedProduct(id, transaction) {
  const product = await models.Product.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!product) throw ApiError.notFound('Product not found.');
  return product;
}

/** Whether the product was on sale when its latest review started (then approval puts it straight back on sale). */
async function wasOnSaleBeforeReview(productId, transaction) {
  const [last] = await rows(
    `SELECT from_status FROM product_status_history WHERE product_id = :productId AND kind = 'STATUS' AND to_status = 'PENDING_REVIEW'
      ORDER BY created_at DESC, id DESC LIMIT 1`,
    { productId },
    transaction,
  );
  return ['ACTIVE', 'OUT_OF_STOCK'].includes(last?.from_status);
}

export async function listProducts({ status, q, sellerId, claims, featured, page, pageSize }) {
  const where = [];
  const replacements = {};
  if (status) { where.push('p.status = :status'); replacements.status = status; }
  if (sellerId) { where.push('p.seller_id = :sellerId'); replacements.sellerId = sellerId; }
  if (featured) where.push('p.is_featured');
  if (claims === 'PENDING') where.push("EXISTS (SELECT 1 FROM product_provenance pp WHERE pp.product_id = p.id AND pp.verification_status IN ('PENDING','UNDER_REVIEW'))");
  if (q) { where.push('(p.title ILIKE :like OR s.display_name ILIKE :like)'); replacements.like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`; }
  const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const { limit, offset } = toLimitOffset({ page, pageSize });
  // The review queue is oldest first (fair to sellers); everything else newest first.
  const order = status === 'PENDING_REVIEW' ? 'p.submitted_at ASC NULLS LAST, p.id' : 'p.updated_at DESC, p.id';
  const [items, [{ total }], counts] = await Promise.all([
    rows(
      `SELECT p.id, p.slug, p.title, p.status, p.base_price_minor, p.submitted_at, p.updated_at, p.is_featured, p.featured_rank,
              s.id AS seller_id, s.display_name AS seller_name, s.status AS seller_status,
              (SELECT coalesce(m.small_key, m.object_key) FROM product_media m WHERE m.product_id = p.id ORDER BY m.is_primary DESC, m.sort_order LIMIT 1) AS image_key,
              (SELECT count(*)::int FROM product_provenance pp WHERE pp.product_id = p.id AND pp.verification_status IN ('PENDING','UNDER_REVIEW')) AS pending_claims
         FROM products p JOIN sellers s ON s.id = p.seller_id ${filter}
        ORDER BY ${order} LIMIT :limit OFFSET :offset`,
      { ...replacements, limit, offset },
    ),
    rows(`SELECT count(*)::int AS total FROM products p JOIN sellers s ON s.id = p.seller_id ${filter}`, replacements),
    rows(`SELECT
            count(*) FILTER (WHERE status = 'PENDING_REVIEW')::int AS pending_review,
            (SELECT count(*)::int FROM product_provenance WHERE verification_status IN ('PENDING','UNDER_REVIEW')) AS pending_claims
          FROM products`),
  ]);
  return {
    items: items.map((p) => ({
      id: p.id, slug: p.slug, title: p.title, status: p.status, priceMinor: p.base_price_minor, submittedAt: p.submitted_at, updatedAt: p.updated_at,
      isFeatured: p.is_featured, featuredRank: p.featured_rank, imageUrl: mediaUrl(p.image_key), pendingClaims: p.pending_claims,
      seller: { id: p.seller_id, displayName: p.seller_name, status: p.seller_status },
    })),
    total,
    queue: { pendingReview: counts[0].pending_review, pendingClaims: counts[0].pending_claims },
  };
}

export async function getProduct(id) {
  const product = await models.Product.findByPk(id, { include: PRODUCT_INCLUDES });
  if (!product) throw ApiError.notFound('Product not found.');
  const view = await productView(product, { audience: 'admin' });
  return { ...view, resumeSaleOnApproval: product.status === 'PENDING_REVIEW' && (await wasOnSaleBeforeReview(id)) };
}

export async function approveProduct(req, id, { note, publish }) {
  const userId = req.auth.userId;
  await sequelize.transaction(async (transaction) => {
    const product = await lockedProduct(id, transaction);
    if (!MODERATOR_TRANSITIONS.approve.from.includes(product.status)) throw new ApiError(409, 'INVALID_TRANSITION', 'Only products waiting for review can be approved.');
    const seller = await models.Seller.findByPk(product.sellerId, { transaction });
    const resume = publish ?? (await wasOnSaleBeforeReview(id, transaction));
    const goLive = resume && seller.status === 'ACTIVE';
    const now = new Date();
    await changeStatus(product, goLive ? 'ACTIVE' : 'APPROVED', {
      transaction, userId, note: note ?? (goLive ? 'Approved and put on sale' : 'Approved; the seller can now put it on sale'),
      extra: { approvedAt: now, approvedBy: userId, reviewedAt: now, reviewedBy: userId, moderationNote: null, ...(goLive && !product.publishedAt && { publishedAt: now }) },
    });
    await recordAudit(req, { action: 'product.approve', entityType: 'product', entityId: id, before: { status: 'PENDING_REVIEW' }, after: { status: product.status, note } }, { transaction });
    await notify('product.approved', { productId: id, key: now.toISOString() }, transaction);
  });
  return getProduct(id);
}

/** Rejects a submission, or takes a live product down. The reason is shown to the seller. */
export async function rejectProduct(req, id, { reason }) {
  const userId = req.auth.userId;
  await sequelize.transaction(async (transaction) => {
    const product = await lockedProduct(id, transaction);
    if (!MODERATOR_TRANSITIONS.reject.from.includes(product.status)) throw new ApiError(409, 'INVALID_TRANSITION', `A ${product.status.toLowerCase().replace(/_/g, ' ')} product cannot be rejected.`);
    const before = product.status;
    const now = new Date();
    await changeStatus(product, 'REJECTED', {
      transaction, userId, note: reason,
      extra: { moderationNote: reason, reviewedAt: now, reviewedBy: userId, isFeatured: false, featuredAt: null },
    });
    await recordAudit(req, { action: before === 'PENDING_REVIEW' ? 'product.reject' : 'product.takedown', entityType: 'product', entityId: id, before: { status: before }, after: { status: 'REJECTED', reason } }, { transaction });
    await notify('product.rejected', { productId: id, reason, key: now.toISOString() }, transaction);
  });
  return getProduct(id);
}

export async function addNote(req, id, { note }) {
  await sequelize.transaction(async (transaction) => {
    await lockedProduct(id, transaction);
    await addHistory(id, { kind: 'NOTE', note, visibleToSeller: false }, { transaction, userId: req.auth.userId });
    await recordAudit(req, { action: 'product.note', entityType: 'product', entityId: id, after: { note } }, { transaction });
  });
  return getProduct(id);
}

export async function setFeatured(req, id, { featured, rank }) {
  await sequelize.transaction(async (transaction) => {
    const product = await lockedProduct(id, transaction);
    if (featured && !PUBLIC_STATUSES.includes(product.status)) throw ApiError.conflict('Only products that are on the storefront can be featured.');
    const before = { isFeatured: product.isFeatured, featuredRank: product.featuredRank };
    await product.update({ isFeatured: featured, featuredAt: featured ? (product.featuredAt ?? new Date()) : null, ...(rank !== undefined && { featuredRank: rank }) }, { transaction });
    await recordAudit(req, { action: 'product.feature', entityType: 'product', entityId: id, before, after: { isFeatured: featured, featuredRank: product.featuredRank } }, { transaction });
  });
  return getProduct(id);
}

/** Content a moderator may correct directly (typos, wrong category, missing care text). Commercial fields stay with the seller. */
export const MODERATOR_EDITABLE = ['title', 'shortDescription', 'description', 'categoryId', 'craftId', 'regionId', 'materials', 'colour', 'careInstructions', 'dimensions', 'weightGrams', 'tags', 'hsnCode'];

/**
 * A moderator's correction. It does not send the product back to review (the editor is a reviewer); the seller sees the
 * change in the product's history, and the audit log keeps before and after.
 */
export async function editProduct(req, id, input) {
  const userId = req.auth.userId;
  await sequelize.transaction(async (transaction) => {
    const product = await lockedProduct(id, transaction);
    if (product.status === 'ARCHIVED') throw ApiError.conflict('Archived products cannot be changed.');
    const { region } = await loadCategoryRefs(input, transaction);
    const changes = Object.fromEntries(MODERATOR_EDITABLE.filter((k) => input[k] !== undefined).map((k) => [k, input[k]]));
    if (changes.materials) changes.materials = [...new Set(changes.materials.map((m) => m.trim().toLowerCase()))];
    if (changes.tags) changes.tags = [...new Set(changes.tags.map((t) => t.trim().toLowerCase()))];
    if (region) changes.originState = region.name;
    const changed = Object.keys(changes).filter((k) => JSON.stringify(product[k] ?? null) !== JSON.stringify(changes[k] ?? null));
    if (!changed.length) return;
    const before = Object.fromEntries(changed.map((k) => [k, product[k]]));
    await product.update(changes, { transaction });
    await addHistory(id, { kind: 'NOTE', note: `Corrected by the Sakhi Cart team: ${changed.filter((k) => k !== 'originState').join(', ')}${input.reason ? `. ${input.reason}` : ''}` }, { transaction, userId });
    await recordAudit(req, { action: 'product.moderator_edit', entityType: 'product', entityId: id, before, after: Object.fromEntries(changed.map((k) => [k, changes[k]])) }, { transaction });
  });
  return getProduct(id);
}
