import { randomUUID } from 'node:crypto';
import { models, sequelize } from '../../db/models/index.js';
import { mediaUrl, putMedia, removeMedia } from '../../integrations/mediaStore.js';
import { removeObject } from '../../integrations/storage.js';
import { ApiError } from '../../utils/ApiError.js';
import { toLimitOffset } from '../../utils/pagination.js';
import { recordAudit } from '../audit/audit.service.js';
import { processProductImage } from './images.js';
import {
  CLAIM_LABELS, CLAIM_TYPES, LIMITS, LIVE_STATUSES, PRODUCT_STATUSES, REVIEWED_FIELDS, SELLER_EDITABLE_STATUSES,
  SELLER_TRANSITIONS, UNREVIEWED_FIELDS, submissionChecklist,
} from './rules.js';
import {
  PRODUCT_INCLUDES, addHistory, changeStatus, generateSku, loadCategoryRefs, productView, rows, sendBackToReview,
  toMedia, uniqueSlug, withSkuCheck,
} from './shared.js';

// Every function takes sellerId from req.seller (derived from the session by requireSeller) and puts it in the WHERE
// clause, so another seller's product is always "not found".

async function ownProduct(sellerId, id, transaction, { lock = true } = {}) {
  const product = await models.Product.findOne({ where: { id, sellerId }, transaction, ...(lock && transaction && { lock: transaction.LOCK.UPDATE }) });
  if (!product) throw ApiError.notFound('Product not found.');
  return product;
}

function assertEditable(product) {
  if (product.status === 'PENDING_REVIEW') throw new ApiError(409, 'PRODUCT_IN_REVIEW', 'This product is being reviewed. Withdraw it from review to make changes.');
  if (!SELLER_EDITABLE_STATUSES.includes(product.status)) throw new ApiError(409, 'PRODUCT_LOCKED', 'Archived products cannot be changed.');
}

async function fullProduct(sellerId, id, transaction) {
  const product = await models.Product.findOne({ where: { id, sellerId }, include: PRODUCT_INCLUDES, transaction });
  if (!product) throw ApiError.notFound('Product not found.');
  return productView(product, { audience: 'seller', transaction });
}

export const getProduct = (sellerId, id) => fullProduct(sellerId, id);

// ---- Options for the product form ------------------------------------------------------------------------------------

export async function catalogueOptions() {
  const [categories, crafts, regions] = await Promise.all([
    models.Category.findAll({ where: { isActive: true }, order: [['sortOrder', 'ASC'], ['name', 'ASC']] }),
    models.Craft.findAll({ where: { isActive: true }, order: [['sortOrder', 'ASC'], ['name', 'ASC']] }),
    models.Region.findAll({ where: { isActive: true }, order: [['sortOrder', 'ASC'], ['name', 'ASC']] }),
  ]);
  const top = categories.filter((c) => !c.parentId);
  return {
    categories: top.map((c) => ({
      id: c.id, name: c.name, slug: c.slug,
      subcategories: categories.filter((s) => s.parentId === c.id).map((s) => ({ id: s.id, name: s.name, slug: s.slug })),
    })),
    crafts: crafts.map((c) => ({ id: c.id, name: c.name, slug: c.slug })),
    regions: regions.map((r) => ({ id: r.id, name: r.name, slug: r.slug, type: r.regionType })),
    claimTypes: CLAIM_TYPES.map((type) => ({ type, label: CLAIM_LABELS[type] })),
    statuses: PRODUCT_STATUSES,
    reviewedFields: REVIEWED_FIELDS,
    unreviewedFields: UNREVIEWED_FIELDS,
    limits: LIMITS,
  };
}

// ---- List -----------------------------------------------------------------------------------------------------------

export async function listProducts(sellerId, { status, q, page, pageSize }) {
  const where = ['p.seller_id = :sellerId'];
  const replacements = { sellerId };
  if (status) { where.push('p.status = :status'); replacements.status = status; } else where.push("p.status <> 'ARCHIVED'");
  if (q) { where.push('(p.title ILIKE :like OR EXISTS (SELECT 1 FROM product_variants sv WHERE sv.product_id = p.id AND sv.sku ILIKE :like))'); replacements.like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`; }
  const filter = where.join(' AND ');
  const { limit, offset } = toLimitOffset({ page, pageSize });
  const [items, [{ total }], counts] = await Promise.all([
    rows(
      `SELECT p.id, p.slug, p.title, p.status, p.base_price_minor, p.compare_at_price_minor, p.moderation_note, p.updated_at,
              p.short_description, p.made_to_order,
              (SELECT coalesce(m.small_key, m.object_key) FROM product_media m WHERE m.product_id = p.id ORDER BY m.is_primary DESC, m.sort_order LIMIT 1) AS image_key,
              (SELECT count(*)::int FROM product_variants v WHERE v.product_id = p.id AND v.is_active) AS variant_count,
              (SELECT coalesce(sum(i.on_hand - i.reserved), 0)::int FROM product_variants v JOIN inventory_items i ON i.variant_id = v.id WHERE v.product_id = p.id AND v.is_active) AS available,
              (SELECT count(*)::int FROM product_variants v JOIN inventory_items i ON i.variant_id = v.id
                WHERE v.product_id = p.id AND v.is_active AND NOT i.allow_backorder AND i.on_hand - i.reserved <= i.low_stock_threshold) AS low_stock_variants,
              (SELECT coalesce(json_agg(json_build_object('type', pp.provenance_type, 'status', pp.verification_status)), '[]') FROM product_provenance pp WHERE pp.product_id = p.id) AS claims
         FROM products p WHERE ${filter}
        ORDER BY p.updated_at DESC, p.id LIMIT :limit OFFSET :offset`,
      { ...replacements, limit, offset },
    ),
    rows(`SELECT count(*)::int AS total FROM products p WHERE ${filter}`, replacements),
    rows("SELECT status, count(*)::int AS n FROM products WHERE seller_id = :sellerId GROUP BY status", { sellerId }),
  ]);
  return {
    items: items.map((p) => ({
      id: p.id, slug: p.slug, title: p.title, status: p.status, priceMinor: p.base_price_minor, compareAtPriceMinor: p.compare_at_price_minor,
      shortDescription: p.short_description, moderationNote: p.moderation_note, updatedAt: p.updated_at, madeToOrder: p.made_to_order,
      imageUrl: mediaUrl(p.image_key), variantCount: p.variant_count, available: p.available, lowStockVariants: p.low_stock_variants, claims: p.claims,
    })),
    total,
    statusCounts: Object.fromEntries(counts.map((c) => [c.status, c.n])),
  };
}

// ---- Create / update / delete ------------------------------------------------------------------------------------------

function productFields(input) {
  const fields = {};
  for (const key of [...REVIEWED_FIELDS, ...UNREVIEWED_FIELDS]) if (input[key] !== undefined) fields[key] = input[key];
  if (fields.materials) fields.materials = [...new Set(fields.materials.map((m) => m.trim().toLowerCase()))];
  if (fields.tags) fields.tags = [...new Set(fields.tags.map((t) => t.trim().toLowerCase()))];
  if (fields.madeToOrder === false) fields.leadTimeDays = input.leadTimeDays ?? null;
  return fields;
}

const sameValue = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Variant option names must be the same for every variant of a product, and each combination unique. */
function checkOptions(existing, options, ignoreId = null) {
  const others = existing.filter((v) => v.id !== ignoreId);
  const names = Object.keys(options ?? {}).sort();
  if (names.length > LIMITS.optionNames) throw ApiError.validation({ options: `Use at most ${LIMITS.optionNames} options (for example Size and Colour).` });
  const reference = others.find((v) => v.isActive) ?? others[0];
  if (reference) {
    const expected = Object.keys(reference.optionValues ?? {}).sort();
    if (!sameValue(expected, names)) {
      throw ApiError.validation({ options: expected.length ? `Every variant of this product uses the options: ${expected.join(', ')}.` : 'This product has no options; remove them or add them to every variant.' });
    }
    const key = (o) => JSON.stringify(Object.keys(o ?? {}).sort().map((k) => [k, String(o[k]).toLowerCase()]));
    if (others.some((v) => key(v.optionValues) === key(options))) throw ApiError.validation({ options: 'Another variant already has these option values.' });
  }
}

async function createVariant(product, input, { transaction, userId, sortOrder, isDefault = false }) {
  const variant = await withSkuCheck(() =>
    models.ProductVariant.create(
      {
        productId: product.id, sku: (input.sku ?? generateSku()).toUpperCase(), title: input.title ?? (Object.values(input.options ?? {}).join(' / ') || null),
        optionValues: input.options ?? {}, priceMinor: input.priceMinor, compareAtPriceMinor: input.compareAtPriceMinor ?? null,
        weightGrams: input.weightGrams ?? null, isActive: input.isActive ?? true, isDefault, sortOrder,
      },
      { transaction },
    ),
  );
  const stock = input.stock ?? 0;
  await models.InventoryItem.create(
    { variantId: variant.id, onHand: stock, lowStockThreshold: input.lowStockThreshold ?? 2, allowBackorder: product.madeToOrder },
    { transaction },
  );
  if (stock > 0) {
    await models.InventoryMovement.create(
      { variantId: variant.id, movementType: 'RECEIPT', quantityDelta: stock, onHandAfter: stock, referenceType: 'MANUAL', note: 'Opening stock', createdBy: userId },
      { transaction },
    );
  }
  return variant;
}

export async function createProduct(req, sellerId, input) {
  const userId = req.auth.userId;
  return sequelize.transaction(async (transaction) => {
    const { region } = await loadCategoryRefs(input, transaction);
    const fields = productFields(input);
    const slug = await uniqueSlug(models.Product, input.title, transaction);
    const variants = input.variants?.length ? input.variants : [{ sku: input.sku, priceMinor: input.priceMinor, compareAtPriceMinor: input.compareAtPriceMinor, stock: input.stock, lowStockThreshold: input.lowStockThreshold }];
    if (variants.some((v) => v.priceMinor === undefined)) throw ApiError.validation({ priceMinor: 'Enter a price.' });
    const product = await models.Product.create(
      {
        ...fields, sellerId, slug, status: 'DRAFT', basePriceMinor: Math.min(...variants.map((v) => v.priceMinor)),
        originState: region?.name ?? null, createdBy: userId,
      },
      { transaction },
    );
    const made = [];
    for (const [index, v] of variants.entries()) {
      checkOptions(made, v.options);
      made.push(await createVariant(product, v, { transaction, userId, sortOrder: index, isDefault: index === 0 }));
    }
    await addHistory(product.id, { kind: 'STATUS', toStatus: 'DRAFT', note: 'Product created' }, { transaction, userId });
    await recordAudit(req, { action: 'product.create', entityType: 'product', entityId: product.id, after: { sellerId, title: product.title, variants: made.length } }, { transaction });
    return fullProduct(sellerId, product.id, transaction);
  });
}

export async function updateProduct(req, sellerId, id, input) {
  const userId = req.auth.userId;
  return sequelize.transaction(async (transaction) => {
    const product = await ownProduct(sellerId, id, transaction);
    assertEditable(product);
    const { region } = await loadCategoryRefs(input, transaction);
    const fields = productFields(input);
    if (fields.madeToOrder === true && !(fields.leadTimeDays ?? product.leadTimeDays)) throw ApiError.validation({ leadTimeDays: 'Say how many days it takes to make.' });
    if (region) fields.originState = region.name;

    const changed = Object.keys(fields).filter((k) => !sameValue(product[k], fields[k]));
    const before = Object.fromEntries(changed.map((k) => [k, product[k]]));
    await product.update(fields, { transaction });
    if (changed.includes('madeToOrder')) {
      await rows('UPDATE inventory_items SET allow_backorder = :flag WHERE variant_id IN (SELECT id FROM product_variants WHERE product_id = :id)', { flag: fields.madeToOrder, id }, transaction);
    }
    const reviewedChanges = changed.filter((k) => REVIEWED_FIELDS.includes(k));
    const sentToReview = reviewedChanges.length
      ? await sendBackToReview(product, `Edited ${reviewedChanges.join(', ')}; the change needs review before the product is back on sale.`, { transaction, userId })
      : false;
    if (changed.length) await recordAudit(req, { action: 'product.update', entityType: 'product', entityId: id, before, after: Object.fromEntries(changed.map((k) => [k, fields[k]])) }, { transaction });
    return { ...(await fullProduct(sellerId, id, transaction)), sentToReview };
  });
}

/**
 * Delete according to order and stock history: a product that was never ordered, never reserved and never held stock is
 * removed with its photos; anything else is ARCHIVED (hidden everywhere, kept for order records and the stock ledger).
 */
export async function deleteProduct(req, sellerId, id) {
  const userId = req.auth.userId;
  const outcome = await sequelize.transaction(async (transaction) => {
    const product = await ownProduct(sellerId, id, transaction);
    if (product.status === 'ARCHIVED') throw ApiError.conflict('This product is already archived.');
    const [history] = await rows(
      `SELECT EXISTS (SELECT 1 FROM order_items WHERE product_id = :id) AS ordered,
              EXISTS (SELECT 1 FROM inventory_movements m JOIN product_variants v ON v.id = m.variant_id WHERE v.product_id = :id) AS stocked,
              EXISTS (SELECT 1 FROM stock_reservations r JOIN product_variants v ON v.id = r.variant_id WHERE v.product_id = :id) AS reserved`,
      { id },
      transaction,
    );
    if (history.ordered || history.stocked || history.reserved) {
      const reserved = await rows(
        "SELECT 1 FROM stock_reservations r JOIN product_variants v ON v.id = r.variant_id WHERE v.product_id = :id AND r.status = 'ACTIVE' LIMIT 1",
        { id },
        transaction,
      );
      if (reserved.length) throw ApiError.conflict('Buyers are checking out with this product right now. Take it off sale first and try again later.');
      await changeStatus(product, 'ARCHIVED', { transaction, userId, note: 'Archived by the seller', extra: { archivedAt: new Date(), isFeatured: false } });
      await recordAudit(req, { action: 'product.archive', entityType: 'product', entityId: id, after: { reason: history.ordered ? 'ordered' : 'stock history' } }, { transaction });
      return { archived: true, deleted: false, reason: history.ordered ? 'This product has orders, so it was archived to keep the order records.' : 'This product has stock history, so it was archived to keep the stock ledger.' };
    }
    const media = await models.ProductMedia.findAll({ where: { productId: id }, transaction });
    const evidence = await rows('SELECT e.object_key FROM provenance_evidence e JOIN product_provenance pp ON pp.id = e.provenance_id WHERE pp.product_id = :id', { id }, transaction);
    await recordAudit(req, { action: 'product.delete', entityType: 'product', entityId: id, before: { title: product.title, status: product.status, sellerId } }, { transaction });
    await models.Product.destroy({ where: { id }, transaction });
    return { archived: false, deleted: true, files: [...media.flatMap((m) => [m.objectKey, m.smallKey]), ...evidence.map((e) => e.object_key)] };
  });
  if (outcome.files) {
    for (const key of outcome.files) await (key?.startsWith('products/') ? removeMedia(key) : removeObject(key)).catch(() => {});
    delete outcome.files;
  }
  return outcome;
}

// ---- Status transitions ------------------------------------------------------------------------------------------------

export async function transition(req, sellerId, id, action) {
  const rule = SELLER_TRANSITIONS[action];
  const userId = req.auth.userId;
  return sequelize.transaction(async (transaction) => {
    const product = await ownProduct(sellerId, id, transaction);
    if (!rule.from.includes(product.status)) {
      throw new ApiError(409, 'INVALID_TRANSITION', `A ${product.status.toLowerCase().replace(/_/g, ' ')} product cannot be ${{ submit: 'submitted', withdraw: 'withdrawn', publish: 'published', unpublish: 'taken off sale' }[action]}.`);
    }
    const extra = {};
    if (action === 'submit') {
      const variants = await models.ProductVariant.findAll({ where: { productId: id }, transaction });
      const media = await models.ProductMedia.findAll({ where: { productId: id }, transaction });
      const missing = submissionChecklist(product, { variants, media }).filter((c) => !c.done);
      if (missing.length) throw new ApiError(422, 'INCOMPLETE_PRODUCT', 'Complete the product before submitting it.', { details: { missing } });
      extra.submittedAt = new Date();
      extra.moderationNote = null;
    }
    if (action === 'publish' && !product.publishedAt) extra.publishedAt = new Date();
    if (action === 'publish') {
      const seller = await models.Seller.findByPk(sellerId, { transaction });
      if (seller.status !== 'ACTIVE') throw ApiError.forbidden('Your seller account is not active.');
    }
    await changeStatus(product, rule.to, { transaction, userId, extra, note: action === 'withdraw' ? 'Withdrawn from review by the seller' : null });
    await recordAudit(req, { action: `product.${action}`, entityType: 'product', entityId: id, before: { status: rule.from }, after: { status: product.status } }, { transaction });
    return fullProduct(sellerId, id, transaction);
  });
}

// ---- Variants -----------------------------------------------------------------------------------------------------------

const VARIANT_CONTENT_FIELDS = ['title', 'options'];

export async function addVariant(req, sellerId, id, input) {
  const userId = req.auth.userId;
  return sequelize.transaction(async (transaction) => {
    const product = await ownProduct(sellerId, id, transaction);
    assertEditable(product);
    const existing = await models.ProductVariant.findAll({ where: { productId: id }, transaction });
    if (existing.length >= LIMITS.variants) throw ApiError.conflict(`A product can have at most ${LIMITS.variants} variants.`);
    checkOptions(existing, input.options);
    const variant = await createVariant(product, input, { transaction, userId, sortOrder: existing.length, isDefault: existing.length === 0 });
    const sentToReview = await sendBackToReview(product, `Added variant ${variant.sku}; it needs review.`, { transaction, userId });
    await recordAudit(req, { action: 'product.variant_add', entityType: 'product_variant', entityId: variant.id, after: { productId: id, sku: variant.sku, priceMinor: variant.priceMinor } }, { transaction });
    return { ...(await fullProduct(sellerId, id, transaction)), sentToReview };
  });
}

export async function updateVariant(req, sellerId, id, variantId, input) {
  const userId = req.auth.userId;
  return sequelize.transaction(async (transaction) => {
    const product = await ownProduct(sellerId, id, transaction);
    assertEditable(product);
    const variants = await models.ProductVariant.findAll({ where: { productId: id }, transaction });
    const variant = variants.find((v) => v.id === variantId);
    if (!variant) throw ApiError.notFound('Variant not found.');
    if (input.options !== undefined) checkOptions(variants, input.options, variantId);
    const price = input.priceMinor ?? variant.priceMinor;
    const compare = input.compareAtPriceMinor !== undefined ? input.compareAtPriceMinor : variant.compareAtPriceMinor;
    if (compare !== null && compare !== undefined && compare <= price) {
      throw ApiError.validation({ compareAtPriceMinor: 'The original price must be higher than the selling price, or left empty.' });
    }
    if (input.isActive === false && !variants.some((v) => v.id !== variantId && v.isActive) && LIVE_STATUSES.includes(product.status)) {
      throw ApiError.conflict('A product on sale needs at least one active variant. Take the product off sale first.');
    }
    const changes = {};
    if (input.sku !== undefined) changes.sku = input.sku.toUpperCase();
    if (input.title !== undefined) changes.title = input.title;
    if (input.options !== undefined) changes.optionValues = input.options;
    for (const key of ['priceMinor', 'compareAtPriceMinor', 'weightGrams', 'isActive']) if (input[key] !== undefined) changes[key] = input[key];
    const before = Object.fromEntries(Object.keys(changes).map((k) => [k, variant[k]]));
    await withSkuCheck(() => variant.update(changes, { transaction }));
    const contentChanged = VARIANT_CONTENT_FIELDS.some((k) => input[k] !== undefined && !sameValue(before[k === 'options' ? 'optionValues' : k], changes[k === 'options' ? 'optionValues' : k]));
    const sentToReview = contentChanged ? await sendBackToReview(product, `Changed the options of ${variant.sku}; the change needs review.`, { transaction, userId }) : false;
    await recordAudit(req, { action: 'product.variant_update', entityType: 'product_variant', entityId: variantId, before, after: changes }, { transaction });
    return { ...(await fullProduct(sellerId, id, transaction)), sentToReview };
  });
}

/** Removes a variant that was never sold or stocked; otherwise switches it off (it stays in order and stock records). */
export async function removeVariant(req, sellerId, id, variantId) {
  const userId = req.auth.userId;
  return sequelize.transaction(async (transaction) => {
    const product = await ownProduct(sellerId, id, transaction);
    assertEditable(product);
    const variants = await models.ProductVariant.findAll({ where: { productId: id }, transaction });
    const variant = variants.find((v) => v.id === variantId);
    if (!variant) throw ApiError.notFound('Variant not found.');
    const remaining = variants.filter((v) => v.id !== variantId && v.isActive);
    if (!remaining.length && product.status !== 'DRAFT' && product.status !== 'REJECTED') {
      throw ApiError.conflict('A listed product needs at least one active variant.');
    }
    const [history] = await rows(
      `SELECT EXISTS (SELECT 1 FROM order_items WHERE variant_id = :variantId) OR EXISTS (SELECT 1 FROM inventory_movements WHERE variant_id = :variantId)
              OR EXISTS (SELECT 1 FROM stock_reservations WHERE variant_id = :variantId) AS used`,
      { variantId },
      transaction,
    );
    let removed;
    if (history.used) {
      await variant.update({ isActive: false, isDefault: false }, { transaction });
      removed = 'deactivated';
    } else {
      await models.ProductVariant.destroy({ where: { id: variantId }, transaction });
      removed = 'deleted';
    }
    if (variant.isDefault && remaining.length) await remaining[0].update({ isDefault: true }, { transaction });
    await addHistory(id, { kind: 'NOTE', note: `Variant ${variant.sku} ${removed}` }, { transaction, userId });
    await recordAudit(req, { action: 'product.variant_remove', entityType: 'product_variant', entityId: variantId, after: { productId: id, sku: variant.sku, result: removed } }, { transaction });
    return { ...(await fullProduct(sellerId, id, transaction)), variantResult: removed };
  });
}

// ---- Photographs ------------------------------------------------------------------------------------------------------

export async function uploadMedia(req, sellerId, id, file, { altText }) {
  const userId = req.auth.userId;
  // Ownership and limits are checked before the (CPU-heavy) image processing.
  const precheck = await ownProduct(sellerId, id, null, { lock: false });
  assertEditable(precheck);
  const image = await processProductImage(file.buffer);
  const base = `products/${id}/${randomUUID()}`;
  const keys = { full: `${base}.webp`, small: `${base}-sm.webp` };
  let stored = false;
  try {
    return await sequelize.transaction(async (transaction) => {
      const product = await ownProduct(sellerId, id, transaction);
      assertEditable(product);
      const count = await models.ProductMedia.count({ where: { productId: id }, transaction });
      if (count >= LIMITS.images) throw ApiError.conflict(`A product can have at most ${LIMITS.images} photographs.`);
      await putMedia(keys.full, image.full);
      await putMedia(keys.small, image.small);
      stored = true;
      const media = await models.ProductMedia.create(
        {
          productId: id, objectKey: keys.full, smallKey: keys.small, mimeType: image.mimeType, sizeBytes: image.sizeBytes, width: image.width,
          height: image.height, altText, sortOrder: count, isPrimary: count === 0, checksumSha256: image.checksum, uploadedBy: userId,
        },
        { transaction },
      );
      const sentToReview = await sendBackToReview(product, 'Added a photograph; it needs review.', { transaction, userId });
      await recordAudit(req, { action: 'product.media_add', entityType: 'product_media', entityId: media.id, after: { productId: id, width: image.width, height: image.height, bytes: image.sizeBytes } }, { transaction });
      return { media: toMedia(media), sentToReview, product: await fullProduct(sellerId, id, transaction) };
    });
  } catch (error) {
    if (stored) await Promise.all([removeMedia(keys.full), removeMedia(keys.small)]).catch(() => {});
    throw error;
  }
}

export async function updateMedia(req, sellerId, id, mediaId, { altText, isPrimary }) {
  return sequelize.transaction(async (transaction) => {
    const product = await ownProduct(sellerId, id, transaction);
    assertEditable(product);
    const media = await models.ProductMedia.findOne({ where: { id: mediaId, productId: id }, transaction });
    if (!media) throw ApiError.notFound('Photograph not found.');
    if (isPrimary) await models.ProductMedia.update({ isPrimary: false }, { where: { productId: id, isPrimary: true }, transaction });
    await media.update({ ...(altText !== undefined && { altText }), ...(isPrimary && { isPrimary: true }) }, { transaction });
    await recordAudit(req, { action: 'product.media_update', entityType: 'product_media', entityId: mediaId, after: { altText, isPrimary } }, { transaction });
    return fullProduct(sellerId, id, transaction);
  });
}

export async function reorderMedia(req, sellerId, id, ids) {
  return sequelize.transaction(async (transaction) => {
    const product = await ownProduct(sellerId, id, transaction);
    assertEditable(product);
    const media = await models.ProductMedia.findAll({ where: { productId: id }, transaction });
    if (media.length !== ids.length || !media.every((m) => ids.includes(m.id))) throw ApiError.validation({ ids: 'List every photograph of this product exactly once.' });
    for (const [index, mediaId] of ids.entries()) await models.ProductMedia.update({ sortOrder: index }, { where: { id: mediaId }, transaction });
    return fullProduct(sellerId, id, transaction);
  });
}

export async function deleteMedia(req, sellerId, id, mediaId) {
  const userId = req.auth.userId;
  const result = await sequelize.transaction(async (transaction) => {
    const product = await ownProduct(sellerId, id, transaction);
    assertEditable(product);
    const media = await models.ProductMedia.findAll({ where: { productId: id }, order: [['sortOrder', 'ASC']], transaction });
    const target = media.find((m) => m.id === mediaId);
    if (!target) throw ApiError.notFound('Photograph not found.');
    if (media.length === 1 && LIVE_STATUSES.includes(product.status)) throw ApiError.conflict('A listed product needs at least one photograph. Add another before removing this one.');
    await target.destroy({ transaction });
    if (target.isPrimary) {
      const next = media.find((m) => m.id !== mediaId);
      if (next) await next.update({ isPrimary: true }, { transaction });
    }
    await addHistory(id, { kind: 'NOTE', note: 'Removed a photograph' }, { transaction, userId });
    await recordAudit(req, { action: 'product.media_remove', entityType: 'product_media', entityId: mediaId, before: { productId: id } }, { transaction });
    return { keys: [target.objectKey, target.smallKey], product: await fullProduct(sellerId, id, transaction) };
  });
  await Promise.all(result.keys.map((k) => removeMedia(k))).catch(() => {});
  return result.product;
}

