import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The live payment flow in the browser, with Razorpay's window and our API both simulated. The point: nothing counts as
 * paid unless our server says so after checking with the gateway.
 */

function fakeApi(routes) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const path = String(url).replace(/^\/api\/v1/, '').split('?')[0];
    calls.push({ method, path, body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers ?? {} });
    const key = Object.keys(routes).find((k) => { const [m, p] = k.split(' '); return m === method && new RegExp(`^${p.replace(/:[^/]+/g, '[^/]+')}$`).test(path); });
    if (!key) return new Response(JSON.stringify({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } }), { status: 404 });
    const [status, data] = await routes[key]();
    return new Response(JSON.stringify({ success: status < 400, data, error: status >= 400 ? data : undefined }), { status });
  }));
  return calls;
}

/** A stand-in for window.Razorpay: `scenario` decides what the customer does in the window. */
function fakeRazorpay(scenario) {
  window.Razorpay = class {
    constructor(options) { this.options = options; this.handlers = {}; }
    on(event, fn) { this.handlers[event] = fn; }
    open() { queueMicrotask(() => scenario(this)); }
  };
}

const payment = { keyId: 'rzp_test_x', providerOrderId: 'order_1', amountMinor: 89800, currency: 'INR', description: 'Order SC100001', prefill: {} };

async function load() {
  vi.stubEnv('VITE_API_BASE_URL', '/api/v1');
  vi.stubEnv('VITE_CATALOGUE_SOURCE', 'api');
  vi.resetModules();
  return { pay: await import('./payOrder.js'), summary: await import('../cart/useCartSummary.js') };
}

describe('live payments in the browser', () => {
  let m;
  beforeEach(async () => { m = await load(); });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    delete window.Razorpay;
    vi.resetModules();
  });

  it('opens Razorpay with the server\'s order and confirms only through the server', async () => {
    const calls = fakeApi({ 'POST /checkout/orders/:id/verify': async () => [200, { id: 'o1', status: 'CONFIRMED', paymentStatus: 'PAID', confirmation: 'CONFIRMED' }] });
    let opened;
    fakeRazorpay((rzp) => { opened = rzp.options; rzp.options.handler({ razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_9', razorpay_signature: 'sig' }); });
    const result = await m.pay.payWith('o1', payment);
    expect(opened).toMatchObject({ key: 'rzp_test_x', order_id: 'order_1', amount: 89800, currency: 'INR', name: 'Sakhi Cart' });
    expect(result.outcome).toBe('confirmed');
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/checkout/orders/o1/verify', body: { providerOrderId: 'order_1', providerPaymentId: 'pay_9', signature: 'sig' } });
  });

  it('reports pending when the server could not confirm yet, never "paid"', async () => {
    fakeApi({ 'POST /checkout/orders/:id/verify': async () => [200, { id: 'o1', status: 'PENDING_PAYMENT', paymentStatus: 'PENDING', confirmation: 'PENDING' }] });
    fakeRazorpay((rzp) => rzp.options.handler({ razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_9', razorpay_signature: 'sig' }));
    expect((await m.pay.payWith('o1', payment)).outcome).toBe('pending');
  });

  it('reports a declined payment, and a closed window, without calling the server', async () => {
    const calls = fakeApi({});
    fakeRazorpay((rzp) => { rzp.handlers['payment.failed']({ error: { description: 'Your bank declined the payment.' } }); rzp.options.modal.ondismiss(); });
    expect(await m.pay.payWith('o1', payment)).toEqual({ outcome: 'failed', reason: 'Your bank declined the payment.' });
    fakeRazorpay((rzp) => rzp.options.modal.ondismiss());
    expect(await m.pay.payWith('o1', payment)).toEqual({ outcome: 'dismissed' });
    expect(calls).toHaveLength(0);
  });

  it('starts a new attempt with its own idempotency key', async () => {
    const calls = fakeApi({
      'POST /checkout/orders/:id/pay': async () => [200, { order: { id: 'o1' }, payment: { ...payment, attempt: 2 } }],
      'POST /checkout/orders/:id/verify': async () => [200, { id: 'o1', status: 'CONFIRMED', paymentStatus: 'PAID', confirmation: 'CONFIRMED' }],
    });
    fakeRazorpay((rzp) => rzp.options.handler({ razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_10', razorpay_signature: 'sig' }));
    expect((await m.pay.payAgain('o1')).outcome).toBe('confirmed');
    expect(calls[0].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{16,}$/i);
  });

  it('shows the server\'s cart totals, including how far free shipping is', () => {
    const t = m.summary.totalsFromServer(
      { itemCount: 2, subtotalMinor: 120000, savingsMinor: 5000, discountMinor: 12000, shippingMinor: 9900, shippingWaived: null, freeShippingFromMinor: 149900, totalMinor: 117900 },
      { code: 'SAKHI10', applied: true, message: null },
    );
    expect(t).toMatchObject({ subtotalPaise: 120000, discountPaise: 12000, shippingPaise: 9900, shippingFree: false, freeShippingRemainingPaise: 41900, totalPaise: 117900, fromServer: true });
    expect(t.coupon).toEqual({ status: 'applied', code: 'SAKHI10', message: 'SAKHI10 applied.' });
    const unset = m.summary.totalsFromServer({ itemCount: 1, subtotalMinor: 100, discountMinor: 0, shippingMinor: 0, shippingWaived: { minor: 9900, by: 'coupon' }, freeShippingFromMinor: null, totalMinor: 100 }, { code: 'FREESHIP', applied: false, message: 'Add ₹10 more.' });
    expect(unset).toMatchObject({ shippingFree: true, shippingFreeReason: 'coupon', freeShippingRemainingPaise: null });
    expect(unset.coupon.status).toBe('below-minimum');
  });
});
