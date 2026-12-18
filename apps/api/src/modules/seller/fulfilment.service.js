import { UniqueConstraintError } from 'sequelize';
import { models, sequelize } from '../../db/models/index.js';
import { mediaUrl } from '../../integrations/mediaStore.js';
import { ApiError } from '../../utils/ApiError.js';
import { recordAudit } from '../audit/audit.service.js';
import { addOrderHistory, FINAL, notifyShipment, rollUp, updateShipment as staffUpdateShipment } from '../backoffice/orders.service.js';
import { like, one, page, rows } from '../backoffice/shared.js';
import { cancelPaidItems, sendRefundLater } from '../checkout/orders.service.js';

/**
 * A seller's orders: their own fulfilment group (seller order) inside each customer order, and nothing else.
 *
 *   PENDING (new) -> ACCEPTED (confirmed, being prepared) -> PACKED (ready to ship) -> SHIPPED (dispatched) -> DELIVERED
 *   PENDING / ACCEPTED / PACKED -> CANCELLED (by the seller, with a reason; the customer is refunded automatically)
 *
 * Isolation: every query has `seller_id = :sellerId`, where sellerId comes from the signed-in membership (requireSeller),
 * never from the request. Another seller's order is "not found". Unpaid orders are not shown (they may never be paid).
 * Customer data: the delivery name, phone and address (needed to ship) while the order is open. Never the customer's
 * account, e-mail, other sellers' items, the order total or any payment detail.
 */

// Paid (or cash on delivery) orders only: unpaid ones may never be paid and their stock is only held.
const VISIBLE = `o.status <> 'PENDING_PAYMENT' AND NOT (o.status = 'CANCELLED' AND o.payment_status IN ('PENDING','FAILED'))`;
const OPEN = ['PENDING', 'ACCEPTED', 'PACKED'];
export const SELLER_SHIPMENT_STATUSES = ['IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED'];
export const CANCEL_REASONS = {
  OUT_OF_STOCK: 'Out of stock',
  CANNOT_MAKE_IN_TIME: 'Cannot be made in time',
  CANNOT_DELIVER: 'Cannot deliver to this address',
  OTHER: 'Other reason',
};

const image = (key) => (key ? mediaUrl(key.replace(/\.webp$/, '-sm.webp')) : null);

export async function listOrders(sellerId, { status, q, page: p, pageSize }) {
  const where = ['so.seller_id = :sellerId', VISIBLE];
  const r = { sellerId };
  if (status === 'OPEN') where.push(`so.status IN ('PENDING','ACCEPTED','PACKED')`);
  else if (status) { where.push('so.status = :status'); r.status = status; }
  if (q) { where.push('o.order_number ILIKE :like'); r.like = like(q); }
  const [result, counts] = await Promise.all([
    page(
      `so.id, so.status, so.total_minor, so.created_at, so.accepted_at, so.packed_at, o.order_number, o.placed_at, a.city, a.state,
       (SELECT count(*)::int FROM order_items i WHERE i.seller_order_id = so.id AND i.status = 'ACTIVE') AS item_count,
       (SELECT coalesce(sum(i.quantity), 0)::int FROM order_items i WHERE i.seller_order_id = so.id AND i.status = 'ACTIVE') AS units,
       (SELECT i.title_snapshot FROM order_items i WHERE i.seller_order_id = so.id ORDER BY i.created_at, i.id LIMIT 1) AS first_item,
       (SELECT i.image_key_snapshot FROM order_items i WHERE i.seller_order_id = so.id ORDER BY i.created_at, i.id LIMIT 1) AS first_image,
       (SELECT count(*)::int FROM return_requests rr WHERE rr.order_id = o.id AND rr.seller_id = so.seller_id AND rr.status = 'REQUESTED') AS open_returns`,
      `FROM seller_orders so JOIN orders o ON o.id = so.order_id
       LEFT JOIN order_addresses a ON a.order_id = o.id AND a.address_type = 'SHIPPING'`,
      where, r,
      {
        page: p, pageSize, orderBy: 'o.placed_at DESC NULLS LAST, so.id',
        map: (x) => ({
          id: x.id, orderNumber: x.order_number, status: x.status, placedAt: x.placed_at, totalMinor: x.total_minor, itemCount: x.item_count, units: x.units,
          firstItem: x.first_item, imageUrl: image(x.first_image), city: x.city, state: x.state, acceptedAt: x.accepted_at, packedAt: x.packed_at, openReturns: x.open_returns,
        }),
      },
    ),
    statusCounts(sellerId),
  ]);
  return { ...result, statusCounts: counts };
}

export async function statusCounts(sellerId) {
  const list = await rows(
    `SELECT so.status, count(*)::int AS n FROM seller_orders so JOIN orders o ON o.id = so.order_id WHERE so.seller_id = :sellerId AND ${VISIBLE} GROUP BY so.status`,
    { sellerId },
  );
  return Object.fromEntries(list.map((x) => [x.status, x.n]));
}

async function ownSellerOrder(sellerId, id, transaction, lock = false) {
  const so = await one(
    `SELECT so.id, so.order_id FROM seller_orders so JOIN orders o ON o.id = so.order_id WHERE so.id = :id AND so.seller_id = :sellerId AND ${VISIBLE}`,
    { id, sellerId },
    transaction,
  );
  if (!so) throw ApiError.notFound('Order not found.');
  if (!lock) return so;
  // Lock order then seller order, the same order every other writer uses.
  const order = await models.Order.findByPk(so.order_id, { transaction, lock: transaction.LOCK.UPDATE });
  const sellerOrder = await models.SellerOrder.findOne({ where: { id, sellerId }, transaction, lock: transaction.LOCK.UPDATE });
  return { order, sellerOrder };
}

export async function getOrder(sellerId, id) {
  await ownSellerOrder(sellerId, id);
  const so = await models.SellerOrder.findOne({
    where: { id, sellerId },
    include: [
      { model: models.Order, as: 'order', attributes: ['id', 'orderNumber', 'placedAt', 'status', 'customerNote'] },
      { model: models.OrderItem, as: 'orderItems' },
      { model: models.Shipment, as: 'shipments', include: [{ model: models.ShipmentEvent, as: 'shipmentEvents' }] },
    ],
    order: [[{ model: models.OrderItem, as: 'orderItems' }, 'createdAt', 'ASC']],
  });
  const [shipTo, timeline, orderReturns] = await Promise.all([
    models.OrderAddress.findOne({ where: { orderId: so.orderId, addressType: 'SHIPPING' } }),
    // Only this seller's part of the history: notes about other sellers or about payments stay out.
    rows(
      `SELECT h.from_status, h.to_status, h.note, h.created_at FROM order_status_history h
        WHERE h.seller_order_id = :id ORDER BY h.created_at, h.id`,
      { id },
    ),
    rows(
      `SELECT rr.id, rr.return_number, rr.order_item_id, rr.quantity, rr.reason_code, rr.status, rr.created_at
         FROM return_requests rr WHERE rr.order_id = :orderId AND rr.seller_id = :sellerId ORDER BY rr.created_at`,
      { orderId: so.orderId, sellerId },
    ),
  ]);
  const active = so.orderItems.filter((i) => i.status === 'ACTIVE');
  const openShipment = so.shipments.find((s) => !FINAL.includes(s.status));
  const handedOver = so.shipments.some((s) => !['PENDING', 'LABEL_CREATED', 'CANCELLED'].includes(s.status));
  const closed = so.status === 'CANCELLED';
  return {
    id: so.id,
    orderNumber: so.order.orderNumber,
    placedAt: so.order.placedAt,
    status: so.status,
    acceptedAt: so.acceptedAt,
    packedAt: so.packedAt,
    cancelledAt: so.cancelledAt,
    cancellationReason: so.cancellationReason,
    cancelledBy: so.cancelledBy,
    subtotalMinor: so.subtotalMinor,
    discountMinor: so.discountMinor,
    shippingMinor: so.shippingMinor,
    totalMinor: so.totalMinor,
    customerNote: so.order.customerNote,
    items: so.orderItems.map((i) => ({
      id: i.id, title: i.titleSnapshot, variant: i.variantTitleSnapshot, sku: i.skuSnapshot, imageUrl: image(i.imageKeySnapshot), productId: i.productId,
      unitPriceMinor: i.unitPriceMinor, quantity: i.quantity, discountMinor: i.discountMinor, lineTotalMinor: i.lineTotalMinor, status: i.status,
    })),
    // Needed to pack and ship; not shown once this part of the order is cancelled.
    shipTo: closed || !shipTo ? null : {
      fullName: shipTo.fullName, phone: shipTo.phone, line1: shipTo.line1, line2: shipTo.line2, landmark: shipTo.landmark, city: shipTo.city, state: shipTo.state, pincode: shipTo.pincode,
    },
    shipments: so.shipments
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((s) => ({
        id: s.id, status: s.status, carrier: s.carrier, trackingNumber: s.trackingNumber, trackingUrl: s.trackingUrl, shippedAt: s.shippedAt, deliveredAt: s.deliveredAt,
        events: s.shipmentEvents.sort((a, b) => a.occurredAt - b.occurredAt).map((e) => ({ status: e.status, description: e.description, location: e.location, occurredAt: e.occurredAt })),
      })),
    timeline: timeline.map((h) => ({ from: h.from_status, to: h.to_status, note: h.note, at: h.created_at })),
    returns: orderReturns.map((x) => ({ id: x.id, returnNumber: x.return_number, orderItemId: x.order_item_id, quantity: x.quantity, reasonCode: x.reason_code, status: x.status, createdAt: x.created_at })),
    actions: {
      accept: so.status === 'PENDING',
      pack: so.status === 'ACCEPTED',
      dispatch: ['ACCEPTED', 'PACKED'].includes(so.status) && active.length > 0 && !handedOver,
      cancel: OPEN.includes(so.status) && active.length > 0 && !handedOver,
      updateShipment: Boolean(openShipment && handedOver),
    },
  };
}

function step(sellerOrder, allowed, verb) {
  if (!allowed.includes(sellerOrder.status)) {
    const now = { PENDING: 'new', ACCEPTED: 'confirmed', PACKED: 'ready to ship', SHIPPED: 'dispatched', DELIVERED: 'delivered', CANCELLED: 'cancelled' }[sellerOrder.status];
    throw new ApiError(409, 'INVALID_TRANSITION', `This order is ${now}, so it cannot be ${verb}.`);
  }
}

/** Confirms a new order: the seller will make or pack it. */
export async function acceptOrder(req, sellerId, id) {
  const userId = req.auth.userId;
  await sequelize.transaction(async (transaction) => {
    const { order, sellerOrder } = await ownSellerOrder(sellerId, id, transaction, true);
    step(sellerOrder, ['PENDING'], 'confirmed');
    await sellerOrder.update({ status: 'ACCEPTED', acceptedAt: new Date() }, { transaction });
    await addOrderHistory(order.id, { from: 'PENDING', to: 'ACCEPTED', sellerOrderId: id, note: 'Confirmed by the seller', userId }, transaction);
    if (order.status === 'CONFIRMED') {
      await order.update({ status: 'PROCESSING' }, { transaction });
      await addOrderHistory(order.id, { from: 'CONFIRMED', to: 'PROCESSING', note: 'A seller is preparing the order', userId }, transaction);
    }
    await recordAudit(req, { action: 'seller_order.accept', entityType: 'seller_order', entityId: id, before: { status: 'PENDING' }, after: { status: 'ACCEPTED' } }, { transaction });
  });
  return getOrder(sellerId, id);
}

/** Packed and waiting for the courier. */
export async function packOrder(req, sellerId, id) {
  const userId = req.auth.userId;
  await sequelize.transaction(async (transaction) => {
    const { order, sellerOrder } = await ownSellerOrder(sellerId, id, transaction, true);
    step(sellerOrder, ['ACCEPTED'], 'marked ready to ship');
    await sellerOrder.update({ status: 'PACKED', packedAt: new Date() }, { transaction });
    await addOrderHistory(order.id, { from: 'ACCEPTED', to: 'PACKED', sellerOrderId: id, note: 'Packed and ready to ship', userId }, transaction);
    await recordAudit(req, { action: 'seller_order.pack', entityType: 'seller_order', entityId: id, before: { status: 'ACCEPTED' }, after: { status: 'PACKED' } }, { transaction });
  });
  return getOrder(sellerId, id);
}

/**
 * Hands the parcel to a courier: records the courier, tracking number and link, and moves this part of the order (and
 * the customer's order) to shipped. A shipment that staff created earlier and that has not moved yet is reused.
 */
export async function dispatchOrder(req, sellerId, id, { carrier, trackingNumber, trackingUrl, note }) {
  const userId = req.auth.userId;
  try {
    await sequelize.transaction(async (transaction) => {
      const { order, sellerOrder } = await ownSellerOrder(sellerId, id, transaction, true);
      step(sellerOrder, ['ACCEPTED', 'PACKED'], 'dispatched');
      const items = await models.OrderItem.findAll({ where: { sellerOrderId: id, status: 'ACTIVE' }, transaction });
      if (!items.length) throw new ApiError(409, 'INVALID_TRANSITION', 'Nothing is left to ship in this order.');
      const now = new Date();
      const fields = { carrier, trackingNumber: trackingNumber ?? null, trackingUrl: trackingUrl ?? null, status: 'PICKED_UP', shippedAt: now };
      let shipment = await models.Shipment.findOne({ where: { sellerOrderId: id, sellerId, status: ['PENDING', 'LABEL_CREATED'] }, transaction, lock: transaction.LOCK.UPDATE });
      if (shipment) {
        await shipment.update(fields, { transaction });
        await models.ShipmentItem.destroy({ where: { shipmentId: shipment.id }, transaction });
      } else {
        shipment = await models.Shipment.create({ orderId: order.id, sellerOrderId: id, sellerId, ...fields }, { transaction });
      }
      await models.ShipmentItem.bulkCreate(items.map((i) => ({ shipmentId: shipment.id, orderItemId: i.id, quantity: i.quantity })), { transaction });
      await models.ShipmentEvent.create({ shipmentId: shipment.id, status: 'PICKED_UP', description: note || `Handed to ${carrier}`, occurredAt: now }, { transaction });
      if (sellerOrder.status === 'ACCEPTED') await sellerOrder.update({ packedAt: now }, { transaction });
      await rollUp(order, userId, transaction);
      await recordAudit(req, { action: 'seller_order.dispatch', entityType: 'shipment', entityId: shipment.id, after: { sellerOrderId: id, carrier, trackingNumber, trackingUrl } }, { transaction });
      await notifyShipment(shipment.id, 'PENDING', 'PICKED_UP', transaction);
    });
  } catch (error) {
    if (error instanceof UniqueConstraintError) throw ApiError.validation({ trackingNumber: 'This tracking number is already used for another parcel with this courier.' });
    throw error;
  }
  return getOrder(sellerId, id);
}

/** Dispatch updates after hand-over (in transit, out for delivery, delivered, delivery failed) and tracking corrections. */
export async function updateShipment(req, sellerId, id, shipmentId, input) {
  await ownSellerOrder(sellerId, id);
  // seller_id on a shipment never changes, so this ownership check cannot be raced.
  const shipment = await models.Shipment.findOne({ where: { id: shipmentId, sellerOrderId: id, sellerId } });
  if (!shipment) throw ApiError.notFound('Shipment not found.');
  if (['PENDING', 'LABEL_CREATED'].includes(shipment.status)) throw new ApiError(409, 'INVALID_TRANSITION', 'Dispatch the order first.');
  try {
    await staffUpdateShipment(req, shipmentId, { ...input, status: input.status ?? shipment.status, description: input.note ?? (input.status ? null : 'Tracking details updated') });
  } catch (error) {
    if (error instanceof UniqueConstraintError) throw ApiError.validation({ trackingNumber: 'This tracking number is already used for another parcel with this courier.' });
    throw error;
  }
  return getOrder(sellerId, id);
}

/**
 * Cancels the seller's items that have not been handed to a courier (all of them, or `itemIds`). The customer gets the
 * money for those items back automatically. The units go back on the shelf only when `restock` is true.
 */
export async function cancelOrder(req, sellerId, id, { reason, note, itemIds, restock = false }) {
  const userId = req.auth.userId;
  const text = reason === 'OTHER' ? note : `${CANCEL_REASONS[reason]}${note ? `: ${note}` : ''}`;
  const refundId = await sequelize.transaction(async (transaction) => {
    const { order, sellerOrder } = await ownSellerOrder(sellerId, id, transaction, true);
    step(sellerOrder, OPEN, 'cancelled');
    const own = await models.OrderItem.findAll({ where: { sellerOrderId: id, sellerId, status: 'ACTIVE' }, transaction });
    const ownIds = own.map((i) => i.id);
    if (itemIds?.some((x) => !ownIds.includes(x))) throw ApiError.validation({ itemIds: 'Choose items from this order that are not cancelled yet.' });
    const wanted = itemIds?.length ? itemIds : ownIds;
    const refund = await cancelPaidItems(order, wanted, { actor: 'SELLER', reason: text, userId, restock }, transaction);
    await recordAudit(req, { action: 'seller_order.cancel', entityType: 'seller_order', entityId: id, before: { status: sellerOrder.status }, after: { itemIds: wanted, reason, note, restock, refundId: refund } }, { transaction });
    return refund;
  });
  await sendRefundLater(refundId);
  return getOrder(sellerId, id);
}
