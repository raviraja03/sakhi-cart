import { QueryTypes } from 'sequelize';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { toLimitOffset } from '../../utils/pagination.js';
import { recordAudit } from '../audit/audit.service.js';
import { LIMITS } from './rules.js';

/**
 * Stock. `inventory_items` holds the current numbers per variant (available = on_hand - reserved) and `inventory_movements`
 * is the append-only ledger: every change below writes one movement in the same transaction.
 *
 * Overselling is prevented by the database, not by reading first: every change is one conditional UPDATE
 * (... WHERE on_hand - reserved >= :qty) plus the CHECK (reserved <= on_hand OR allow_backorder). Two buyers racing for
 * the last unit therefore cannot both succeed, whatever the timing. Product status (ACTIVE / OUT_OF_STOCK) and low-stock
 * alerts follow automatically through the triggers in migration 0011.
 */

const rows = (sql, replacements, transaction) => sequelize.query(sql, { replacements, transaction, type: QueryTypes.SELECT });

async function writeMovement({ variantId, type, delta, onHandAfter, referenceType = null, referenceId = null, note = null, userId = null }, transaction) {
  await models.InventoryMovement.create(
    { variantId, movementType: type, quantityDelta: delta, onHandAfter, referenceType, referenceId, note, createdBy: userId },
    { transaction },
  );
}

/** Seller-scoped lookup: a variant of another seller is "not found". Locks the stock row. */
async function lockOwnStock(sellerId, variantId, transaction) {
  const [row] = await rows(
    `SELECT i.id, i.variant_id, i.on_hand, i.reserved, i.low_stock_threshold, i.allow_backorder, v.sku, p.id AS product_id, p.status
       FROM inventory_items i JOIN product_variants v ON v.id = i.variant_id JOIN products p ON p.id = v.product_id
      WHERE i.variant_id = :variantId ${sellerId ? 'AND p.seller_id = :sellerId' : ''}
      FOR UPDATE OF i`,
    { variantId, sellerId },
    transaction,
  );
  if (!row) throw ApiError.notFound('Variant not found.');
  if (row.status === 'ARCHIVED') throw ApiError.conflict('This product is archived. Its stock can no longer change.');
  return row;
}

/**
 * Stock adjustment by a seller (or, with sellerId null, by the platform).
 *  RECEIPT  +quantity  new stock made or received
 *  RETURN   +quantity  a returned item put back on the shelf
 *  DAMAGE   -quantity  broken or unsellable
 *  ADJUSTMENT          a stock count: either a signed `quantity` or `setOnHand` (the counted number)
 * Stock that is reserved for buyers cannot be removed.
 */
export async function adjustStock(req, sellerId, variantId, { type, quantity, setOnHand, note }) {
  return sequelize.transaction(async (transaction) => {
    const stock = await lockOwnStock(sellerId, variantId, transaction);
    let delta;
    if (type === 'ADJUSTMENT') delta = setOnHand !== undefined ? setOnHand - stock.on_hand : quantity;
    else delta = type === 'DAMAGE' ? -quantity : quantity;
    if (!delta) throw ApiError.unprocessable('This adjustment does not change the stock.');

    const next = stock.on_hand + delta;
    if (next > LIMITS.maxStock) throw ApiError.unprocessable(`Stock cannot exceed ${LIMITS.maxStock} units.`);
    if (next < 0 || (next < stock.reserved && !stock.allow_backorder)) {
      throw new ApiError(409, 'INSUFFICIENT_STOCK', `Only ${Math.max(stock.on_hand - stock.reserved, 0)} units can be removed: ${stock.reserved} are reserved for buyers.`, {
        details: { onHand: stock.on_hand, reserved: stock.reserved },
      });
    }
    const [updated] = await rows(
      `UPDATE inventory_items SET on_hand = on_hand + :delta WHERE variant_id = :variantId RETURNING on_hand, reserved, low_stock_threshold, allow_backorder`,
      { delta, variantId },
      transaction,
    );
    await writeMovement({ variantId, type, delta, onHandAfter: updated.on_hand, referenceType: 'MANUAL', note, userId: req.auth.userId }, transaction);
    await recordAudit(req, {
      action: 'inventory.adjust', entityType: 'product_variant', entityId: variantId,
      before: { onHand: stock.on_hand }, after: { onHand: updated.on_hand, type, delta, note },
    }, { transaction });
    return toStock({ ...stock, ...updated });
  });
}

export async function setLowStockThreshold(req, sellerId, variantId, threshold) {
  return sequelize.transaction(async (transaction) => {
    const stock = await lockOwnStock(sellerId, variantId, transaction);
    const [updated] = await rows(
      'UPDATE inventory_items SET low_stock_threshold = :threshold WHERE variant_id = :variantId RETURNING on_hand, reserved, low_stock_threshold, allow_backorder',
      { threshold, variantId },
      transaction,
    );
    await recordAudit(req, { action: 'inventory.threshold', entityType: 'product_variant', entityId: variantId, before: { threshold: stock.low_stock_threshold }, after: { threshold } }, { transaction });
    return toStock({ ...stock, ...updated });
  });
}

const toStock = (s) => {
  const available = s.on_hand - s.reserved;
  return {
    variantId: s.variant_id,
    sku: s.sku,
    onHand: s.on_hand,
    reserved: s.reserved,
    available,
    lowStockThreshold: s.low_stock_threshold,
    madeToOrder: s.allow_backorder,
    lowStock: !s.allow_backorder && available <= s.low_stock_threshold,
  };
};

// ---- Reservations ---------------------------------------------------------------------------------------------------

/**
 * Holds stock for a cart (checkout) or an order (awaiting payment). Only variants of products that are on sale can be
 * reserved. Throws 409 OUT_OF_STOCK when the units are not available; nothing is held in that case.
 * Pass a transaction to combine several holds atomically (see reserveMany).
 */
export async function reserveStock({ variantId, quantity, cartId = null, orderId = null, userId = null, ttlMinutes = env.inventory.reservationTtlMinutes }, { transaction } = {}) {
  if (!Number.isInteger(quantity) || quantity < 1) throw ApiError.unprocessable('Quantity must be a positive whole number.');
  if (!cartId && !orderId) throw new Error('reserveStock needs a cartId or an orderId');
  const run = async (t) => {
    const [held] = await rows(
      `UPDATE inventory_items i SET reserved = i.reserved + :quantity
         FROM product_variants v JOIN products p ON p.id = v.product_id JOIN sellers s ON s.id = p.seller_id
        WHERE i.variant_id = :variantId AND v.id = i.variant_id AND v.is_active
          AND p.status IN ('ACTIVE','OUT_OF_STOCK') AND s.status = 'ACTIVE'
          AND (i.on_hand - i.reserved >= :quantity OR i.allow_backorder)
        RETURNING i.on_hand, i.reserved`,
      { variantId, quantity },
      t,
    );
    if (!held) {
      const [stock] = await rows('SELECT on_hand - reserved AS available FROM inventory_items WHERE variant_id = :variantId', { variantId }, t);
      throw new ApiError(409, 'OUT_OF_STOCK', 'Not enough stock is available for this item.', { details: { variantId, available: Math.max(stock?.available ?? 0, 0) } });
    }
    const reservation = await models.StockReservation.create(
      { variantId, quantity, cartId, orderId, createdBy: userId, status: 'ACTIVE', expiresAt: new Date(Date.now() + ttlMinutes * 60_000) },
      { transaction: t },
    );
    await writeMovement({ variantId, type: 'RESERVE', delta: quantity, onHandAfter: held.on_hand, referenceType: cartId ? 'CART' : 'ORDER', referenceId: cartId ?? orderId, userId }, t);
    return reservation;
  };
  return transaction ? run(transaction) : sequelize.transaction(run);
}

/**
 * Reserves several lines all-or-nothing. Lines are locked in variant-id order so two checkouts holding the same items
 * cannot deadlock each other.
 */
export async function reserveMany(lines, owner) {
  const sorted = [...lines].sort((a, b) => a.variantId.localeCompare(b.variantId));
  return sequelize.transaction(async (transaction) => {
    const held = [];
    for (const line of sorted) held.push(await reserveStock({ ...owner, ...line }, { transaction }));
    return held;
  });
}

async function settle(reservationId, outcome, { transaction, userId = null, orderId = null } = {}) {
  const run = async (t) => {
    const reservation = await models.StockReservation.findByPk(reservationId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!reservation) throw ApiError.notFound('Reservation not found.');
    if (reservation.status !== 'ACTIVE') throw ApiError.conflict(`This reservation is already ${reservation.status.toLowerCase()}.`);
    const { variantId, quantity } = reservation;
    // A sale takes the units off the shelf (made-to-order units beyond the shelf stock are made, not taken).
    const [stock] = await rows(
      outcome === 'COMMITTED'
        ? `UPDATE inventory_items SET reserved = reserved - :quantity, on_hand = on_hand - LEAST(:quantity, on_hand)
            WHERE variant_id = :variantId RETURNING on_hand`
        : 'UPDATE inventory_items SET reserved = reserved - :quantity WHERE variant_id = :variantId RETURNING on_hand',
      { quantity, variantId },
      t,
    );
    await reservation.update({ status: outcome, settledAt: new Date(), ...(orderId && { orderId }) }, { transaction: t });
    const reference = { referenceType: 'RESERVATION', referenceId: reservation.id, userId };
    if (outcome === 'COMMITTED') await writeMovement({ variantId, type: 'SALE', delta: -quantity, onHandAfter: stock.on_hand, ...reference }, t);
    else await writeMovement({ variantId, type: 'RELEASE', delta: -quantity, onHandAfter: stock.on_hand, note: outcome === 'EXPIRED' ? 'Hold expired' : null, ...reference }, t);
    return reservation;
  };
  return transaction ? run(transaction) : sequelize.transaction(run);
}

/** The buyer paid: the held units are sold. */
export const commitReservation = (id, options) => settle(id, 'COMMITTED', options);
/** The buyer left or the order was cancelled before payment: the units go back on sale. */
export const releaseReservation = (id, options) => settle(id, 'RELEASED', options);

/** Releases holds whose time ran out. Safe to run from several processes at once (SKIP LOCKED). Returns the number released. */
export async function expireReservations({ now = new Date(), batch = 200 } = {}) {
  let released = 0;
  for (;;) {
    const count = await sequelize.transaction(async (transaction) => {
      const due = await rows(
        `SELECT id FROM stock_reservations WHERE status = 'ACTIVE' AND expires_at <= :now ORDER BY expires_at LIMIT :batch FOR UPDATE SKIP LOCKED`,
        { now, batch },
        transaction,
      );
      for (const { id } of due) await settle(id, 'EXPIRED', { transaction });
      return due.length;
    });
    released += count;
    if (count < batch) return released;
  }
}

/** Runs expireReservations every minute in this process. Returns a stop function. */
export function startReservationSweeper({ intervalMs = 60_000 } = {}) {
  const timer = setInterval(() => {
    expireReservations()
      .then((n) => n && logger.info({ released: n }, 'expired stock holds released'))
      .catch((err) => logger.error({ err }, 'reservation sweep failed'));
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}

// ---- Reading ----------------------------------------------------------------------------------------------------------

const INVENTORY_SELECT = `
  SELECT v.id AS variant_id, v.sku, v.title AS variant_title, v.option_values, v.is_active, v.price_minor,
         p.id AS product_id, p.title AS product_title, p.slug AS product_slug, p.status AS product_status, p.seller_id,
         s.display_name AS seller_name,
         i.on_hand, i.reserved, i.low_stock_threshold, i.allow_backorder, i.updated_at
    FROM product_variants v
    JOIN products p ON p.id = v.product_id
    JOIN sellers s ON s.id = p.seller_id
    JOIN inventory_items i ON i.variant_id = v.id`;

const toInventoryRow = (r) => ({
  ...toStock(r),
  variantTitle: r.variant_title,
  options: r.option_values,
  isActive: r.is_active,
  priceMinor: r.price_minor,
  product: { id: r.product_id, title: r.product_title, slug: r.product_slug, status: r.product_status },
  seller: r.seller_name ? { id: r.seller_id, displayName: r.seller_name } : undefined,
  updatedAt: r.updated_at,
});

/** Stock list for one seller (sellerId) or the whole platform (sellerId null). */
export async function listInventory(sellerId, { q, lowStock, productId, page, pageSize }) {
  const where = ["p.status <> 'ARCHIVED'"];
  const replacements = {};
  if (sellerId) { where.push('p.seller_id = :sellerId'); replacements.sellerId = sellerId; }
  if (productId) { where.push('p.id = :productId'); replacements.productId = productId; }
  if (lowStock) where.push('NOT i.allow_backorder AND i.on_hand - i.reserved <= i.low_stock_threshold AND v.is_active');
  if (q) { where.push('(p.title ILIKE :like OR v.sku ILIKE :like)'); replacements.like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`; }
  const { limit, offset } = toLimitOffset({ page, pageSize });
  const filter = `WHERE ${where.join(' AND ')}`;
  const [items, [{ total }]] = await Promise.all([
    rows(`${INVENTORY_SELECT} ${filter} ORDER BY (i.on_hand - i.reserved) - i.low_stock_threshold ASC, p.title, v.sort_order, v.id LIMIT :limit OFFSET :offset`, { ...replacements, limit, offset }),
    rows(`SELECT count(*)::int AS total FROM product_variants v JOIN products p ON p.id = v.product_id JOIN inventory_items i ON i.variant_id = v.id ${filter}`, replacements),
  ]);
  return { items: items.map(toInventoryRow), total };
}

export async function listMovements(sellerId, variantId, { page, pageSize }) {
  const [owned] = await rows(
    `SELECT v.id FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = :variantId ${sellerId ? 'AND p.seller_id = :sellerId' : ''}`,
    { variantId, sellerId },
  );
  if (!owned) throw ApiError.notFound('Variant not found.');
  const { rows: list, count } = await models.InventoryMovement.findAndCountAll({
    where: { variantId },
    include: [{ model: models.User, as: 'createdByUser', attributes: ['fullName'] }],
    order: [['createdAt', 'DESC'], ['id', 'DESC']],
    ...toLimitOffset({ page, pageSize }),
  });
  return {
    items: list.map((m) => ({
      id: m.id, type: m.movementType, delta: m.quantityDelta, onHandAfter: m.onHandAfter, referenceType: m.referenceType,
      note: m.note, by: m.createdByUser?.fullName ?? null, createdAt: m.createdAt,
    })),
    total: count,
  };
}

/** Low-stock alerts for the signed-in user: current low-stock variants and their recent in-app notifications. */
export async function lowStockAlerts(sellerId, userId) {
  const { items, total } = await listInventory(sellerId, { lowStock: true, page: 1, pageSize: 20 });
  const notifications = await models.Notification.findAll({
    where: { userId, channel: 'IN_APP', templateCode: ['LOW_STOCK', 'OUT_OF_STOCK'] },
    order: [['createdAt', 'DESC']],
    limit: 20,
  });
  return {
    lowStockCount: total,
    lowStock: items,
    notifications: notifications.map((n) => ({ id: n.id, type: n.templateCode, subject: n.subject, body: n.body, payload: n.payload, read: Boolean(n.readAt), createdAt: n.createdAt })),
    unread: notifications.filter((n) => !n.readAt).length,
  };
}

export async function markAlertsRead(userId) {
  const [count] = await models.Notification.update(
    { readAt: new Date() },
    { where: { userId, channel: 'IN_APP', templateCode: ['LOW_STOCK', 'OUT_OF_STOCK'], readAt: null } },
  );
  return { marked: count };
}
