import { QueryTypes } from 'sequelize';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { models, sequelize } from '../../db/models/index.js';
import { PaymentProviderError } from '../../integrations/payments/index.js';
import { mediaUrl } from '../../integrations/mediaStore.js';
import { ApiError } from '../../utils/ApiError.js';
import { settingValue } from '../backoffice/settings.service.js';
import { reserveStock } from '../catalogue/inventory.service.js';
import { maxQuantityFor } from '../shop/cart.service.js';
import { couponProblem, priceOrder } from './pricing.js';
import { shippingSettings } from './shipping.js';
import { history, reconcilePayment, requireProvider, settleReportedPayment } from './payments.service.js';

/**
 * Checkout: the server prices the customer's cart, places the order and starts the payment.
 *
 * Placing an order is one PostgreSQL transaction: the cart is locked and re-priced from the catalogue (the browser's
 * prices are never used; the total the customer saw is only compared, and a difference stops the order), the coupon is
 * checked under a row lock, stock is held for every line (conditional updates, so it can never be oversold), the order with
 * its seller groups, items, address and price breakdown is written, the coupon use is counted and the cart is closed.
 * Only after that commits is the gateway asked for a payment order (no database lock is held during network calls). The
 * request carries an Idempotency-Key, so a double click or a retry returns the same order instead of a second one.
 */

const select = (sql, replacements, transaction) => sequelize.query(sql, { replacements, transaction, type: QueryTypes.SELECT });
const PIN = /^[1-9]\d{5}$/;

const paymentWindowMinutes = async () => settingValue('checkout.stock_reservation_minutes', env.inventory.reservationTtlMinutes);

// ---- Reading the cart ------------------------------------------------------------------------------------------------

const LINES_SQL = `
  SELECT ci.variant_id, ci.quantity, v.sku, v.title AS variant_title, v.option_values, v.price_minor, v.compare_at_price_minor,
         p.id AS product_id, p.slug, p.title, p.status, p.made_to_order, p.seller_id, s.display_name AS seller_name,
         coalesce(c.gst_rate_bp, pc.gst_rate_bp) AS gst_rate_bp,
         i.on_hand, i.reserved, i.allow_backorder,
         (v.is_active AND s.status = 'ACTIVE' AND c.is_active AND (pc.id IS NULL OR pc.is_active) AND p.status IN ('ACTIVE','OUT_OF_STOCK')) AS is_public,
         (SELECT coalesce(m.small_key, m.object_key) FROM product_media m WHERE m.product_id = p.id ORDER BY m.is_primary DESC, m.sort_order, m.created_at LIMIT 1) AS image_key
    FROM cart_items ci
    JOIN product_variants v ON v.id = ci.variant_id
    JOIN products p ON p.id = v.product_id
    JOIN sellers s ON s.id = p.seller_id
    JOIN categories c ON c.id = p.category_id
    LEFT JOIN categories pc ON pc.id = c.parent_id
    LEFT JOIN inventory_items i ON i.variant_id = v.id
   WHERE ci.cart_id = :cartId
   ORDER BY ci.created_at, ci.id`;

function customerOf(req) {
  if (req.auth?.audience !== 'customer') throw ApiError.unauthorized('Sign in to check out.');
  return req.auth.userId;
}

async function customerCart(userId, transaction, { lock = false } = {}) {
  const [cart] = await select(`SELECT id, coupon_id FROM carts WHERE user_id = :userId AND status = 'ACTIVE'${lock ? ' FOR UPDATE' : ''}`, { userId }, transaction);
  return cart ?? null;
}

/** Cart lines with what can be bought now; `issues` lists the lines that stop an order. */
async function cartLines(cartId, transaction) {
  const rows = await select(LINES_SQL, { cartId }, transaction);
  const defaultRate = await settingValue('tax.default_gst_rate_bp', 0);
  const issues = [];
  const lines = [];
  for (const r of rows) {
    const max = r.is_public ? maxQuantityFor(r) : 0;
    if (!r.is_public) issues.push({ variantId: r.variant_id, title: r.title, problem: 'is no longer available' });
    else if (max === 0) issues.push({ variantId: r.variant_id, title: r.title, problem: 'is out of stock' });
    else if (r.quantity > max) issues.push({ variantId: r.variant_id, title: r.title, problem: `only ${max} can be ordered now` });
    lines.push({
      variantId: r.variant_id, productId: r.product_id, sellerId: r.seller_id, sellerName: r.seller_name, slug: r.slug, title: r.title,
      variantTitle: r.variant_title, options: r.option_values ?? {}, sku: r.sku, imageKey: r.image_key,
      unitPriceMinor: r.price_minor, compareAtPriceMinor: r.compare_at_price_minor, quantity: r.quantity,
      gstRateBp: r.gst_rate_bp ?? defaultRate, buyable: r.is_public && max >= r.quantity && max > 0,
    });
  }
  return { lines, issues };
}

/** The cart's coupon, checked against these lines. `lock` takes a row lock (placing an order). */
async function cartCoupon(couponId, userId, lines, transaction, { lock = false } = {}) {
  if (!couponId) return { coupon: null, problem: null };
  const [coupon] = await select(`SELECT * FROM coupons WHERE id = :couponId${lock ? ' FOR UPDATE' : ''}`, { couponId }, transaction);
  const [{ byUser }] = await select('SELECT count(*)::int AS "byUser" FROM coupon_redemptions WHERE coupon_id = :couponId AND user_id = :userId', { couponId, userId }, transaction);
  const problem = couponProblem(coupon, lines, { now: new Date(), usage: { total: coupon?.used_count ?? 0, byUser } });
  return { coupon: problem ? null : coupon, code: coupon?.code ?? null, problem };
}

const toPricingView = (p) => ({
  subtotalMinor: p.subtotalMinor, discountMinor: p.discountMinor, shippingMinor: p.shippingMinor, shippingWaived: p.shippingWaived,
  freeShippingFromMinor: p.freeShippingFromMinor, taxMinor: p.taxMinor, taxIncludedMinor: p.taxIncludedMinor, totalMinor: p.totalMinor,
  sellers: p.groups.map((g) => ({ sellerId: g.sellerId, subtotalMinor: g.subtotalMinor, discountMinor: g.discountMinor, shippingMinor: g.shippingMinor, totalMinor: g.totalMinor })),
});

// ---- Quote -----------------------------------------------------------------------------------------------------------

/** Shipping for a PIN code. No courier is connected yet: every valid Indian PIN is served at the flat rate. */
export function shippingQuote(pincode) {
  if (!PIN.test(pincode ?? '')) return { serviceable: false, message: 'Enter a valid 6-digit PIN code.' };
  return { serviceable: true, estimatedDays: { min: 3, max: 8 }, note: 'Estimated delivery time; the courier confirms it when the order ships.' };
}

/** What the customer would pay now, computed on the server. Changes nothing. */
export async function quote(req, { pincode }) {
  const userId = customerOf(req);
  const cart = await customerCart(userId);
  if (!cart) throw new ApiError(422, 'EMPTY_CART', 'Your cart is empty.');
  const { lines, issues } = await cartLines(cart.id);
  if (!lines.length) throw new ApiError(422, 'EMPTY_CART', 'Your cart is empty.');
  const buyable = lines.filter((l) => l.buyable);
  const { coupon, code, problem } = await cartCoupon(cart.coupon_id, userId, buyable);
  const pricing = priceOrder({ lines: buyable, coupon, shipping: await shippingSettings() });
  return {
    items: lines.map((l) => ({ variantId: l.variantId, productId: l.productId, slug: l.slug, title: l.title, variantTitle: l.variantTitle, sellerName: l.sellerName, quantity: l.quantity, unitPriceMinor: l.unitPriceMinor, imageUrl: mediaUrl(l.imageKey), buyable: l.buyable })),
    issues,
    coupon: code ? { code, applied: !problem, message: problem } : null,
    shipping: pincode ? shippingQuote(pincode) : null,
    pricing: toPricingView(pricing),
    canPlaceOrder: issues.length === 0 && pricing.totalMinor > 0 && (!pincode || PIN.test(pincode)),
  };
}

// ---- Placing an order ------------------------------------------------------------------------------------------------

async function deliveryAddress(userId, address, transaction) {
  if (address.id) {
    const [saved] = await select('SELECT full_name, phone, line1, line2, landmark, city, state, pincode FROM addresses WHERE id = :id AND user_id = :userId', { id: address.id, userId }, transaction);
    if (!saved) throw ApiError.validation({ address: 'Choose one of your saved addresses.' });
    return { fullName: saved.full_name, phone: saved.phone, line1: saved.line1, line2: saved.line2, landmark: saved.landmark, city: saved.city, state: saved.state, pincode: saved.pincode };
  }
  return address;
}

/** A gateway order for a payment attempt; on a gateway problem the attempt stays CREATED and can be retried. */
async function openProviderOrder(payment, order) {
  const provider = requireProvider();
  try {
    const providerOrder = await provider.createOrder({ amountMinor: payment.amountMinor, receipt: `${order.orderNumber}-${payment.attempt}`, notes: { order: order.orderNumber, attempt: String(payment.attempt) } });
    if (providerOrder.amountMinor !== payment.amountMinor) throw new PaymentProviderError('The gateway created an order for a different amount.', { code: 'AMOUNT_MISMATCH' });
    await sequelize.transaction(async (transaction) => {
      await payment.update({ providerOrderId: providerOrder.id, status: 'PENDING', providerStatus: providerOrder.status }, { transaction });
      await models.PaymentEvent.create({ paymentId: payment.id, eventType: 'GATEWAY_ORDER_CREATED', fromStatus: 'CREATED', toStatus: 'PENDING', amountMinor: payment.amountMinor, source: 'API', payload: { providerOrderId: providerOrder.id } }, { transaction });
    });
    return true;
  } catch (error) {
    logger.warn({ err: error, paymentId: payment.id }, 'could not create the gateway order; the customer can retry');
    await models.PaymentEvent.create({ paymentId: payment.id, eventType: 'GATEWAY_ERROR', source: 'API', payload: { code: error.code ?? 'ERROR', message: String(error.message).slice(0, 300) } });
    return false;
  }
}

async function checkoutPayload(orderId, userId) {
  const order = await models.Order.findByPk(orderId);
  const payment = await models.Payment.findOne({ where: { orderId }, order: [['attempt', 'DESC']] });
  const user = await models.User.findByPk(userId, { attributes: ['fullName', 'email', 'phone'] });
  const provider = requireProvider();
  const ready = payment && payment.providerOrderId && ['PENDING', 'CREATED'].includes(payment.status);
  return {
    order: { id: order.id, orderNumber: order.orderNumber, status: order.status, paymentStatus: order.paymentStatus, totalMinor: order.totalMinor, paymentDueAt: order.paymentDueAt },
    payment: ready
      ? {
        provider: provider.name, keyId: provider.publicKey, testMode: !provider.live, providerOrderId: payment.providerOrderId, attempt: payment.attempt,
        amountMinor: payment.amountMinor, currency: 'INR', description: `Order ${order.orderNumber}`,
        prefill: { name: user?.fullName ?? undefined, email: user?.email ?? undefined, contact: user?.phone ?? undefined },
      }
      : null,
    retry: !ready && order.status === 'PENDING_PAYMENT',
  };
}

export async function placeOrder(req, { address, expectedTotalMinor, customerNote = null }, idempotencyKey) {
  const userId = customerOf(req);
  requireProvider();
  const shipping = await shippingSettings();
  const windowMinutes = await paymentWindowMinutes();
  const { orderId, paymentId } = await sequelize.transaction(async (transaction) => {
    const cart = await customerCart(userId, transaction, { lock: true });
    if (!cart) throw new ApiError(422, 'EMPTY_CART', 'Your cart is empty.');
    const { lines, issues } = await cartLines(cart.id, transaction);
    if (!lines.length) throw new ApiError(422, 'EMPTY_CART', 'Your cart is empty.');
    if (issues.length) throw new ApiError(409, 'CART_CHANGED', 'Some items in your cart changed. Please review your cart.', { details: { issues } });
    const { coupon, problem } = await cartCoupon(cart.coupon_id, userId, lines, transaction, { lock: true });
    if (problem) throw new ApiError(409, 'COUPON_INVALID', problem);
    const pricing = priceOrder({ lines, coupon, shipping });
    if (pricing.totalMinor <= 0) throw new ApiError(422, 'NOTHING_TO_PAY', 'This order has nothing to pay. Please remove the coupon or add an item.');
    if (pricing.totalMinor !== expectedTotalMinor) {
      throw new ApiError(409, 'PRICE_CHANGED', 'The total changed since you last saw it. Please check the new total.', { details: { pricing: toPricingView(pricing) } });
    }
    const where = await deliveryAddress(userId, address, transaction);
    if (!shippingQuote(where.pincode).serviceable) throw ApiError.validation({ pincode: 'We cannot deliver to this PIN code yet.' });

    const dueAt = new Date(Date.now() + windowMinutes * 60_000);
    const order = await models.Order.create({
      customerId: userId, status: 'PENDING_PAYMENT', paymentStatus: 'PENDING', paymentMethod: 'ONLINE', currency: 'INR',
      subtotalMinor: pricing.subtotalMinor, discountMinor: pricing.discountMinor, shippingMinor: pricing.shippingMinor, taxMinor: 0,
      taxIncludedMinor: pricing.taxIncludedMinor, totalMinor: pricing.totalMinor, couponId: coupon?.id ?? null, couponCodeSnapshot: coupon?.code ?? null,
      idempotencyKey: `${userId}:${idempotencyKey}`, customerNote, paymentDueAt: dueAt, pricing: toPricingView(pricing),
    }, { transaction });
    await models.OrderAddress.create({ orderId: order.id, addressType: 'SHIPPING', fullName: where.fullName, phone: where.phone, line1: where.line1, line2: where.line2 ?? null, landmark: where.landmark ?? null, city: where.city, state: where.state, pincode: where.pincode }, { transaction });

    const groups = new Map();
    for (const g of pricing.groups) {
      const so = await models.SellerOrder.create({ orderId: order.id, sellerId: g.sellerId, status: 'PENDING', subtotalMinor: g.subtotalMinor, discountMinor: g.discountMinor, shippingMinor: g.shippingMinor, taxMinor: 0, taxIncludedMinor: g.taxIncludedMinor, totalMinor: g.totalMinor }, { transaction });
      groups.set(g.sellerId, so.id);
    }
    for (const item of pricing.items) {
      await models.OrderItem.create({
        orderId: order.id, sellerOrderId: groups.get(item.sellerId), sellerId: item.sellerId, productId: item.productId, variantId: item.variantId,
        titleSnapshot: item.title, variantTitleSnapshot: item.variantTitle, skuSnapshot: item.sku, imageKeySnapshot: item.imageKey,
        unitPriceMinor: item.unitPriceMinor, quantity: item.quantity, discountMinor: item.discountMinor, taxMinor: 0,
        taxIncludedMinor: item.taxIncludedMinor, gstRateBp: item.gstRateBp, lineTotalMinor: item.lineTotalMinor, status: 'ACTIVE',
      }, { transaction });
    }
    // Hold the stock (variant-id order, so two checkouts cannot deadlock). Any line that cannot be held aborts everything.
    for (const item of [...pricing.items].sort((a, b) => a.variantId.localeCompare(b.variantId))) {
      await reserveStock({ variantId: item.variantId, quantity: item.quantity, orderId: order.id, userId, ttlMinutes: windowMinutes }, { transaction });
    }
    if (coupon) {
      const [counted] = await select('UPDATE coupons SET used_count = used_count + 1 WHERE id = :id AND (usage_limit_total IS NULL OR used_count < usage_limit_total) RETURNING id', { id: coupon.id }, transaction);
      if (!counted) throw new ApiError(409, 'COUPON_INVALID', 'This coupon has been fully used.');
      await models.CouponRedemption.create({ couponId: coupon.id, orderId: order.id, userId, discountMinor: pricing.couponValueMinor }, { transaction });
    }
    await sequelize.query("UPDATE carts SET status = 'CONVERTED', updated_at = now() WHERE id = :id", { replacements: { id: cart.id }, transaction });
    const payment = await models.Payment.create({ orderId: order.id, provider: requireProvider().name, amountMinor: pricing.totalMinor, status: 'CREATED', attempt: 1, idempotencyKey: `${order.id}:1` }, { transaction });
    await models.PaymentEvent.create({ paymentId: payment.id, eventType: 'CREATED', toStatus: 'CREATED', amountMinor: payment.amountMinor, source: 'API' }, { transaction });
    await history(order.id, { to: 'PENDING_PAYMENT', note: `Order placed; awaiting payment of ₹${(pricing.totalMinor / 100).toFixed(2)}.`, userId }, transaction);
    return { orderId: order.id, paymentId: payment.id };
  });

  const order = await models.Order.findByPk(orderId);
  await openProviderOrder(await models.Payment.findByPk(paymentId), order);
  return checkoutPayload(orderId, userId);
}

// ---- Paying (and paying again) ---------------------------------------------------------------------------------------

async function customersOrder(userId, orderId, transaction, lock = false) {
  const order = await models.Order.findOne({ where: { id: orderId, customerId: userId }, transaction, ...(lock && { lock: transaction.LOCK.UPDATE }) });
  if (!order) throw ApiError.notFound('Order not found.');
  return order;
}

/**
 * The payment details for an unpaid order: the open attempt, or a new attempt after a failure (or when the gateway could
 * not be reached the first time). Refused once the order is paid, cancelled or past its payment deadline.
 */
export async function startPayment(req, orderId) {
  const userId = customerOf(req);
  requireProvider();
  const created = await sequelize.transaction(async (transaction) => {
    const order = await customersOrder(userId, orderId, transaction, true);
    if (order.status !== 'PENDING_PAYMENT') throw new ApiError(409, 'NOT_PAYABLE', order.paymentStatus === 'PAID' ? 'This order is already paid.' : 'This order can no longer be paid.');
    if (order.paymentDueAt && new Date(order.paymentDueAt) <= new Date()) throw new ApiError(409, 'PAYMENT_WINDOW_CLOSED', 'The time to pay for this order has run out. Your items are back in your cart.');
    const last = await models.Payment.findOne({ where: { orderId }, order: [['attempt', 'DESC']], transaction, lock: transaction.LOCK.UPDATE });
    if (last && ['CAPTURED', 'AUTHORIZED'].includes(last.status)) throw new ApiError(409, 'PAYMENT_IN_PROGRESS', 'A payment for this order is already being completed.');
    if (last && last.status === 'PENDING' && last.providerOrderId) return null; // reuse the open attempt
    if (last && last.status === 'CREATED') return last.id; // the gateway order was never created: try again
    const payment = await models.Payment.create({ orderId, provider: requireProvider().name, amountMinor: order.totalMinor, status: 'CREATED', attempt: (last?.attempt ?? 0) + 1, idempotencyKey: `${orderId}:${(last?.attempt ?? 0) + 1}` }, { transaction });
    await models.PaymentEvent.create({ paymentId: payment.id, eventType: 'CREATED', toStatus: 'CREATED', amountMinor: payment.amountMinor, source: 'API', payload: { retry: true } }, { transaction });
    return payment.id;
  });
  if (created) await openProviderOrder(await models.Payment.findByPk(created), await models.Order.findByPk(orderId));
  return checkoutPayload(orderId, userId);
}

/**
 * The browser's report after Checkout: the signature proves the ids came from the gateway, and then the server asks the
 * gateway for the payment itself. Only that answer changes anything. If the gateway cannot be reached, the order stays
 * unpaid and the webhook or reconciliation finishes it.
 */
export async function verifyPayment(req, orderId, { providerOrderId, providerPaymentId, signature }) {
  const userId = customerOf(req);
  const provider = requireProvider();
  const order = await customersOrder(userId, orderId);
  const payment = await models.Payment.findOne({ where: { orderId, providerOrderId } });
  if (!payment) throw ApiError.validation({ providerOrderId: 'This payment does not belong to this order.' });
  if (!provider.verifyPaymentSignature({ providerOrderId, providerPaymentId, signature })) {
    await models.PaymentEvent.create({ paymentId: payment.id, eventType: 'INVALID_SIGNATURE', source: 'API', payload: { providerPaymentId } });
    throw new ApiError(400, 'INVALID_SIGNATURE', 'We could not confirm this payment. If money was taken, it will be matched automatically or refunded.');
  }
  let reported;
  try {
    reported = await provider.fetchPayment(providerPaymentId);
  } catch (error) {
    if (!(error instanceof PaymentProviderError)) throw error;
    logger.warn({ err: error, orderId }, 'gateway unreachable while confirming a payment; reconciliation will finish it');
    return { ...(await orderStatus(req, orderId)), confirmation: 'PENDING' };
  }
  if (reported.orderId !== providerOrderId) throw ApiError.validation({ providerPaymentId: 'This payment does not belong to this order.' });
  const outcome = await settleReportedPayment(payment.id, reported, 'API');
  if (outcome.mismatch) throw new ApiError(409, 'PAYMENT_MISMATCH', outcome.mismatch);
  return { ...(await orderStatus(req, order.id)), confirmation: reported.status === 'CAPTURED' ? 'CONFIRMED' : reported.status === 'FAILED' ? 'FAILED' : 'PENDING' };
}

/**
 * Where an order stands, for the page the customer lands on after paying. If its payment is still open and was not
 * checked in the last 20 seconds, the gateway is asked (so a missed webhook does not leave the customer waiting).
 */
export async function orderStatus(req, orderId, { refresh = false } = {}) {
  const userId = customerOf(req);
  let order = await customersOrder(userId, orderId);
  if (refresh && order.status === 'PENDING_PAYMENT') {
    const open = await models.Payment.findOne({ where: { orderId, status: ['PENDING', 'AUTHORIZED'] }, order: [['attempt', 'DESC']] });
    if (open?.providerOrderId && (!open.lastCheckedAt || Date.now() - new Date(open.lastCheckedAt).getTime() > 20_000)) {
      await reconcilePayment(open.id).catch((error) => logger.warn({ err: error, orderId }, 'status refresh could not reach the gateway'));
      order = await customersOrder(userId, orderId);
    }
  }
  const last = await models.Payment.findOne({ where: { orderId }, order: [['attempt', 'DESC']] });
  return {
    id: order.id, orderNumber: order.orderNumber, status: order.status, paymentStatus: order.paymentStatus, totalMinor: order.totalMinor,
    paymentDueAt: order.status === 'PENDING_PAYMENT' ? order.paymentDueAt : null,
    lastPayment: last ? { attempt: last.attempt, status: last.status, method: last.method, failureReason: last.failureReason } : null,
  };
}
