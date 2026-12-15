import { models } from '../../src/db/models/index.js';
import { makeAccount, makeOrder, sellerWithProduct } from './auth.js';

/**
 * Orders for back-office tests. Checkout is not built yet, so orders are inserted directly, in the shape checkout will use:
 * one parent order, a seller order per seller, items, a shipping address and (for paid orders) a captured payment.
 */
export async function placedOrder({ customer, seller, quantity = 1, status = 'CONFIRMED', paymentStatus = 'PAID', placedAt = new Date(), method = 'ONLINE' } = {}) {
  const buyer = customer ?? (await makeAccount());
  const s = seller ?? (await sellerWithProduct());
  const { order, sellerOrders } = await makeOrder(buyer, [{ seller: s.seller, variant: s.variant, product: s.product, quantity }]);
  await order.update({ status, paymentStatus, placedAt, paymentMethod: method, ...(status === 'CANCELLED' && { cancelledAt: placedAt, cancellationReason: 'Test' }) });
  let payment = null;
  if (paymentStatus === 'PAID' || paymentStatus === 'PARTIALLY_REFUNDED' || paymentStatus === 'REFUNDED') {
    payment = await models.Payment.create({ orderId: order.id, provider: 'test', method: 'UPI', amountMinor: order.totalMinor, status: 'CAPTURED', capturedAt: placedAt });
  }
  const items = await models.OrderItem.findAll({ where: { orderId: order.id } });
  // The seller, product and variant come from `s` (which may be an earlier placedOrder result); this order's own fields win.
  return { ...s, order, sellerOrders, items, payment, customer: buyer };
}
