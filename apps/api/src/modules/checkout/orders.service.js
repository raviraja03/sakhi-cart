import { QueryTypes } from 'sequelize';
import { models, sequelize } from '../../db/models/index.js';
import { mediaUrl } from '../../integrations/mediaStore.js';
import { ApiError } from '../../utils/ApiError.js';
import { cancelUnpaidOrder, history, sendRefund } from './payments.service.js';
import { notify } from '../notifications/notify.service.js';

/**
 * A customer's view of their orders, and cancellation by the customer.
 *
 * Cancelling: an unpaid order is simply cancelled (nothing was taken). In a paid order, items whose seller has not shipped
 * them yet can be cancelled, all or some. The units go back on the shelf, and the money for them is refunded through the
 * gateway at once: the cancelled lines' totals, or, when nothing is left, everything still not refunded (shipping included).
 * Shipped items are returned through the returns process instead.
 */

const select = (sql, replacements, transaction) => sequelize.query(sql, { replacements, transaction, type: QueryTypes.SELECT });
const STATUS_TEXT = {
  PENDING_PAYMENT: 'Awaiting payment', CONFIRMED: 'Confirmed', PROCESSING: 'Being prepared', PARTIALLY_SHIPPED: 'Partly shipped', SHIPPED: 'Shipped',
  PARTIALLY_DELIVERED: 'Partly delivered', DELIVERED: 'Delivered', CANCELLED: 'Cancelled', COMPLETED: 'Completed',
};

async function ownOrder(userId, orderId, transaction, lock = false) {
  const order = await models.Order.findOne({ where: { id: orderId, customerId: userId }, transaction, ...(lock && { lock: transaction.LOCK.UPDATE }) });
  if (!order) throw ApiError.notFound('Order not found.');
  return order;
}

async function cancellableItemIds(orderId, transaction) {
  const rows = await select(
    `SELECT oi.id FROM order_items oi JOIN seller_orders so ON so.id = oi.seller_order_id
      WHERE oi.order_id = :orderId AND oi.status = 'ACTIVE' AND so.status IN ('PENDING','ACCEPTED','PACKED')
        AND NOT EXISTS (SELECT 1 FROM shipment_items si JOIN shipments s ON s.id = si.shipment_id
                         WHERE si.order_item_id = oi.id AND s.status NOT IN ('PENDING','LABEL_CREATED','CANCELLED'))`,
    { orderId },
    transaction,
  );
  return rows.map((r) => r.id);
}

/** Full order details for its customer: seller groups with items and shipments, payments, refunds and the timeline. */
export async function customerOrder(userId, orderId) {
  const order = await ownOrder(userId, orderId);
  const [address] = await select('SELECT full_name, phone, line1, line2, landmark, city, state, pincode FROM order_addresses WHERE order_id = :orderId ORDER BY created_at LIMIT 1', { orderId });
  const groups = await select(
    `SELECT so.id, so.status, so.subtotal_minor, so.discount_minor, so.shipping_minor, so.total_minor, s.slug AS seller_slug, s.display_name AS seller_name
       FROM seller_orders so JOIN sellers s ON s.id = so.seller_id WHERE so.order_id = :orderId ORDER BY so.created_at`,
    { orderId },
  );
  const items = await models.OrderItem.findAll({ where: { orderId }, order: [['createdAt', 'ASC']] });
  const shipments = await models.Shipment.findAll({ where: { orderId }, order: [['createdAt', 'ASC']] });
  const payments = await models.Payment.findAll({ where: { orderId }, order: [['attempt', 'ASC']] });
  const refunds = await models.Refund.findAll({ where: { orderId }, order: [['createdAt', 'ASC']] });
  const timeline = await models.OrderStatusHistory.findAll({ where: { orderId }, order: [['createdAt', 'ASC'], ['id', 'ASC']] });
  const cancellable = new Set(order.status === 'PENDING_PAYMENT' ? [] : await cancellableItemIds(orderId));
  const slugs = new Map((await select('SELECT id, slug FROM products WHERE id IN (:ids)', { ids: items.map((i) => i.productId ?? '00000000-0000-0000-0000-000000000000') })).map((p) => [p.id, p.slug]));

  return {
    id: order.id, orderNumber: order.orderNumber, status: order.status, statusText: STATUS_TEXT[order.status] ?? order.status, paymentStatus: order.paymentStatus,
    placedAt: order.placedAt, createdAt: order.createdAt, cancelledAt: order.cancelledAt, cancellationReason: order.cancellationReason,
    paymentDueAt: order.status === 'PENDING_PAYMENT' ? order.paymentDueAt : null,
    totals: {
      subtotalMinor: order.subtotalMinor, discountMinor: order.discountMinor, shippingMinor: order.shippingMinor, taxMinor: order.taxMinor,
      taxIncludedMinor: order.taxIncludedMinor, totalMinor: order.totalMinor, couponCode: order.couponCodeSnapshot,
      refundedMinor: refunds.filter((r) => r.status === 'COMPLETED').reduce((n, r) => n + r.amountMinor, 0),
    },
    address: address && { fullName: address.full_name, phone: address.phone, line1: address.line1, line2: address.line2, landmark: address.landmark, city: address.city, state: address.state, pincode: address.pincode },
    sellers: groups.map((g) => ({
      id: g.id, status: g.status, sellerName: g.seller_name, sellerSlug: g.seller_slug, totalMinor: g.total_minor, shippingMinor: g.shipping_minor,
      items: items.filter((i) => i.sellerOrderId === g.id).map((i) => ({
        id: i.id, title: i.titleSnapshot, variant: i.variantTitleSnapshot, sku: i.skuSnapshot, slug: slugs.get(i.productId) ?? null, imageUrl: mediaUrl(i.imageKeySnapshot),
        unitPriceMinor: i.unitPriceMinor, quantity: i.quantity, discountMinor: i.discountMinor, lineTotalMinor: i.lineTotalMinor,
        taxIncludedMinor: i.taxIncludedMinor, gstRateBp: i.gstRateBp, status: i.status, canCancel: cancellable.has(i.id),
      })),
      shipments: shipments.filter((s) => s.sellerOrderId === g.id).map((s) => ({ id: s.id, status: s.status, carrier: s.carrier, trackingNumber: s.trackingNumber, trackingUrl: s.trackingUrl, shippedAt: s.shippedAt, deliveredAt: s.deliveredAt })),
    })),
    payments: payments.map((p) => ({ attempt: p.attempt, status: p.status, method: p.method, amountMinor: p.amountMinor, capturedAt: p.capturedAt, failureReason: p.failureReason })),
    refunds: refunds.map((r) => ({ id: r.id, amountMinor: r.amountMinor, status: r.status, reason: r.reason, createdAt: r.createdAt, completedAt: r.completedAt })),
    // Status changes and customer-facing notes. Staff notes about refund decisions are not shown here.
    timeline: timeline.filter((h) => h.fromStatus !== h.toStatus || !h.actorUserId || h.actorUserId === userId).map((h) => ({ at: h.createdAt, status: h.toStatus, statusText: STATUS_TEXT[h.toStatus] ?? h.toStatus, note: !h.actorUserId || h.actorUserId === userId ? h.note : null })),
    canCancel: order.status === 'PENDING_PAYMENT' || cancellable.size > 0,
    canPay: order.status === 'PENDING_PAYMENT' && (!order.paymentDueAt || new Date(order.paymentDueAt) > new Date()),
  };
}

/** Puts sold units of cancelled items back on the shelf (they had not shipped). */
const BY = { CUSTOMER: 'the customer', SELLER: 'the seller' };

async function restock(order, items, { actor, userId }, transaction) {
  for (const item of items) {
    if (!item.variantId) continue;
    const [stock] = await select('UPDATE inventory_items SET on_hand = on_hand + :q WHERE variant_id = :v RETURNING on_hand', { q: item.quantity, v: item.variantId }, transaction);
    if (stock) {
      await models.InventoryMovement.create({ variantId: item.variantId, movementType: 'RETURN', quantityDelta: item.quantity, onHandAfter: stock.on_hand, referenceType: 'ORDER', referenceId: order.id, note: `Cancelled by ${BY[actor]} (order ${order.orderNumber})`, createdBy: userId }, { transaction });
    }
  }
}

/**
 * Cancels items of a PAID order that have not been handed to a courier, inside the caller's transaction (the order row
 * must already be locked). Shared by customer and seller cancellation:
 *  - the items become CANCELLED; their units go back on the shelf unless `restock` is false (a seller who has run out);
 *  - a seller order with nothing left is CANCELLED (with when, why and by whom); the order is CANCELLED when nothing is left;
 *  - a refund is created for the cancelled lines, or for everything not yet refunded when nothing is left (shipping too).
 * Returns the id of the refund to send to the gateway after commit, or null.
 */
export async function cancelPaidItems(order, wanted, { actor, reason, userId, restock: putBack = true }, transaction) {
  const orderId = order.id;
  const allowed = await cancellableItemIds(orderId, transaction);
  if (!wanted.length) throw new ApiError(409, 'NOT_CANCELLABLE', 'Nothing here can be cancelled now: it has shipped. Items can be returned after delivery.');
  const refused = wanted.filter((id) => !allowed.includes(id));
  if (refused.length) throw new ApiError(409, 'NOT_CANCELLABLE', 'Some of these items have shipped or are already cancelled, so they cannot be cancelled.', { details: { itemIds: refused } });

  const by = BY[actor];
  const items = await models.OrderItem.findAll({ where: { id: wanted, orderId }, transaction, lock: transaction.LOCK.UPDATE });
  await models.OrderItem.update({ status: 'CANCELLED' }, { where: { id: wanted }, transaction });
  if (putBack) await restock(order, items, { actor, userId }, transaction);
  const now = new Date();
  const sellerOrders = await models.SellerOrder.findAll({ where: { orderId }, transaction });
  for (const so of sellerOrders) {
    if (so.status !== 'CANCELLED' && !(await models.OrderItem.count({ where: { sellerOrderId: so.id, status: 'ACTIVE' }, transaction }))) {
      const from = so.status;
      await so.update({ status: 'CANCELLED', cancelledAt: now, cancellationReason: reason, cancelledBy: actor }, { transaction });
      await history(orderId, { from, to: 'CANCELLED', sellerOrderId: so.id, note: `Cancelled by ${by}: ${reason}`, userId }, transaction);
    }
  }
  const remaining = await models.OrderItem.count({ where: { orderId, status: 'ACTIVE' }, transaction });
  const from = order.status;
  if (!remaining) {
    await order.update({ status: 'CANCELLED', cancelledAt: now, cancellationReason: reason }, { transaction });
    await history(orderId, { from, to: 'CANCELLED', note: `Cancelled by ${by}: ${reason}`, userId }, transaction);
  } else {
    await history(orderId, { from, to: from, note: `${items.length} item${items.length === 1 ? '' : 's'} cancelled by ${by}: ${reason}`, userId }, transaction);
  }

  // Refund: the cancelled lines, or everything not yet refunded when nothing is left (shipping included).
  const refund = await refundCancelled({ order, items, remaining, actor, by, reason, userId, now }, transaction);
  // The customer hears what was cancelled and about the refund; the sellers concerned are told not to ship (a seller who
  // cancelled already knows).
  const key = [...wanted].sort().join(',');
  const told = { CUSTOMER: 'Cancelled at your request', SELLER: `The seller could not fulfil it: ${reason}` }[actor] ?? reason;
  await notify('order.cancelled', { orderId, itemIds: wanted, reason: told, refundMinor: refund?.amountMinor ?? 0, key }, transaction);
  if (actor !== 'SELLER') await notify('order.cancelled_for_seller', { orderId, itemIds: wanted, reason: actor === 'CUSTOMER' ? `Cancelled by the customer: ${reason}` : reason, key }, transaction);
  return refund?.id ?? null;
}

async function refundCancelled({ order, items, remaining, actor, by, reason, userId, now }, transaction) {
  const orderId = order.id;
  const payment = await models.Payment.findOne({ where: { orderId, status: 'CAPTURED' }, order: [['capturedAt', 'ASC']], transaction, lock: transaction.LOCK.UPDATE });
  if (!payment) return null;
  const [{ committed }] = await select("SELECT coalesce(sum(amount_minor), 0)::int AS committed FROM refunds WHERE payment_id = :id AND status NOT IN ('REJECTED','FAILED')", { id: payment.id }, transaction);
  const open = payment.amountMinor - committed;
  const amount = Math.min(remaining ? items.reduce((n, i) => n + i.lineTotalMinor, 0) : open, open);
  if (amount <= 0) return null;
  const refund = await models.Refund.create({
    paymentId: payment.id, orderId, orderItemId: items.length === 1 ? items[0].id : null, amountMinor: amount, status: 'APPROVED', initiatedBy: actor,
    requestedBy: userId, decidedAt: now, reason: `Cancelled by ${by}: ${reason}`,
  }, { transaction });
  await history(orderId, { from: null, to: remaining ? order.status : 'CANCELLED', note: `Refund of ₹${(amount / 100).toFixed(2)} started.`, userId }, transaction);
  return refund;
}

/** Sends a refund created by cancelPaidItems (after commit). A failed attempt is retried by the payment sweeper. */
export const sendRefundLater = (refundId) => (refundId ? sendRefund(refundId).catch(() => {}) : Promise.resolve());

/** Cancels the whole order (itemIds omitted) or some of its items. Returns the updated order and the refund started. */
export async function cancelByCustomer(userId, orderId, { itemIds = null, reason }) {
  const first = await ownOrder(userId, orderId);
  if (first.status === 'PENDING_PAYMENT') {
    if (itemIds?.length) throw new ApiError(409, 'NOT_CANCELLABLE', 'An unpaid order is cancelled as a whole.');
    await cancelUnpaidOrder(orderId, { reason: `Cancelled by the customer: ${reason}`, actor: 'CUSTOMER', userId });
    return { order: await customerOrder(userId, orderId), refund: null };
  }

  const refundId = await sequelize.transaction(async (transaction) => {
    const order = await ownOrder(userId, orderId, transaction, true);
    if (order.status === 'CANCELLED') throw new ApiError(409, 'NOT_CANCELLABLE', 'This order is already cancelled.');
    const wanted = itemIds?.length ? itemIds : await cancellableItemIds(orderId, transaction);
    return cancelPaidItems(order, wanted, { actor: 'CUSTOMER', reason, userId }, transaction);
  });
  await sendRefundLater(refundId);
  return { order: await customerOrder(userId, orderId), refund: refundId ? (await models.Refund.findByPk(refundId)).get({ plain: true }) : null };
}
