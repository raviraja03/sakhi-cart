import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { recordAudit } from '../audit/audit.service.js';
import { paymentProvider } from '../../integrations/payments/index.js';
import { sendRefund } from '../checkout/payments.service.js';
import { addOrderHistory, toRefund, toReturn } from './orders.service.js';
import { like, page, rows } from './shared.js';
import { notify } from '../notifications/notify.service.js';

/**
 * Returns and refunds.
 *
 * Return:  REQUESTED -> APPROVED -> RECEIVED -> REFUNDED (when its refund completes)
 *          REQUESTED/APPROVED -> REJECTED (reason)        APPROVED/RECEIVED -> CLOSED (resolved without a refund)
 * Refund:  REQUESTED -> APPROVED -> COMPLETED (manual transfer reference; no payment gateway yet)
 *          REQUESTED/APPROVED -> REJECTED (reason)        APPROVED -> FAILED (reason; can be requested again)
 * Controls: refunds never exceed what was captured for the order; the person who requested a refund cannot approve it.
 */

const RETURNABLE_ORDER = ['SHIPPED', 'PARTIALLY_SHIPPED', 'PARTIALLY_DELIVERED', 'DELIVERED', 'COMPLETED'];
const OPEN_RETURN = ['REQUESTED', 'APPROVED', 'RECEIVED'];

// ---- Returns ---------------------------------------------------------------------------------------------------------

export function listReturns({ status, q, sellerId, page: p, pageSize }) {
  const where = [];
  const r = {};
  if (status === 'OPEN') where.push(`rr.status IN ('REQUESTED','APPROVED','RECEIVED')`);
  else if (status) { where.push('rr.status = :status'); r.status = status; }
  if (sellerId) { where.push('rr.seller_id = :sellerId'); r.sellerId = sellerId; }
  if (q) { where.push('(rr.return_number ILIKE :like OR o.order_number ILIKE :like OR u.full_name ILIKE :like)'); r.like = like(q); }
  return page(
    `rr.id, rr.return_number, rr.status, rr.reason_code, rr.quantity, rr.created_at, rr.order_id, o.order_number, i.title_snapshot, i.unit_price_minor, s.display_name AS seller, u.full_name AS customer`,
    'FROM return_requests rr JOIN orders o ON o.id = rr.order_id JOIN order_items i ON i.id = rr.order_item_id JOIN sellers s ON s.id = rr.seller_id LEFT JOIN users u ON u.id = rr.customer_id',
    where, r,
    {
      page: p, pageSize, orderBy: 'rr.created_at DESC, rr.id',
      map: (x) => ({
        id: x.id, returnNumber: x.return_number, status: x.status, reasonCode: x.reason_code, quantity: x.quantity, createdAt: x.created_at, orderId: x.order_id,
        orderNumber: x.order_number, item: x.title_snapshot, valueMinor: x.unit_price_minor * x.quantity, seller: x.seller, customer: x.customer,
      }),
    },
  );
}

/** Opens a return on the customer's behalf (support takes it by phone or e-mail until customers can request online). */
export async function createReturn(req, orderId, { orderItemId, quantity, reasonCode, reasonText }) {
  return sequelize.transaction(async (transaction) => {
    const order = await models.Order.findByPk(orderId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!order) throw ApiError.notFound('Order not found.');
    if (!RETURNABLE_ORDER.includes(order.status)) throw new ApiError(409, 'NOT_RETURNABLE', 'Only shipped or delivered orders can be returned. Cancel an order that has not shipped.');
    const item = await models.OrderItem.findOne({ where: { id: orderItemId, orderId }, transaction });
    if (!item) throw ApiError.validation({ orderItemId: 'Choose an item from this order.' });
    if (item.status !== 'ACTIVE') throw ApiError.conflict('This item was cancelled or already returned.');
    const [{ taken }] = await rows(`SELECT coalesce(sum(quantity), 0)::int AS taken FROM return_requests WHERE order_item_id = :id AND status NOT IN ('REJECTED')`, { id: orderItemId }, transaction);
    if (taken + quantity > item.quantity) throw ApiError.validation({ quantity: `Only ${item.quantity - taken} of this item can still be returned.` });
    const ret = await models.ReturnRequest.create(
      { orderId, orderItemId, sellerId: item.sellerId, customerId: order.customerId, quantity, reasonCode, reasonText: reasonText ?? null },
      { transaction },
    );
    await addOrderHistory(orderId, { from: null, to: order.status, note: `Return ${ret.returnNumber} requested: ${quantity} x ${item.titleSnapshot}`, userId: req.auth.userId }, transaction);
    await recordAudit(req, { action: 'return.create', entityType: 'return_request', entityId: ret.id, after: { orderId, orderItemId, quantity, reasonCode } }, { transaction });
    await notify('return.updated', { returnId: ret.id, status: 'REQUESTED', note: 'We will let you know as soon as it has been reviewed.' }, transaction);
    await notify('return.requested_for_seller', { returnId: ret.id }, transaction);
    return toReturn(ret);
  });
}

async function lockedReturn(id, transaction) {
  const ret = await models.ReturnRequest.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!ret) throw ApiError.notFound('Return not found.');
  return ret;
}

const RETURN_STEPS = {
  approve: { from: ['REQUESTED'], to: 'APPROVED' },
  reject: { from: ['REQUESTED', 'APPROVED'], to: 'REJECTED' },
  receive: { from: ['APPROVED'], to: 'RECEIVED' },
  close: { from: ['APPROVED', 'RECEIVED'], to: 'CLOSED' },
};

/**
 * Moves a return on. `receive` with restock=true puts the units back in stock (RETURN movement) when they are resaleable.
 * `refund` (from RECEIVED, or APPROVED when the item is not coming back) creates the refund for the returned value.
 */
export async function returnAction(req, id, action, { note, restock = false } = {}) {
  const userId = req.auth.userId;
  return sequelize.transaction(async (transaction) => {
    const ret = await lockedReturn(id, transaction);
    const step = RETURN_STEPS[action];
    if (!step.from.includes(ret.status)) throw new ApiError(409, 'INVALID_TRANSITION', `A ${ret.status.toLowerCase()} return cannot be ${{ approve: 'approved', reject: 'rejected', receive: 'received', close: 'closed' }[action]}.`);
    const from = ret.status;
    const now = new Date();
    await ret.update({
      status: step.to,
      ...(['approve', 'reject'].includes(action) && { decidedBy: userId, decidedAt: now, decisionNote: note ?? null }),
      ...(action === 'receive' && { receivedAt: now }),
      ...(action === 'close' && { closedAt: now, decisionNote: note ?? ret.decisionNote }),
    }, { transaction });
    if (action === 'receive' && restock) {
      const item = await models.OrderItem.findByPk(ret.orderItemId, { transaction });
      const [stock] = item?.variantId ? await rows('UPDATE inventory_items SET on_hand = on_hand + :q WHERE variant_id = :v RETURNING on_hand', { q: ret.quantity, v: item.variantId }, transaction) : [];
      if (stock) {
        await models.InventoryMovement.create(
          { variantId: item.variantId, movementType: 'RETURN', quantityDelta: ret.quantity, onHandAfter: stock.on_hand, referenceType: 'RETURN', referenceId: ret.id, note: `Return ${ret.returnNumber}`, createdBy: userId },
          { transaction },
        );
      }
    }
    await addOrderHistory(ret.orderId, { from: null, to: (await models.Order.findByPk(ret.orderId, { transaction })).status, note: `Return ${ret.returnNumber}: ${from.toLowerCase()} → ${step.to.toLowerCase()}${note ? ` (${note})` : ''}`, userId }, transaction);
    await recordAudit(req, { action: `return.${action}`, entityType: 'return_request', entityId: id, before: { status: from }, after: { status: step.to, note, restock } }, { transaction });
    await notify('return.updated', { returnId: id, status: step.to, note: note ?? '' }, transaction);
    return toReturn(ret);
  });
}

/** Requests the refund for a return (value of the returned units). The return becomes REFUNDED when the refund completes. */
export async function refundReturn(req, id) {
  const ret = await sequelize.transaction(async (transaction) => {
    const r = await lockedReturn(id, transaction);
    if (!['APPROVED', 'RECEIVED'].includes(r.status)) throw ApiError.conflict('Refund a return after approving it (usually after the item is received).');
    if (r.refundId) throw ApiError.conflict('A refund already exists for this return.');
    return r;
  });
  const item = await models.OrderItem.findByPk(ret.orderItemId);
  const amount = Math.round((item.lineTotalMinor / item.quantity) * ret.quantity);
  const refund = await requestRefund(req, ret.orderId, { amountMinor: amount, reason: `Return ${ret.returnNumber}`, orderItemId: ret.orderItemId, returnId: id });
  return { refund, returnId: id };
}

// ---- Refunds ---------------------------------------------------------------------------------------------------------

export function listRefunds({ status, q, page: p, pageSize }) {
  const where = [];
  const r = {};
  if (status === 'OPEN') where.push(`rf.status IN ('REQUESTED','APPROVED','PROCESSING')`);
  else if (status) { where.push('rf.status = :status'); r.status = status; }
  if (q) { where.push('(o.order_number ILIKE :like OR rf.provider_refund_id ILIKE :like)'); r.like = like(q); }
  return page(
    'rf.*, o.order_number, u.full_name AS requested_by_name, a.full_name AS approved_by_name',
    'FROM refunds rf JOIN orders o ON o.id = rf.order_id LEFT JOIN users u ON u.id = rf.requested_by LEFT JOIN users a ON a.id = rf.approved_by',
    where, r,
    { page: p, pageSize, orderBy: 'rf.created_at DESC, rf.id', map: (x) => ({ ...toRefund(x), orderNumber: x.order_number }) },
  );
}

/** A refund request against the order's captured payment, never above what remains refundable. */
export async function requestRefund(req, orderId, { amountMinor, reason, orderItemId = null, returnId = null }) {
  return sequelize.transaction(async (transaction) => {
    const order = await models.Order.findByPk(orderId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!order) throw ApiError.notFound('Order not found.');
    const payment = await models.Payment.findOne({ where: { orderId, status: 'CAPTURED' }, order: [['capturedAt', 'ASC']], transaction });
    if (!payment) throw new ApiError(409, 'NOTHING_TO_REFUND', 'This order has no captured payment to refund (cash on delivery not yet collected, or payment failed).');
    if (orderItemId && !(await models.OrderItem.count({ where: { id: orderItemId, orderId }, transaction }))) throw ApiError.validation({ orderItemId: 'Choose an item from this order.' });
    const [{ captured, committed }] = await rows(
      `SELECT (SELECT coalesce(sum(amount_minor), 0) FROM payments WHERE order_id = :id AND status = 'CAPTURED')::int AS captured,
              (SELECT coalesce(sum(amount_minor), 0) FROM refunds WHERE order_id = :id AND status NOT IN ('REJECTED','FAILED'))::int AS committed`,
      { id: orderId },
      transaction,
    );
    if (amountMinor > captured - committed) throw ApiError.validation({ amountMinor: `At most ${((captured - committed) / 100).toFixed(2)} can still be refunded for this order.` });
    const refund = await models.Refund.create({ paymentId: payment.id, orderId, orderItemId, amountMinor, reason, status: 'REQUESTED', requestedBy: req.auth.userId }, { transaction });
    if (returnId) await models.ReturnRequest.update({ refundId: refund.id }, { where: { id: returnId }, transaction });
    await addOrderHistory(orderId, { from: null, to: order.status, note: `Refund of ${(amountMinor / 100).toFixed(2)} requested: ${reason}`, userId: req.auth.userId }, transaction);
    await recordAudit(req, { action: 'refund.request', entityType: 'refund', entityId: refund.id, after: { orderId, amountMinor, reason, returnId } }, { transaction });
    return toRefund(refund);
  });
}

/**
 * What a completed refund means for its order (payment status) and for a return it settles. Used by the manual workflow
 * and by the payment gateway's refund.processed webhook. `order` must be locked by the caller.
 */
export async function settleCompletedRefund(refund, order, transaction, now = new Date()) {
  const [{ captured, refunded }] = await rows(
    `SELECT (SELECT coalesce(sum(amount_minor), 0) FROM payments WHERE order_id = :id AND status = 'CAPTURED')::int AS captured,
            (SELECT coalesce(sum(amount_minor), 0) FROM refunds WHERE order_id = :id AND status = 'COMPLETED')::int AS refunded`,
    { id: order.id },
    transaction,
  );
  await order.update({ paymentStatus: refunded >= captured ? 'REFUNDED' : 'PARTIALLY_REFUNDED' }, { transaction });
  await notify('refund.updated', { refundId: refund.id, status: 'COMPLETED' }, transaction);
  const ret = await models.ReturnRequest.findOne({ where: { refundId: refund.id }, transaction });
  if (ret && OPEN_RETURN.includes(ret.status)) {
    await ret.update({ status: 'REFUNDED', closedAt: now }, { transaction });
    await notify('return.updated', { returnId: ret.id, status: 'REFUNDED', note: 'Your refund is complete.' }, transaction);
    const item = await models.OrderItem.findByPk(ret.orderItemId, { transaction });
    const [{ returned }] = await rows(`SELECT coalesce(sum(quantity), 0)::int AS returned FROM return_requests WHERE order_item_id = :id AND status = 'REFUNDED'`, { id: item.id }, transaction);
    if (returned >= item.quantity) await item.update({ status: 'RETURNED' }, { transaction });
  }
}

const REFUND_STEPS = {
  approve: { from: ['REQUESTED'], to: 'APPROVED' },
  reject: { from: ['REQUESTED', 'APPROVED'], to: 'REJECTED' },
  complete: { from: ['APPROVED', 'PROCESSING'], to: 'COMPLETED' },
  fail: { from: ['APPROVED', 'PROCESSING'], to: 'FAILED' },
  retry: { from: ['FAILED'], to: 'APPROVED' },
};

/** A refund on a payment the gateway took is settled by the gateway: it is sent on approval and its result arrives by webhook. */
const gatewayRefund = async (refund, transaction) => {
  const provider = paymentProvider();
  if (!provider) return false;
  const payment = await models.Payment.findByPk(refund.paymentId, { transaction });
  return payment?.provider === provider.name && Boolean(payment.providerPaymentId);
};

export async function refundAction(req, id, action, { note, reference } = {}) {
  const userId = req.auth.userId;
  const result = await sequelize.transaction(async (transaction) => {
    const refund = await models.Refund.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!refund) throw ApiError.notFound('Refund not found.');
    const step = REFUND_STEPS[action];
    if (!step.from.includes(refund.status)) throw new ApiError(409, 'INVALID_TRANSITION', `A ${refund.status.toLowerCase()} refund cannot be ${{ approve: 'approved', reject: 'rejected', complete: 'completed', fail: 'marked failed', retry: 'sent again' }[action]}.`);
    if (action === 'approve' && refund.requestedBy === userId) throw new ApiError(403, 'SEPARATION_OF_DUTIES', 'Someone else must approve a refund you requested.');
    const viaGateway = await gatewayRefund(refund, transaction);
    if (viaGateway && ['complete', 'fail'].includes(action)) throw new ApiError(409, 'GATEWAY_REFUND', 'This refund is settled by the payment gateway; its result arrives automatically.');
    if (action === 'retry' && !viaGateway) throw new ApiError(409, 'INVALID_TRANSITION', 'Only a refund the payment gateway failed can be sent again.');
    const from = refund.status;
    const now = new Date();
    await refund.update({
      status: step.to,
      ...(action === 'approve' && { approvedBy: userId, decidedAt: now, decisionNote: note ?? null }),
      ...(action === 'reject' && { decidedAt: now, decisionNote: note }),
      ...(action === 'complete' && { completedAt: now, providerRefundId: reference }),
      ...(action === 'fail' && { failureReason: note }),
      ...(action === 'retry' && { attempts: 0, lastError: null, failureReason: null, providerRefundId: null }),
    }, { transaction });

    const order = await models.Order.findByPk(refund.orderId, { transaction, lock: transaction.LOCK.UPDATE });
    if (action === 'complete') await settleCompletedRefund(refund, order, transaction, now);
    if (['reject', 'fail'].includes(action)) await models.ReturnRequest.update({ refundId: null }, { where: { refundId: id, status: OPEN_RETURN }, transaction });
    await addOrderHistory(order.id, { from: null, to: order.status, note: `Refund ${step.to.toLowerCase()}${reference ? ` (reference ${reference})` : ''}${note ? `: ${note}` : ''}`, userId }, transaction);
    await recordAudit(req, { action: `refund.${action}`, entityType: 'refund', entityId: id, before: { status: from }, after: { status: step.to, note, reference } }, { transaction });
    if (['approve', 'reject', 'fail'].includes(action)) await notify('refund.updated', { refundId: id, status: step.to }, transaction);
    return toRefund(refund);
  });
  // Approved (or retried) gateway refunds go to the gateway now; a failed attempt is retried by the payment sweeper.
  if (['approve', 'retry'].includes(action)) {
    await sendRefund(id).catch(() => {});
    return toRefund(await models.Refund.findByPk(id));
  }
  return result;
}
