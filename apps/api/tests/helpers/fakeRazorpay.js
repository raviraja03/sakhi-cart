import { createHmac, randomBytes } from 'node:crypto';
import { createRazorpay } from '../../src/integrations/payments/razorpay.js';

/**
 * TESTS ONLY: an in-memory stand-in for Razorpay's REST API, wired into the REAL adapter (createRazorpay) through its
 * fetch function, so the adapter's requests, error handling and signature checks are exercised. Test code decides what
 * the customer did at the gateway (pay, fail) and can make the next calls time out or fail.
 * Secrets here are throwaway test values.
 */
export const TEST_KEYS = { keyId: 'rzp_test_FakeKey123', keySecret: 'test-key-secret-123456', webhookSecret: 'test-webhook-secret-123456' };
const id = (prefix) => `${prefix}_${randomBytes(7).toString('hex')}`;
const hmac = (secret, text) => createHmac('sha256', secret).update(text).digest('hex');

export function createFakeRazorpay() {
  const orders = new Map();
  const payments = new Map();
  const refunds = new Map();
  const faults = []; // { match: RegExp, kind: 'timeout' | 'status', status }
  const calls = [];

  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const notFound = () => json(400, { error: { code: 'BAD_REQUEST_ERROR', description: 'The id provided does not exist' } });

  async function fetchImpl(url, init = {}) {
    const method = init.method ?? 'GET';
    const path = new URL(url).pathname.replace(/^\/v1/, '');
    calls.push({ method, path, body: init.body ? JSON.parse(init.body) : undefined, auth: init.headers?.Authorization });
    const fault = faults.findIndex((f) => f.match.test(`${method} ${path}`));
    if (fault >= 0) {
      const [f] = faults.splice(fault, 1);
      if (f.kind === 'timeout') { const e = new Error('The operation was aborted due to timeout'); e.name = 'TimeoutError'; throw e; }
      return json(f.status, { error: { code: 'SERVER_ERROR', description: 'Simulated gateway error' } });
    }
    const expected = `Basic ${Buffer.from(`${TEST_KEYS.keyId}:${TEST_KEYS.keySecret}`).toString('base64')}`;
    if (init.headers?.Authorization !== expected) return json(401, { error: { code: 'BAD_REQUEST_ERROR', description: 'Authentication failed' } });
    const body = init.body ? JSON.parse(init.body) : {};
    let m;
    if (method === 'POST' && path === '/orders') {
      const o = { id: id('order'), entity: 'order', amount: body.amount, currency: body.currency, receipt: body.receipt, status: 'created', notes: body.notes };
      orders.set(o.id, o);
      return json(200, o);
    }
    if ((m = path.match(/^\/orders\/([^/]+)\/payments$/)) && method === 'GET') {
      if (!orders.has(m[1])) return notFound();
      return json(200, { entity: 'collection', items: [...payments.values()].filter((p) => p.order_id === m[1]) });
    }
    if ((m = path.match(/^\/payments\/([^/]+)$/)) && method === 'GET') return payments.has(m[1]) ? json(200, payments.get(m[1])) : notFound();
    if ((m = path.match(/^\/payments\/([^/]+)\/capture$/)) && method === 'POST') {
      const p = payments.get(m[1]);
      if (!p || p.status !== 'authorized' || p.amount !== body.amount) return json(400, { error: { code: 'BAD_REQUEST_ERROR', description: 'Cannot capture' } });
      p.status = 'captured';
      p.captured = true;
      return json(200, p);
    }
    if ((m = path.match(/^\/payments\/([^/]+)\/refunds$/)) && method === 'GET') return json(200, { items: [...refunds.values()].filter((r) => r.payment_id === m[1]) });
    if ((m = path.match(/^\/payments\/([^/]+)\/refund$/)) && method === 'POST') {
      const p = payments.get(m[1]);
      if (!p || p.status !== 'captured') return json(400, { error: { code: 'BAD_REQUEST_ERROR', description: 'Payment not captured' } });
      if (p.amount_refunded + body.amount > p.amount) return json(400, { error: { code: 'BAD_REQUEST_ERROR', description: 'The total refund amount is greater than the payment amount' } });
      p.amount_refunded += body.amount;
      const r = { id: id('rfnd'), entity: 'refund', payment_id: p.id, amount: body.amount, currency: 'INR', receipt: body.receipt, status: 'pending' };
      refunds.set(r.id, r);
      return json(200, r);
    }
    if ((m = path.match(/^\/refunds\/([^/]+)$/)) && method === 'GET') return refunds.has(m[1]) ? json(200, refunds.get(m[1])) : notFound();
    return notFound();
  }

  const adapter = createRazorpay({ ...TEST_KEYS, apiBase: 'https://api.razorpay.test/v1', timeoutMs: 2000, fetchImpl });

  return {
    adapter,
    calls,
    orders,
    payments,
    refunds,
    /** The next request matching `match` (e.g. /POST \/orders/) times out or answers with an error status. */
    failNext(match, kind = 'timeout', status = 500) { faults.push({ match, kind, status }); },
    /** The customer pays the gateway order. status: captured (default), authorized or failed. */
    pay(orderId, { status = 'captured', method = 'upi', amount } = {}) {
      const o = orders.get(orderId);
      const p = {
        id: id('pay'), entity: 'payment', order_id: orderId, amount: amount ?? o.amount, currency: 'INR', status, method, captured: status === 'captured', amount_refunded: 0,
        error_code: status === 'failed' ? 'BAD_REQUEST_ERROR' : null, error_description: status === 'failed' ? 'Payment declined by the bank' : null, created_at: Math.floor(Date.now() / 1000),
      };
      payments.set(p.id, p);
      if (status === 'captured') o.status = 'paid';
      else o.status = 'attempted';
      return p;
    },
    /** What Checkout hands to the browser after a payment. */
    checkoutResponse: (payment) => ({ providerOrderId: payment.order_id, providerPaymentId: payment.id, signature: hmac(TEST_KEYS.keySecret, `${payment.order_id}|${payment.id}`) }),
    /** A signed webhook delivery: { body (Buffer), headers }. */
    webhook(event, { payment, refund, eventId = id('evt'), secret = TEST_KEYS.webhookSecret } = {}) {
      const payload = { entity: 'event', event, contains: [payment ? 'payment' : 'refund'], payload: { ...(payment && { payment: { entity: payment } }), ...(refund && { refund: { entity: refund } }) }, created_at: Math.floor(Date.now() / 1000) };
      const body = Buffer.from(JSON.stringify(payload));
      return { body, headers: { 'Content-Type': 'application/json', 'X-Razorpay-Signature': hmac(secret, body), 'X-Razorpay-Event-Id': eventId } };
    },
    processRefund(refundId, status = 'processed') { const r = refunds.get(refundId); r.status = status; return r; },
  };
}
