// END-TO-END TESTS ONLY: a local stand-in for Razorpay, so the browser tests can run a whole checkout without the
// internet, without real credentials and without any real money. It answers the REST calls the API's real Razorpay
// adapter makes (orders, payments, capture, refunds) for the throwaway key pair below, and offers one test-only route,
// POST /__e2e/pay, which the stub checkout script in the browser calls to "pay" an order the way the Razorpay window
// would: it records the payment and returns the ids with a signature made from the (fake) key secret, exactly as the
// real window hands them to the page. The API then checks that signature AND asks this gateway, as it would Razorpay.
//
// Never point a real API at this: the keys are public test values and the server accepts any payment it is told about.
import { createHmac, randomBytes } from 'node:crypto';
import http from 'node:http';

export const FAKE_KEYS = { keyId: 'rzp_test_E2eFakeKey001', keySecret: 'e2e-fake-key-secret-0001', webhookSecret: 'e2e-fake-webhook-secret-0001' };

const id = (prefix) => `${prefix}_${randomBytes(7).toString('hex')}`;
const hmac = (text) => createHmac('sha256', FAKE_KEYS.keySecret).update(text).digest('hex');

export function startFakeRazorpay(port = 4199) {
  const orders = new Map();
  const payments = new Map();
  const refunds = new Map();
  const expectedAuth = `Basic ${Buffer.from(`${FAKE_KEYS.keyId}:${FAKE_KEYS.keySecret}`).toString('base64')}`;

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString('utf8');
    const body = raw ? JSON.parse(raw) : {};
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' });
      res.end(JSON.stringify(data));
    };
    const notFound = () => send(400, { error: { code: 'BAD_REQUEST_ERROR', description: 'The id provided does not exist' } });

    if (req.method === 'OPTIONS') return send(204, {});
    // The browser stub (playing the Razorpay window): pay an order, or fail the attempt.
    if (url.pathname === '/__e2e/pay' && req.method === 'POST') {
      const order = orders.get(body.orderId);
      if (!order) return notFound();
      const failed = body.outcome === 'failed';
      const p = {
        id: id('pay'), entity: 'payment', order_id: order.id, amount: order.amount, currency: order.currency, method: 'upi',
        status: failed ? 'failed' : 'captured', captured: !failed, amount_refunded: 0,
        error_description: failed ? 'Payment declined by the bank (test).' : null, created_at: Math.floor(Date.now() / 1000),
      };
      payments.set(p.id, p);
      if (failed) return send(200, { error: { description: p.error_description, metadata: { payment_id: p.id, order_id: order.id } } });
      order.status = 'paid';
      return send(200, { razorpay_order_id: order.id, razorpay_payment_id: p.id, razorpay_signature: hmac(`${order.id}|${p.id}`) });
    }
    if (url.pathname === '/__e2e/state') return send(200, { orders: [...orders.values()], payments: [...payments.values()], refunds: [...refunds.values()] });

    // The REST API, as the server-side adapter calls it.
    if (req.headers.authorization !== expectedAuth) return send(401, { error: { code: 'BAD_REQUEST_ERROR', description: 'Authentication failed' } });
    const path = url.pathname.replace(/^\/v1/, '');
    let m;
    if (req.method === 'POST' && path === '/orders') {
      const o = { id: id('order'), entity: 'order', amount: body.amount, currency: body.currency, receipt: body.receipt, status: 'created', notes: body.notes };
      orders.set(o.id, o);
      return send(200, o);
    }
    if ((m = path.match(/^\/orders\/([^/]+)\/payments$/)) && req.method === 'GET') {
      if (!orders.has(m[1])) return notFound();
      return send(200, { entity: 'collection', items: [...payments.values()].filter((p) => p.order_id === m[1]) });
    }
    if ((m = path.match(/^\/payments\/([^/]+)$/)) && req.method === 'GET') return payments.has(m[1]) ? send(200, payments.get(m[1])) : notFound();
    if ((m = path.match(/^\/payments\/([^/]+)\/capture$/)) && req.method === 'POST') {
      const p = payments.get(m[1]);
      if (!p || p.status !== 'authorized') return send(400, { error: { code: 'BAD_REQUEST_ERROR', description: 'Cannot capture' } });
      p.status = 'captured';
      p.captured = true;
      return send(200, p);
    }
    if ((m = path.match(/^\/payments\/([^/]+)\/refunds$/)) && req.method === 'GET') return send(200, { items: [...refunds.values()].filter((r) => r.payment_id === m[1]) });
    if ((m = path.match(/^\/payments\/([^/]+)\/refund$/)) && req.method === 'POST') {
      const p = payments.get(m[1]);
      if (!p || p.status !== 'captured') return send(400, { error: { code: 'BAD_REQUEST_ERROR', description: 'Payment not captured' } });
      if (p.amount_refunded + body.amount > p.amount) return send(400, { error: { code: 'BAD_REQUEST_ERROR', description: 'The total refund amount is greater than the payment amount' } });
      p.amount_refunded += body.amount;
      const r = { id: id('rfnd'), entity: 'refund', payment_id: p.id, amount: body.amount, currency: 'INR', receipt: body.receipt, status: 'processed' };
      refunds.set(r.id, r);
      return send(200, r);
    }
    if ((m = path.match(/^\/refunds\/([^/]+)$/)) && req.method === 'GET') return refunds.has(m[1]) ? send(200, refunds.get(m[1])) : notFound();
    return notFound();
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}
