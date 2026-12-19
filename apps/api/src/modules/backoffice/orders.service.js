import { Op } from 'sequelize';
import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { recordAudit } from '../audit/audit.service.js';
import { releaseReservation } from '../catalogue/inventory.service.js';
import { like, one, page, rows } from './shared.js';
import { notify } from '../notifications/notify.service.js';

/**
 * Order operations for staff. Checkout (the commerce phase) creates orders; this module views and runs them:
 * cancellation, shipments and their status, and the history of every change. Returns and refunds: returns.service.js.
 */

export const CANCELLABLE = ['PENDING_PAYMENT', 'CONFIRMED', 'PROCESSING'];

const ORDER_FROM = `
  FROM orders o
  LEFT JOIN users u ON u.id = o.customer_id`;

export function listOrders({ q, status, paymentStatus, paymentMethod, sellerId, from, to, page: p, pageSize }) {
  const where = ['o.placed_at IS NOT NULL'];
  const r = {};
  // Customer matches as a sub-select (not an OR across the join), so each side can use its trigram index (migration 0019).
  if (q) { where.push('(o.order_number ILIKE :like OR o.guest_email ILIKE :like OR o.customer_id IN (SELECT id FROM users WHERE full_name ILIKE :like OR email ILIKE :like OR phone LIKE :like))'); r.like = like(q); }
  if (status?.length) { where.push('o.status IN (:status)'); r.status = status; }
  if (paymentStatus) { where.push('o.payment_status = :paymentStatus'); r.paymentStatus = paymentStatus; }
  if (paymentMethod) { where.push('o.payment_method = :paymentMethod'); r.paymentMethod = paymentMethod; }
  if (sellerId) { where.push('EXISTS (SELECT 1 FROM seller_orders so WHERE so.order_id = o.id AND so.seller_id = :sellerId)'); r.sellerId = sellerId; }
  // Whole days in India time: the boundaries are local midnights converted to UTC.
  if (from) { where.push("o.placed_at >= (CAST(:from AS timestamp) AT TIME ZONE 'Asia/Kolkata')"); r.from = from; }
  if (to) { where.push("o.placed_at < ((CAST(:to AS timestamp) + interval '1 day') AT TIME ZONE 'Asia/Kolkata')"); r.to = to; }
  return page(
    `o.id, o.order_number, o.status, o.payment_status, o.payment_method, o.total_minor, o.placed_at, coalesce(u.full_name, o.guest_email) AS customer, u.id AS customer_id,
     (SELECT count(*)::int FROM order_items i WHERE i.order_id = o.id) AS items,
     (SELECT count(*)::int FROM seller_orders so WHERE so.order_id = o.id) AS sellers,
     (SELECT count(*)::int FROM return_requests rr WHERE rr.order_id = o.id AND rr.status IN ('REQUESTED','APPROVED','RECEIVED')) AS open_returns`,
    ORDER_FROM, where, r,
    {
      page: p, pageSize, orderBy: 'o.placed_at DESC, o.id',
      map: (o) => ({
        id: o.id, orderNumber: o.order_number, status: o.status, paymentStatus: o.payment_status, paymentMethod: o.payment_method, totalMinor: o.total_minor,
        placedAt: o.placed_at, customer: { id: o.customer_id, name: o.customer }, items: o.items, sellers: o.sellers, openReturns: o.open_returns,
      }),
    },
  );
}

async function orderOr404(id, transaction, lock = false) {
  const order = await models.Order.findByPk(id, { transaction, ...(lock && { lock: transaction.LOCK.UPDATE }) });
  if (!order) throw ApiError.notFound('Order not found.');
  return order;
}

export async function getOrder(id) {
  const order = await orderOr404(id);
  const [customer, addresses, sellerOrders, items, shipments, events, payments, refunds, returns, history] = await Promise.all([
    order.customerId ? models.User.findByPk(order.customerId, { attributes: ['id', 'fullName', 'email', 'phone', 'status'] }) : null,
    models.OrderAddress.findAll({ where: { orderId: id } }),
    rows('SELECT so.*, s.display_name AS seller_name FROM seller_orders so JOIN sellers s ON s.id = so.seller_id WHERE so.order_id = :id ORDER BY s.display_name', { id }),
    models.OrderItem.findAll({ where: { orderId: id }, order: [['createdAt', 'ASC']] }),
    models.Shipment.findAll({ where: { orderId: id }, order: [['createdAt', 'ASC']] }),
    rows('SELECT e.* FROM shipment_events e JOIN shipments s ON s.id = e.shipment_id WHERE s.order_id = :id ORDER BY e.occurred_at DESC', { id }),
    models.Payment.findAll({ where: { orderId: id }, order: [['createdAt', 'ASC']] }),
    rows('SELECT r.*, u.full_name AS requested_by_name, a.full_name AS approved_by_name FROM refunds r LEFT JOIN users u ON u.id = r.requested_by LEFT JOIN users a ON a.id = r.approved_by WHERE r.order_id = :id ORDER BY r.created_at', { id }),
    models.ReturnRequest.findAll({ where: { orderId: id }, order: [['createdAt', 'ASC']] }),
    rows('SELECT h.*, u.full_name AS actor FROM order_status_history h LEFT JOIN users u ON u.id = h.actor_user_id WHERE h.order_id = :id ORDER BY h.created_at DESC, h.id DESC', { id }),
  ]);
  const captured = payments.filter((p) => p.status === 'CAPTURED').reduce((n, p) => n + p.amountMinor, 0);
  const refundCommitted = refunds.filter((r) => !['REJECTED', 'FAILED'].includes(r.status)).reduce((n, r) => n + r.amount_minor, 0);
  const address = (type) => {
    const a = addresses.find((x) => x.addressType === type);
    return a && { fullName: a.fullName, phone: a.phone, line1: a.line1, line2: a.line2, landmark: a.landmark, city: a.city, state: a.state, pincode: a.pincode };
  };
  return {
    id: order.id, orderNumber: order.orderNumber, status: order.status, paymentStatus: order.paymentStatus, paymentMethod: order.paymentMethod,
    subtotalMinor: order.subtotalMinor, discountMinor: order.discountMinor, shippingMinor: order.shippingMinor, taxMinor: order.taxMinor, totalMinor: order.totalMinor,
    couponCode: order.couponCodeSnapshot, customerNote: order.customerNote, cancellationReason: order.cancellationReason, placedAt: order.placedAt, cancelledAt: order.cancelledAt,
    canCancel: CANCELLABLE.includes(order.status),
    customer: customer ? { id: customer.id, name: customer.fullName, email: customer.email, phone: customer.phone, status: customer.status } : { id: null, name: 'Guest', email: order.guestEmail, phone: order.guestPhone },
    shippingAddress: address('SHIPPING'),
    billingAddress: address('BILLING'),
    sellerOrders: sellerOrders.map((so) => ({
      id: so.id, sellerId: so.seller_id, sellerName: so.seller_name, status: so.status, subtotalMinor: so.subtotal_minor, shippingMinor: so.shipping_minor, totalMinor: so.total_minor,
      items: items.filter((i) => i.sellerOrderId === so.id).map((i) => ({
        id: i.id, productId: i.productId, variantId: i.variantId, title: i.titleSnapshot, variant: i.variantTitleSnapshot, sku: i.skuSnapshot, unitPriceMinor: i.unitPriceMinor,
        quantity: i.quantity, discountMinor: i.discountMinor, lineTotalMinor: i.lineTotalMinor, status: i.status,
      })),
      shipments: shipments.filter((s) => s.sellerOrderId === so.id).map((s) => ({
        id: s.id, status: s.status, carrier: s.carrier, trackingNumber: s.trackingNumber, trackingUrl: s.trackingUrl, shippedAt: s.shippedAt, deliveredAt: s.deliveredAt,
        estimatedDeliveryAt: s.estimatedDeliveryAt,
        events: events.filter((e) => e.shipment_id === s.id).map((e) => ({ id: e.id, status: e.status, description: e.description, location: e.location, at: e.occurred_at })),
      })),
    })),
    payments: payments.map((p) => ({ id: p.id, provider: p.provider, method: p.method, status: p.status, amountMinor: p.amountMinor, providerPaymentId: p.providerPaymentId, capturedAt: p.capturedAt, failureReason: p.failureReason })),
    capturedMinor: captured,
    refundableMinor: Math.max(captured - refundCommitted, 0),
    refunds: refunds.map(toRefund),
    returns: returns.map(toReturn),
    history: history.map((h) => ({ id: h.id, from: h.from_status, to: h.to_status, note: h.note, sellerOrderId: h.seller_order_id, actor: h.actor ?? 'System', at: h.created_at })),
  };
}

export const toRefund = (r) => ({
  id: r.id, orderId: r.order_id ?? r.orderId, orderItemId: r.order_item_id ?? r.orderItemId, amountMinor: r.amount_minor ?? r.amountMinor, reason: r.reason, status: r.status,
  reference: r.provider_refund_id ?? r.providerRefundId, decisionNote: r.decision_note ?? r.decisionNote, failureReason: r.failure_reason ?? r.failureReason,
  requestedById: r.requested_by ?? r.requestedBy ?? null, requestedBy: r.requested_by_name ?? null, approvedBy: r.approved_by_name ?? null, createdAt: r.created_at ?? r.createdAt, completedAt: r.completed_at ?? r.completedAt,
});
export const toReturn = (r) => ({
  id: r.id, returnNumber: r.returnNumber, orderItemId: r.orderItemId, sellerId: r.sellerId, quantity: r.quantity, reasonCode: r.reasonCode, reasonText: r.reasonText,
  status: r.status, decisionNote: r.decisionNote, decidedAt: r.decidedAt, receivedAt: r.receivedAt, closedAt: r.closedAt, refundId: r.refundId, createdAt: r.createdAt,
});

export async function addOrderHistory(orderId, { from, to, note, sellerOrderId = null, userId }, transaction) {
  await models.OrderStatusHistory.create({ orderId, sellerOrderId, fromStatus: from, toStatus: to, note, actorUserId: userId ?? null }, { transaction });
}

/** Puts committed (sold) units back on the shelf and releases units still held, for an order that will not ship. */
async function restoreStock(orderId, orderNumber, userId, transaction) {
  const reservations = await models.StockReservation.findAll({ where: { orderId }, transaction });
  for (const r of reservations.filter((x) => x.status === 'ACTIVE')) await releaseReservation(r.id, { transaction, userId });
  for (const r of reservations.filter((x) => x.status === 'COMMITTED')) {
    const [stock] = await rows('UPDATE inventory_items SET on_hand = on_hand + :q WHERE variant_id = :v RETURNING on_hand', { q: r.quantity, v: r.variantId }, transaction);
    if (stock) {
      await models.InventoryMovement.create(
        { variantId: r.variantId, movementType: 'RETURN', quantityDelta: r.quantity, onHandAfter: stock.on_hand, referenceType: 'ORDER', referenceId: orderId, note: `Order ${orderNumber} cancelled`, createdBy: userId },
        { transaction },
      );
    }
  }
}

/**
 * Cancels a whole order before anything has shipped. Held stock is released, sold stock goes back on the shelf, and a paid
 * order gets a full refund request (finance approves and completes it in the refund workflow).
 */
export async function cancelOrder(req, id, { reason }) {
  const userId = req.auth.userId;
  return sequelize.transaction(async (transaction) => {
    const order = await orderOr404(id, transaction, true);
    if (!CANCELLABLE.includes(order.status)) throw new ApiError(409, 'NOT_CANCELLABLE', `A ${order.status.toLowerCase().replace(/_/g, ' ')} order cannot be cancelled. Use a return instead.`);
    const shipped = await one("SELECT count(*)::int AS n FROM shipments WHERE order_id = :id AND status NOT IN ('PENDING','LABEL_CREATED','CANCELLED')", { id }, transaction);
    if (shipped.n) throw new ApiError(409, 'NOT_CANCELLABLE', 'Part of this order has already been handed to a courier. Use a return instead.');
    const from = order.status;
    await order.update({ status: 'CANCELLED', cancelledAt: new Date(), cancellationReason: reason }, { transaction });
    await models.SellerOrder.update({ status: 'CANCELLED', cancelledAt: new Date(), cancellationReason: reason, cancelledBy: 'STAFF' }, { where: { orderId: id, status: { [Op.ne]: 'CANCELLED' } }, transaction });
    await models.OrderItem.update({ status: 'CANCELLED' }, { where: { orderId: id, status: 'ACTIVE' }, transaction });
    await models.Shipment.update({ status: 'CANCELLED' }, { where: { orderId: id }, transaction });
    await restoreStock(id, order.orderNumber, userId, transaction);

    let refund = null;
    const payment = await models.Payment.findOne({ where: { orderId: id, status: 'CAPTURED' }, transaction });
    if (payment) {
      const [{ committed }] = await rows("SELECT coalesce(sum(amount_minor), 0)::int AS committed FROM refunds WHERE order_id = :id AND status NOT IN ('REJECTED','FAILED')", { id }, transaction);
      const amount = payment.amountMinor - committed;
      if (amount > 0) {
        refund = await models.Refund.create({ paymentId: payment.id, orderId: id, amountMinor: amount, reason: `Order cancelled: ${reason}`, status: 'REQUESTED', requestedBy: userId }, { transaction });
      }
    }
    await addOrderHistory(id, { from, to: 'CANCELLED', note: reason, userId }, transaction);
    await recordAudit(req, { action: 'order.cancel', entityType: 'order', entityId: id, before: { status: from }, after: { status: 'CANCELLED', reason, refundRequestedMinor: refund?.amountMinor ?? 0 } }, { transaction });
    await notify('order.cancelled', { orderId: id, reason, refundMinor: refund?.amountMinor ?? 0, key: 'staff' }, transaction);
    await notify('order.cancelled_for_seller', { orderId: id, reason: `Cancelled by Sakhi Cart: ${reason}`, key: 'staff' }, transaction);
    return { id, status: 'CANCELLED', refundRequestedMinor: refund?.amountMinor ?? 0 };
  });
}

// ---- Shipments -----------------------------------------------------------------------------------------------------

export const SHIPMENT_FLOW = ['PENDING', 'LABEL_CREATED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED'];
export const FINAL = ['DELIVERED', 'RTO_DELIVERED', 'CANCELLED'];

/** Seller-order and order status follow their shipments: any handed over = shipped; all delivered = delivered. */
export async function rollUp(order, userId, transaction) {
  const sos = await rows(
    `SELECT so.id, so.status,
            count(s.id) FILTER (WHERE s.status NOT IN ('PENDING','LABEL_CREATED','CANCELLED'))::int AS moving,
            count(s.id) FILTER (WHERE s.status = 'DELIVERED')::int AS delivered,
            count(s.id) FILTER (WHERE s.status <> 'CANCELLED')::int AS total
       FROM seller_orders so LEFT JOIN shipments s ON s.seller_order_id = so.id
      WHERE so.order_id = :id GROUP BY so.id, so.status`,
    { id: order.id },
    transaction,
  );
  for (const so of sos) {
    if (so.status === 'CANCELLED') continue;
    const next = so.total && so.delivered === so.total ? 'DELIVERED' : so.moving ? 'SHIPPED' : so.status;
    if (next !== so.status) {
      await models.SellerOrder.update({ status: next }, { where: { id: so.id }, transaction });
      await addOrderHistory(order.id, { from: so.status, to: next, sellerOrderId: so.id, userId }, transaction);
      so.status = next;
    }
  }
  const live = sos.filter((s) => s.status !== 'CANCELLED');
  if (!live.length || order.status === 'CANCELLED') return;
  const delivered = live.filter((s) => s.status === 'DELIVERED').length;
  const shipped = live.filter((s) => ['SHIPPED', 'DELIVERED'].includes(s.status)).length;
  const next = delivered === live.length ? 'DELIVERED' : delivered ? 'PARTIALLY_DELIVERED' : shipped === live.length ? 'SHIPPED' : shipped ? 'PARTIALLY_SHIPPED' : order.status;
  if (next !== order.status) {
    const from = order.status;
    await order.update({ status: next }, { transaction });
    await addOrderHistory(order.id, { from, to: next, userId }, transaction);
  }
}

/** Creates a shipment for one seller's part of the order (all its active items unless `items` are given). */
export async function createShipment(req, orderId, sellerOrderId, input) {
  const userId = req.auth.userId;
  return sequelize.transaction(async (transaction) => {
    const order = await orderOr404(orderId, transaction, true);
    if (['CANCELLED', 'PENDING_PAYMENT'].includes(order.status)) throw ApiError.conflict('This order cannot be shipped.');
    const so = await models.SellerOrder.findOne({ where: { id: sellerOrderId, orderId }, transaction });
    if (!so) throw ApiError.notFound('Seller order not found.');
    if (so.status === 'CANCELLED') throw ApiError.conflict('This part of the order is cancelled.');
    const items = await models.OrderItem.findAll({ where: { sellerOrderId, status: 'ACTIVE' }, transaction });
    const shipment = await models.Shipment.create(
      { orderId, sellerOrderId, sellerId: so.sellerId, carrier: input.carrier, trackingNumber: input.trackingNumber ?? null, trackingUrl: input.trackingUrl ?? null, status: input.trackingNumber ? 'LABEL_CREATED' : 'PENDING' },
      { transaction },
    );
    await models.ShipmentItem.bulkCreate(items.map((i) => ({ shipmentId: shipment.id, orderItemId: i.id, quantity: i.quantity })), { transaction });
    await models.ShipmentEvent.create({ shipmentId: shipment.id, status: shipment.status, description: 'Shipment created', occurredAt: new Date() }, { transaction });
    if (order.status === 'CONFIRMED') {
      await order.update({ status: 'PROCESSING' }, { transaction });
      await addOrderHistory(orderId, { from: 'CONFIRMED', to: 'PROCESSING', note: 'Shipment created', userId }, transaction);
    }
    await recordAudit(req, { action: 'shipment.create', entityType: 'shipment', entityId: shipment.id, after: { orderId, sellerOrderId, carrier: input.carrier, trackingNumber: input.trackingNumber } }, { transaction });
    return { id: shipment.id, status: shipment.status };
  });
}

/** Tells the customer when a parcel leaves the seller, and about delivery milestones (each once per shipment). */
export async function notifyShipment(shipmentId, from, to, transaction) {
  if (from === to) return;
  const handedOver = ['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED'];
  if (handedOver.includes(to) && !handedOver.includes(from)) await notify('shipment.dispatched', { shipmentId }, transaction);
  if (['OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED', 'RTO_INITIATED', 'RTO_DELIVERED'].includes(to)) await notify('shipment.delivery_update', { shipmentId, status: to }, transaction);
}

/** Records a shipment status change (manual until a courier integration exists). Delivery and dispatch roll up to the order. */
export async function updateShipment(req, shipmentId, { status, description, location, carrier, trackingNumber, trackingUrl }) {
  const userId = req.auth.userId;
  return sequelize.transaction(async (transaction) => {
    const shipment = await models.Shipment.findByPk(shipmentId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!shipment) throw ApiError.notFound('Shipment not found.');
    if (FINAL.includes(shipment.status)) throw ApiError.conflict(`This shipment is already ${shipment.status.toLowerCase().replace(/_/g, ' ')}.`);
    const from = shipment.status;
    if (SHIPMENT_FLOW.includes(status) && SHIPMENT_FLOW.includes(from) && SHIPMENT_FLOW.indexOf(status) < SHIPMENT_FLOW.indexOf(from)) {
      throw ApiError.conflict('A shipment cannot move backwards.');
    }
    const now = new Date();
    await shipment.update({
      status,
      ...(carrier !== undefined && { carrier }), ...(trackingNumber !== undefined && { trackingNumber }), ...(trackingUrl !== undefined && { trackingUrl }),
      ...(['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(status) && !shipment.shippedAt && { shippedAt: now }),
      ...(status === 'DELIVERED' && { deliveredAt: now }),
    }, { transaction });
    await models.ShipmentEvent.create({ shipmentId, status, description: description ?? null, location: location ?? null, occurredAt: now }, { transaction });
    const order = await models.Order.findByPk(shipment.orderId, { transaction, lock: transaction.LOCK.UPDATE });
    await rollUp(order, userId, transaction);
    await recordAudit(req, { action: 'shipment.update', entityType: 'shipment', entityId: shipmentId, before: { status: from }, after: { status, trackingNumber } }, { transaction });
    await notifyShipment(shipmentId, from, status, transaction);
    return { id: shipmentId, status, orderStatus: order.status };
  });
}
