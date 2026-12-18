import { QueryTypes } from 'sequelize';
import { logger } from '../../config/logger.js';
import { models, sequelize } from '../../db/models/index.js';
import { paymentProvider, PaymentProviderError } from '../../integrations/payments/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { settleCompletedRefund } from '../backoffice/returns.service.js';
import { commitReservation, releaseReservation, reserveStock } from '../catalogue/inventory.service.js';
import { notify } from '../notifications/notify.service.js';

/**
 * Payments, refunds and webhooks.
 *
 * The single rule: an order is PAID only when the gateway itself says its payment is captured, through
 *  - a webhook whose signature was verified with the webhook secret, or
 *  - the gateway's API, called by the server (after the browser's signature was checked, or by reconciliation).
 * The browser's redirect or callback alone never marks anything paid.
 *
 * applyProviderPayment() is the one place payment state changes. It is idempotent (row locks, and a captured payment never
 * changes again), so the browser callback, the webhook and reconciliation can all report the same payment in any order.
 * Network calls to the gateway are never made while payment or order rows are locked (a webhook delivery keeps only its own
 * event row locked while it is processed, so two deliveries of one event cannot run side by side).
 */

const select = (sql, replacements, transaction) => sequelize.query(sql, { replacements, transaction, type: QueryTypes.SELECT });

const OPEN = ['CREATED', 'PENDING', 'AUTHORIZED'];
const PAID_STATES = ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'];
const rupees = (minor) => `₹${(minor / 100).toFixed(2)}`;

export function requireProvider() {
  const provider = paymentProvider();
  if (!provider) throw new ApiError(503, 'PAYMENTS_NOT_CONFIGURED', 'Online payments are not available right now. Please try again later.');
  return provider;
}

async function paymentEvent(payment, { type, from = null, to = null, amountMinor = null, source, payload = null }, transaction) {
  await models.PaymentEvent.create({ paymentId: payment.id, eventType: type, fromStatus: from, toStatus: to, amountMinor, source, payload }, { transaction });
}

export const history = (orderId, { from = null, to, note = null, sellerOrderId = null, userId = null }, transaction) =>
  models.OrderStatusHistory.create({ orderId, sellerOrderId, fromStatus: from, toStatus: to, note, actorUserId: userId }, { transaction });

/** A system or customer refund that needs no approval (the amount follows from a rule), to be sent to the gateway. */
async function automaticRefund({ payment, orderId, orderItemId = null, amountMinor, reason, initiatedBy = 'SYSTEM', userId = null }, transaction) {
  if (amountMinor <= 0) return null;
  return models.Refund.create({
    paymentId: payment.id, orderId, orderItemId, amountMinor, reason, status: 'APPROVED', initiatedBy,
    requestedBy: initiatedBy === 'CUSTOMER' ? userId : null, decidedAt: new Date(),
  }, { transaction });
}

// ---- Confirming a paid order ---------------------------------------------------------------------------------------

/**
 * The order's payment was captured. Its stock holds become sales. A hold that ran out while the customer was paying is
 * taken again if the units are still there; items that can no longer be supplied are cancelled and refunded. Returns the
 * ids of refunds to send.
 */
async function confirmPaidOrder(order, payment, transaction) {
  const refunds = [];
  const items = await models.OrderItem.findAll({ where: { orderId: order.id }, order: [['variantId', 'ASC']], transaction });
  const holds = await models.StockReservation.findAll({ where: { orderId: order.id }, transaction });
  const lost = [];
  for (const item of items.filter((i) => i.status === 'ACTIVE')) {
    const hold = holds.find((h) => h.variantId === item.variantId && h.status === 'ACTIVE');
    if (hold) {
      await commitReservation(hold.id, { transaction });
      continue;
    }
    try {
      const again = await sequelize.transaction({ transaction }, async (t) => reserveStock({ variantId: item.variantId, quantity: item.quantity, orderId: order.id, ttlMinutes: 5 }, { transaction: t }));
      await commitReservation(again.id, { transaction });
    } catch (error) {
      if (error.code !== 'OUT_OF_STOCK') throw error;
      lost.push(item);
    }
  }

  const now = new Date();
  const from = order.status;
  if (lost.length && lost.length === items.filter((i) => i.status === 'ACTIVE').length) {
    // Nothing can be supplied: the whole payment goes back.
    await models.OrderItem.update({ status: 'CANCELLED' }, { where: { orderId: order.id, status: 'ACTIVE' }, transaction });
    await models.SellerOrder.update({ status: 'CANCELLED' }, { where: { orderId: order.id }, transaction });
    await order.update({ status: 'CANCELLED', paymentStatus: 'PAID', placedAt: now, cancelledAt: now, cancellationReason: 'Sold out while the payment was completing' }, { transaction });
    const r = await automaticRefund({ payment, orderId: order.id, amountMinor: payment.amountMinor, reason: 'Sold out while the payment was completing: full refund' }, transaction);
    refunds.push(r.id);
    await history(order.id, { from, to: 'CANCELLED', note: 'Paid, but the items sold out while the payment was completing. A full refund was started.' }, transaction);
    await notify('order.cancelled', { orderId: order.id, reason: 'Sold out while your payment was completing', refundMinor: payment.amountMinor, key: 'sold-out' }, transaction);
    return refunds;
  }
  for (const item of lost) {
    await item.update({ status: 'CANCELLED' }, { transaction });
    const r = await automaticRefund({ payment, orderId: order.id, orderItemId: item.id, amountMinor: item.lineTotalMinor, reason: `${item.titleSnapshot} sold out while the payment was completing` }, transaction);
    refunds.push(r.id);
    await history(order.id, { from: null, to: 'CONFIRMED', note: `${item.titleSnapshot} sold out before the payment completed; ${rupees(item.lineTotalMinor)} will be refunded.` }, transaction);
  }
  // A seller whose every item was lost has nothing to send.
  const sellerOrders = await models.SellerOrder.findAll({ where: { orderId: order.id }, transaction });
  for (const so of sellerOrders) {
    if (!(await models.OrderItem.count({ where: { sellerOrderId: so.id, status: 'ACTIVE' }, transaction }))) await so.update({ status: 'CANCELLED' }, { transaction });
  }
  await order.update({ status: 'CONFIRMED', paymentStatus: 'PAID', placedAt: now, paymentDueAt: null }, { transaction });
  await history(order.id, { from, to: 'CONFIRMED', note: `Payment of ${rupees(payment.amountMinor)} received.` }, transaction);
  // The customer's confirmation and receipt, each seller's new-order alert, and the items that sold out meanwhile.
  await notify('payment.confirmed', { paymentId: payment.id }, transaction);
  await notify('order.confirmed', { orderId: order.id }, transaction);
  await notify('order.new_for_seller', { orderId: order.id }, transaction);
  if (lost.length) {
    await notify('order.cancelled', { orderId: order.id, itemIds: lost.map((i) => i.id), reason: 'Sold out while your payment was completing', refundMinor: lost.reduce((n, i) => n + i.lineTotalMinor, 0), key: 'sold-out' }, transaction);
  }
  return refunds;
}

/**
 * Applies what the gateway says about one payment attempt. `reported` is a provider payment (toPayment shape) that came from
 * a verified webhook or from the gateway's API. Returns { orderStatus, paymentStatus, refunds, needsCapture }.
 */
export async function applyProviderPayment(paymentId, reported, source) {
  return sequelize.transaction(async (transaction) => {
    const payment = await models.Payment.findByPk(paymentId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!payment) throw ApiError.notFound('Payment not found.');
    const order = await models.Order.findByPk(payment.orderId, { transaction, lock: transaction.LOCK.UPDATE });
    const result = (extra = {}) => ({ orderId: order.id, orderStatus: order.status, paymentStatus: payment.status, refunds: [], needsCapture: false, ...extra });

    if (reported.orderId && payment.providerOrderId && reported.orderId !== payment.providerOrderId) {
      await paymentEvent(payment, { type: 'MISMATCH', source, payload: { reason: 'order id', reported: reported.orderId } }, transaction);
      return result({ mismatch: 'This payment does not belong to this order.' });
    }
    if (reported.amountMinor !== payment.amountMinor || reported.currency !== 'INR') {
      await paymentEvent(payment, { type: 'MISMATCH', source, payload: { reason: 'amount', reported: reported.amountMinor, currency: reported.currency } }, transaction);
      logger.error({ paymentId, reported: reported.amountMinor, expected: payment.amountMinor }, 'payment amount mismatch: not applied');
      return result({ mismatch: 'The paid amount does not match this order.' });
    }

    const from = payment.status;
    const base = { providerStatus: reported.providerStatus, lastCheckedAt: new Date(), ...(reported.method && { method: reported.method }) };
    if (reported.status === 'CAPTURED' && from === 'CAPTURED' && payment.providerPaymentId && reported.id !== payment.providerPaymentId) {
      // A second payment captured on the same gateway order (the customer paid twice): recorded on its own and refunded.
      if (await models.Payment.findOne({ where: { provider: payment.provider, providerPaymentId: reported.id }, transaction })) return result();
      const [{ next }] = await select('SELECT coalesce(max(attempt), 0) + 1 AS next FROM payments WHERE order_id = :id', { id: order.id }, transaction);
      const extra = await models.Payment.create({
        orderId: order.id, provider: payment.provider, providerPaymentId: reported.id, amountMinor: reported.amountMinor, status: 'CAPTURED', capturedAt: new Date(),
        method: reported.method, attempt: next, providerStatus: reported.providerStatus, lastCheckedAt: new Date(),
      }, { transaction });
      await paymentEvent(extra, { type: 'CAPTURED', to: 'CAPTURED', amountMinor: reported.amountMinor, source, payload: { providerPaymentId: reported.id, duplicateOf: payment.id } }, transaction);
      const r = await automaticRefund({ payment: extra, orderId: order.id, amountMinor: extra.amountMinor, reason: 'This order was already paid; the second payment is refunded in full.' }, transaction);
      await history(order.id, { from: null, to: order.status, note: `A second payment of ${rupees(extra.amountMinor)} was received for this order and is being refunded in full.` }, transaction);
      return result({ refunds: [r.id] });
    }
    if (reported.status === 'CAPTURED') {
      if (from === 'CAPTURED') return result();
      await payment.update({ ...base, status: 'CAPTURED', capturedAt: new Date(), providerPaymentId: reported.id, failureCode: null, failureReason: null }, { transaction });
      await paymentEvent(payment, { type: 'CAPTURED', from, to: 'CAPTURED', amountMinor: reported.amountMinor, source, payload: { providerPaymentId: reported.id, method: reported.method } }, transaction);

      // Paid twice (two attempts both went through), or paid for an order that was already cancelled: give it back.
      const paidBefore = PAID_STATES.includes(order.paymentStatus) && (await models.Payment.count({ where: { orderId: order.id, status: 'CAPTURED' }, transaction })) > 1;
      if (paidBefore || order.status === 'CANCELLED') {
        const why = paidBefore ? 'This order was already paid; the second payment is refunded in full.' : 'The order was cancelled before this payment arrived; it is refunded in full.';
        const r = await automaticRefund({ payment, orderId: order.id, amountMinor: payment.amountMinor, reason: why }, transaction);
        if (order.status === 'CANCELLED' && !PAID_STATES.includes(order.paymentStatus)) await order.update({ paymentStatus: 'PAID' }, { transaction });
        await history(order.id, { from: null, to: order.status, note: `${why} (${rupees(payment.amountMinor)})` }, transaction);
        return result({ refunds: [r.id] });
      }
      const refunds = await confirmPaidOrder(order, payment, transaction);
      return result({ refunds });
    }
    if (reported.status === 'AUTHORIZED') {
      if (from === 'CAPTURED') return result();
      if (from !== 'AUTHORIZED') {
        await payment.update({ ...base, status: 'AUTHORIZED', providerPaymentId: reported.id }, { transaction });
        await paymentEvent(payment, { type: 'AUTHORIZED', from, to: 'AUTHORIZED', amountMinor: reported.amountMinor, source }, transaction);
      }
      return result({ needsCapture: true, providerPaymentId: reported.id });
    }
    if (reported.status === 'FAILED') {
      if (!OPEN.includes(from)) return result();
      await payment.update({ ...base, status: 'FAILED', providerPaymentId: payment.providerPaymentId ?? reported.id, failureCode: reported.errorCode, failureReason: reported.errorReason }, { transaction });
      await paymentEvent(payment, { type: 'FAILED', from, to: 'FAILED', source, payload: { code: reported.errorCode, reason: reported.errorReason } }, transaction);
      if (order.status === 'PENDING_PAYMENT') {
        await order.update({ paymentStatus: 'FAILED' }, { transaction });
        await history(order.id, { from: null, to: 'PENDING_PAYMENT', note: `Payment attempt ${payment.attempt} failed${reported.errorReason ? `: ${reported.errorReason}` : ''}. The customer can try again.` }, transaction);
      }
      return result();
    }
    // Still in progress at the gateway.
    if (from === 'CREATED') await payment.update({ ...base, status: 'PENDING' }, { transaction });
    else await payment.update(base, { transaction });
    return result();
  });
}

/**
 * Applies a reported payment end to end: captures it when the gateway only authorised it, then sends any refunds that
 * resulted. Safe to call from the browser callback, webhooks and reconciliation alike.
 */
export async function settleReportedPayment(paymentId, reported, source) {
  let outcome = await applyProviderPayment(paymentId, reported, source);
  if (outcome.needsCapture) {
    const order = await models.Order.findByPk(outcome.orderId);
    // Capture only what is still wanted; an authorisation for an order that is no longer payable is left to lapse.
    if (order.status === 'PENDING_PAYMENT' || order.status === 'CONFIRMED') {
      const captured = await requireProvider().capturePayment(outcome.providerPaymentId, reported.amountMinor);
      outcome = await applyProviderPayment(paymentId, captured, source);
    }
  }
  for (const id of outcome.refunds) await sendRefund(id).catch((error) => logger.warn({ err: error, refundId: id }, 'refund will be retried'));
  return outcome;
}

// ---- Refunds through the gateway -------------------------------------------------------------------------------------

const MAX_REFUND_ATTEMPTS = 8;

/** Final refund state from the gateway (or from the manual workflow), with its effect on the order. */
export async function finishRefund(refundId, { status, providerRefundId = null, error = null }) {
  return sequelize.transaction(async (transaction) => {
    const refund = await models.Refund.findByPk(refundId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!refund || ['COMPLETED', 'REJECTED'].includes(refund.status)) return refund;
    const order = await models.Order.findByPk(refund.orderId, { transaction, lock: transaction.LOCK.UPDATE });
    if (status === 'COMPLETED') {
      await refund.update({ status: 'COMPLETED', completedAt: new Date(), providerRefundId: providerRefundId ?? refund.providerRefundId, lastError: null }, { transaction });
      await settleCompletedRefund(refund, order, transaction);
      await history(order.id, { from: null, to: order.status, note: `Refund of ${rupees(refund.amountMinor)} completed.` }, transaction);
    } else if (status === 'FAILED') {
      await refund.update({ status: 'FAILED', failureReason: error ?? 'The gateway could not process the refund.', providerRefundId: providerRefundId ?? refund.providerRefundId }, { transaction });
      await history(order.id, { from: null, to: order.status, note: `Refund of ${rupees(refund.amountMinor)} failed at the gateway. The finance team will follow up.` }, transaction);
      await notify('refund.updated', { refundId, status: 'FAILED' }, transaction);
    } else if (refund.status !== 'PROCESSING' || providerRefundId) {
      await refund.update({ status: 'PROCESSING', providerRefundId: providerRefundId ?? refund.providerRefundId }, { transaction });
    }
    return refund;
  });
}

/**
 * Sends an approved refund to the gateway. A refund on a payment the gateway did not take (cash, sample data) is left for
 * the manual workflow. Network failures are recorded and retried by the sweeper; the gateway is asked for an existing
 * refund with our id first, so a retry never refunds twice.
 */
export async function sendRefund(refundId) {
  const [row] = await select(
    `SELECT r.id, r.status, r.amount_minor, r.attempts, r.provider_refund_id, p.provider, p.provider_payment_id, o.order_number
       FROM refunds r JOIN payments p ON p.id = r.payment_id JOIN orders o ON o.id = r.order_id WHERE r.id = :refundId`,
    { refundId },
  );
  if (!row || row.status !== 'APPROVED' || row.provider_refund_id) return null;
  const provider = paymentProvider();
  if (!provider || row.provider !== provider.name || !row.provider_payment_id) return null;
  await models.Refund.update({ attempts: row.attempts + 1 }, { where: { id: refundId } });
  try {
    const result = await provider.createRefund({ paymentId: row.provider_payment_id, amountMinor: row.amount_minor, receipt: refundId, notes: { order: row.order_number } });
    return finishRefund(refundId, { status: result.status === 'COMPLETED' ? 'COMPLETED' : result.status === 'FAILED' ? 'FAILED' : 'PROCESSING', providerRefundId: result.id });
  } catch (error) {
    const permanent = error instanceof PaymentProviderError && !error.retryable;
    await models.Refund.update({ lastError: String(error.message).slice(0, 500) }, { where: { id: refundId } });
    if (permanent || row.attempts + 1 >= MAX_REFUND_ATTEMPTS) await finishRefund(refundId, { status: 'FAILED', error: error.message });
    throw error;
  }
}

// ---- Webhooks --------------------------------------------------------------------------------------------------------

/**
 * Handles one gateway webhook. The signature is checked against the raw body before anything is read. Each event is
 * recorded once (unique provider + event id): a replay of a processed event changes nothing; an event whose processing
 * failed is processed again when the gateway retries it.
 */
export async function handleWebhook(rawBody, headers) {
  const provider = requireProvider();
  if (!provider.verifyWebhookSignature(rawBody, headers['x-razorpay-signature'])) {
    logger.warn({ provider: provider.name }, 'webhook with an invalid signature refused');
    throw new ApiError(400, 'INVALID_SIGNATURE', 'Invalid webhook signature.');
  }
  const event = provider.parseWebhook(rawBody, headers);
  const payload = JSON.parse(rawBody.toString('utf8'));
  const [inserted] = await select(
    `INSERT INTO webhook_events (provider, event_id, event_type, signature_valid, payload) VALUES (:provider, :eventId, :type, true, CAST(:payload AS jsonb))
     ON CONFLICT (provider, event_id) DO NOTHING RETURNING id`,
    { provider: provider.name, eventId: event.eventId, type: event.type, payload: JSON.stringify(payload) },
  );
  let recordId = inserted?.id;
  if (!recordId) {
    const [existing] = await select('SELECT id, status FROM webhook_events WHERE provider = :provider AND event_id = :eventId', { provider: provider.name, eventId: event.eventId });
    if (['PROCESSED', 'IGNORED'].includes(existing.status)) return { duplicate: true, status: existing.status };
    recordId = existing.id;
  }

  // One worker per event at a time; a concurrent delivery of the same event waits and then sees it processed.
  const outcome = await sequelize.transaction(async (transaction) => {
    const [claim] = await select('SELECT id, status FROM webhook_events WHERE id = :id FOR UPDATE', { id: recordId }, transaction);
    if (['PROCESSED', 'IGNORED'].includes(claim.status)) return { duplicate: true, status: claim.status };
    let status;
    let error = null;
    try {
      status = await processEvent(event);
    } catch (e) {
      status = 'FAILED';
      error = e;
    }
    await sequelize.query(
      `UPDATE webhook_events SET status = :status, attempts = attempts + 1, last_error = :lastError, processed_at = CASE WHEN :status IN ('PROCESSED','IGNORED') THEN now() END WHERE id = :id`,
      { replacements: { id: recordId, status, lastError: error ? String(error.message).slice(0, 500) : null }, transaction },
    );
    return { duplicate: false, status, error };
  });
  // The FAILED status is committed first, so the gateway's retry processes the event again.
  if (outcome.error) {
    logger.error({ err: outcome.error, eventId: event.eventId, type: event.type }, 'webhook processing failed; the gateway will retry');
    throw new ApiError(500, 'WEBHOOK_FAILED', 'The event could not be processed. It will be retried.');
  }
  return { duplicate: outcome.duplicate, status: outcome.status };
}

async function processEvent(event) {
  if (event.type?.startsWith('payment.') || event.type === 'order.paid') {
    if (!event.payment?.orderId) return 'IGNORED';
    const [payment] = await select('SELECT id FROM payments WHERE provider = :provider AND provider_order_id = :orderId', { provider: 'RAZORPAY', orderId: event.payment.orderId });
    if (!payment) return 'IGNORED';
    await settleReportedPayment(payment.id, event.payment, 'WEBHOOK');
    return 'PROCESSED';
  }
  if (event.type?.startsWith('refund.') && event.refund) {
    const [refund] = await select('SELECT id FROM refunds WHERE provider_refund_id = :rid OR id::text = :receipt', { rid: event.refund.id, receipt: event.refund.receipt ?? '' });
    if (!refund) return 'IGNORED';
    await finishRefund(refund.id, { status: event.refund.status, providerRefundId: event.refund.id, error: event.type === 'refund.failed' ? 'The gateway reported the refund as failed.' : null });
    return 'PROCESSED';
  }
  return 'IGNORED';
}

// ---- Reconciliation and housekeeping -------------------------------------------------------------------------------

/** Asks the gateway about one payment attempt (by its gateway order) and applies the answer. Captured beats failed. */
export async function reconcilePayment(paymentId) {
  const provider = requireProvider();
  const [payment] = await select('SELECT id, provider_order_id FROM payments WHERE id = :paymentId', { paymentId });
  if (!payment?.provider_order_id) return { checked: false };
  const reported = await provider.fetchOrderPayments(payment.provider_order_id);
  await models.Payment.update({ lastCheckedAt: new Date() }, { where: { id: paymentId } });
  const pick = reported.find((p) => p.status === 'CAPTURED') ?? reported.find((p) => p.status === 'AUTHORIZED') ?? reported.find((p) => p.status === 'FAILED');
  if (!pick) return { checked: true, status: 'PENDING' };
  const outcome = await settleReportedPayment(paymentId, pick, 'RECONCILIATION');
  return { checked: true, status: pick.status, orderStatus: outcome.orderStatus };
}

/** Open payment attempts older than two minutes that were not checked recently. */
export async function reconcileOpenPayments({ limit = 50 } = {}) {
  if (!paymentProvider()) return { checked: 0, errors: 0 };
  const due = await select(
    `SELECT id FROM payments WHERE status IN ('CREATED','PENDING','AUTHORIZED') AND provider = 'RAZORPAY' AND provider_order_id IS NOT NULL
        AND created_at < now() - interval '2 minutes' AND (last_checked_at IS NULL OR last_checked_at < now() - interval '2 minutes')
      ORDER BY created_at LIMIT :limit`,
    { limit },
  );
  let errors = 0;
  for (const { id } of due) {
    try { await reconcilePayment(id); } catch (error) { errors += 1; logger.warn({ err: error, paymentId: id }, 'payment reconciliation failed'); }
  }
  return { checked: due.length, errors };
}

/** Approved refunds the gateway has not accepted yet are sent again; refunds still processing are checked. */
export async function retryRefunds({ limit = 50, now = new Date() } = {}) {
  const provider = paymentProvider();
  if (!provider) return { sent: 0, checked: 0 };
  const pending = await select(
    `SELECT r.id FROM refunds r JOIN payments p ON p.id = r.payment_id
      WHERE r.status = 'APPROVED' AND r.provider_refund_id IS NULL AND p.provider = 'RAZORPAY' AND r.attempts < ${MAX_REFUND_ATTEMPTS}
        AND r.updated_at < CAST(:now AS timestamptz) - make_interval(secs => 30 * power(2, least(r.attempts, 6)))
      ORDER BY r.updated_at LIMIT :limit`,
    { limit, now },
  );
  for (const { id } of pending) await sendRefund(id).catch(() => {});
  const processing = await select(
    "SELECT id, provider_refund_id FROM refunds WHERE status = 'PROCESSING' AND provider_refund_id IS NOT NULL AND updated_at < CAST(:now AS timestamptz) - interval '10 minutes' ORDER BY updated_at LIMIT :limit",
    { limit, now },
  );
  for (const r of processing) {
    try {
      const fresh = await provider.fetchRefund(r.provider_refund_id);
      if (fresh.status !== 'PROCESSING') await finishRefund(r.id, { status: fresh.status, providerRefundId: fresh.id });
      else await models.Refund.update({ updatedAt: new Date() }, { where: { id: r.id } });
    } catch (error) {
      logger.warn({ err: error, refundId: r.id }, 'refund status check failed');
    }
  }
  return { sent: pending.length, checked: processing.length };
}

/**
 * Unpaid orders past their payment deadline. The gateway is asked first (a payment may have gone through without its
 * webhook arriving); only then is the order cancelled, its stock released, its coupon use given back and its items put
 * back in the customer's cart.
 */
export async function expireUnpaidOrders({ limit = 50, now = new Date() } = {}) {
  const due = await select(
    "SELECT id FROM orders WHERE status = 'PENDING_PAYMENT' AND payment_due_at IS NOT NULL AND payment_due_at <= :now ORDER BY payment_due_at LIMIT :limit",
    { now, limit },
  );
  let cancelled = 0;
  for (const { id } of due) {
    const attempts = await select("SELECT id FROM payments WHERE order_id = :id AND status IN ('CREATED','PENDING','AUTHORIZED') AND provider_order_id IS NOT NULL", { id });
    let reachable = true;
    for (const a of attempts) {
      try { await reconcilePayment(a.id); } catch (error) { reachable = false; logger.warn({ err: error, orderId: id }, 'could not ask the gateway about an unpaid order; will try again'); }
    }
    if (!reachable) continue; // never cancel an order whose payment state is unknown
    if (await cancelUnpaidOrder(id, { reason: 'Payment was not completed in time.', actor: 'SYSTEM' })) cancelled += 1;
  }
  return { checked: due.length, cancelled };
}

/**
 * Cancels an order that was never paid: open payment attempts are closed, held stock is released, the coupon use is
 * returned, and the items go back into the customer's cart. Returns false when the order is no longer unpaid.
 */
export async function cancelUnpaidOrder(orderId, { reason, actor = 'SYSTEM', userId = null }) {
  return sequelize.transaction(async (transaction) => {
    const order = await models.Order.findByPk(orderId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!order || order.status !== 'PENDING_PAYMENT') return false;
    const payments = await models.Payment.findAll({ where: { orderId, status: OPEN }, transaction, lock: transaction.LOCK.UPDATE });
    for (const p of payments) {
      const to = actor === 'SYSTEM' ? 'EXPIRED' : 'CANCELLED';
      const was = p.status;
      await p.update({ status: to }, { transaction });
      await paymentEvent(p, { type: to, from: was, to, source: actor === 'SYSTEM' ? 'SYSTEM' : 'API' }, transaction);
    }
    const holds = await models.StockReservation.findAll({ where: { orderId, status: 'ACTIVE' }, transaction });
    for (const h of holds) await releaseReservation(h.id, { transaction, userId });
    const redemption = await models.CouponRedemption.findOne({ where: { orderId }, transaction });
    if (redemption) {
      await sequelize.query('UPDATE coupons SET used_count = greatest(used_count - 1, 0) WHERE id = :id', { replacements: { id: redemption.couponId }, transaction });
      await redemption.destroy({ transaction });
    }
    const now = new Date();
    await models.OrderItem.update({ status: 'CANCELLED' }, { where: { orderId, status: 'ACTIVE' }, transaction });
    await models.SellerOrder.update({ status: 'CANCELLED' }, { where: { orderId }, transaction });
    await order.update({ status: 'CANCELLED', paymentStatus: order.paymentStatus === 'FAILED' ? 'FAILED' : 'PENDING', cancelledAt: now, cancellationReason: reason, paymentDueAt: null }, { transaction });
    await history(orderId, { from: 'PENDING_PAYMENT', to: 'CANCELLED', note: reason, userId }, transaction);
    if (order.customerId) await restoreToCart(order, transaction);
    return true;
  });
}

/** Puts the items of an unpaid, cancelled order back into the customer's cart (what is still on sale, up to 10 each). */
async function restoreToCart(order, transaction) {
  await sequelize.query(
    `INSERT INTO carts (user_id) VALUES (:userId) ON CONFLICT (user_id) WHERE status = 'ACTIVE' AND user_id IS NOT NULL DO NOTHING`,
    { replacements: { userId: order.customerId }, transaction },
  );
  const [cart] = await select("SELECT id FROM carts WHERE user_id = :userId AND status = 'ACTIVE'", { userId: order.customerId }, transaction);
  await sequelize.query(
    `INSERT INTO cart_items (cart_id, variant_id, quantity, unit_price_seen_minor)
     SELECT :cartId, oi.variant_id, least(oi.quantity, 10), oi.unit_price_minor FROM order_items oi
       JOIN product_variants v ON v.id = oi.variant_id AND v.is_active
      WHERE oi.order_id = :orderId AND oi.variant_id IS NOT NULL
     ON CONFLICT (cart_id, variant_id) DO UPDATE SET quantity = least(cart_items.quantity + EXCLUDED.quantity, 10), updated_at = now()`,
    { replacements: { cartId: cart.id, orderId: order.id }, transaction },
  );
}

/** Runs the payment housekeeping every minute in this process. Safe with several API instances. Returns a stop function. */
export function startPaymentSweeper({ intervalMs = 60_000 } = {}) {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const expired = await expireUnpaidOrders();
      const reconciled = await reconcileOpenPayments();
      const refunds = await retryRefunds();
      if (expired.cancelled || reconciled.checked || refunds.sent) logger.info({ expired, reconciled, refunds }, 'payment sweep');
    } catch (error) {
      logger.error({ err: error }, 'payment sweep failed');
    } finally {
      running = false;
    }
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
