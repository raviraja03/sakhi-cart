import { checkoutApi, newIdempotencyKey } from '../../data/api/shopApi.js';
import { openCheckout } from '../../lib/razorpay.js';

/**
 * Paying an order (live store). The Razorpay window takes the payment; what it returns goes to our server, which checks
 * the signature and asks Razorpay itself. The order counts as paid only when the server says so.
 *
 * Resolves to one of:
 *   { outcome: 'confirmed', order }   the server confirmed the payment
 *   { outcome: 'pending', order }     paid in the window, but the server could not confirm yet (it will, by webhook)
 *   { outcome: 'failed', reason }     declined; the customer can try again
 *   { outcome: 'dismissed' }          the window was closed without paying
 */
export async function payWith(orderId, payment) {
  const result = await openCheckout(payment);
  if (result.status === 'dismissed') return { outcome: 'dismissed' };
  if (result.status === 'failed') return { outcome: 'failed', reason: result.reason };
  const order = await checkoutApi.verify(orderId, result.response);
  if (order.confirmation === 'CONFIRMED' || order.paymentStatus === 'PAID') return { outcome: 'confirmed', order };
  if (order.confirmation === 'FAILED') return { outcome: 'failed', reason: order.lastPayment?.failureReason ?? 'The payment did not go through.' };
  return { outcome: 'pending', order };
}

/** A new payment attempt for an unpaid order, then the Razorpay window. */
export async function payAgain(orderId) {
  const started = await checkoutApi.pay(orderId, newIdempotencyKey());
  if (!started.payment) return { outcome: 'failed', reason: 'The payment could not be started. Please try again in a moment.' };
  return payWith(orderId, started.payment);
}
