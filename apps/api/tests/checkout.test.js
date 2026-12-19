import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { models } from '../src/db/models/index.js';
import { setPaymentProviderForTests } from '../src/integrations/payments/index.js';
import { clearSettingsCache } from '../src/modules/backoffice/settings.service.js';
import { expireUnpaidOrders, reconcileOpenPayments, retryRefunds } from '../src/modules/checkout/payments.service.js';
import { clearTransactionalData, prepareDatabase, reseed, sequelize } from './helpers/db.js';
import { bearer, makeAccount, resetRoleCache, signIn } from './helpers/auth.js';
import { makeProduct } from './helpers/factories.js';
import { createFakeRazorpay } from './helpers/fakeRazorpay.js';

const app = createApp();
const ORIGIN = 'http://localhost:5173';
const ADDRESS = { fullName: 'Asha Rao', phone: '+919876543210', line1: '12 MG Road', city: 'Pune', state: 'Maharashtra', pincode: '411001' };
const key = () => randomUUID();
let gw;

async function setting(k, value) {
  if (value === null) { await models.SystemSetting.destroy({ where: { key: k } }); clearSettingsCache(); return; }
  const [row] = await models.SystemSetting.findOrCreate({ where: { key: k }, defaults: { key: k, value } });
  await row.update({ value });
  clearSettingsCache();
}

async function shopper() {
  const customer = await makeAccount();
  const { token } = await signIn(app, 'customer', customer);
  const h = (extra = {}) => ({ ...bearer(token), Origin: ORIGIN, ...extra });
  const api = {
    customer,
    token,
    add: (variantId, quantity = 1) => request(app).post('/api/v1/cart/items').set(h()).send({ variantId, quantity }),
    cart: () => request(app).get('/api/v1/cart').set(h()),
    coupon: (code) => request(app).post('/api/v1/cart/coupon').set(h()).send({ code }),
    quote: (pincode = '411001') => request(app).post('/api/v1/checkout/quote').set(h()).send({ pincode }),
    place: (body, k = key()) => request(app).post('/api/v1/checkout/orders').set(h({ 'Idempotency-Key': k })).send(body),
    pay: (orderId, k = key()) => request(app).post(`/api/v1/checkout/orders/${orderId}/pay`).set(h({ 'Idempotency-Key': k })),
    verify: (orderId, body) => request(app).post(`/api/v1/checkout/orders/${orderId}/verify`).set(h()).send(body),
    status: (orderId, refresh = false) => request(app).get(`/api/v1/checkout/orders/${orderId}/status${refresh ? '?refresh=1' : ''}`).set(h()),
    details: (orderId) => request(app).get(`/api/v1/me/orders/${orderId}/details`).set(h()),
    cancel: (orderId, body) => request(app).post(`/api/v1/me/orders/${orderId}/cancel`).set(h()).send(body),
    /** Quotes, then places the order for the quoted total. */
    async checkout(k = key(), status = 201) {
      const q = (await api.quote().expect(200)).body.data;
      const res = await api.place({ address: ADDRESS, expectedTotalMinor: q.pricing.totalMinor }, k);
      assert.equal(res.status, status, JSON.stringify(res.body));
      return res;
    },
  };
  return api;
}

const webhook = (d) => request(app).post('/api/v1/webhooks/razorpay').set(d.headers).send(d.body.toString('utf8'));
const stock = async (variantId) => (await models.InventoryItem.findOne({ where: { variantId } })).get({ plain: true });

describe('checkout and payments', () => {
  before(async () => { await prepareDatabase(); await reseed(); });
  beforeEach(async () => {
    await clearTransactionalData();
    resetRoleCache();
    gw = createFakeRazorpay();
    setPaymentProviderForTests(gw.adapter);
    await setting('checkout.shipping_flat_minor', 9900);
    await setting('checkout.free_shipping_threshold_minor', null);
    await setting('tax.default_gst_rate_bp', 1200);
    await setting('checkout.stock_reservation_minutes', 15);
  });
  afterEach(() => setPaymentProviderForTests(undefined));
  after(async () => { await clearTransactionalData(); await sequelize.close(); });

  it('prices on the server: coupons, shipping, GST included, and a stale total is refused', async () => {
    const { variants: [v] } = await makeProduct({ price: 79900, stock: 10 });
    const s = await shopper();
    await s.add(v.id, 2).expect(200);
    let q = (await s.quote().expect(200)).body.data;
    assert.deepEqual([q.pricing.subtotalMinor, q.pricing.discountMinor, q.pricing.shippingMinor, q.pricing.totalMinor], [159800, 0, 9900, 169700]);
    assert.equal(q.pricing.taxIncludedMinor, Math.round((159800 * 1200) / 11200), 'GST contained in the price, not added');
    assert.equal(q.canPlaceOrder, true);

    await models.Coupon.create({ code: 'SAKHI10', discountType: 'PERCENT', discountValue: 1000, maxDiscountMinor: 50000 });
    await models.Coupon.create({ code: 'BIG500', discountType: 'FIXED', discountValue: 50000, minOrderMinor: 500000 });
    assert.match((await s.coupon('BIG500').expect(422)).body.error.message, /more to use this coupon/);
    await s.coupon('NOPE99').expect(422);
    const cart = (await s.coupon('sakhi10').expect(200)).body.data;
    assert.deepEqual(cart.coupon, { code: 'SAKHI10', applied: true, message: null });
    assert.equal(cart.totals.discountMinor, 15980);
    q = (await s.quote().expect(200)).body.data;
    assert.equal(q.pricing.totalMinor, 159800 - 15980 + 9900);

    const stale = await s.place({ address: ADDRESS, expectedTotalMinor: 159800 }).expect(409);
    assert.equal(stale.body.error.code, 'PRICE_CHANGED');
    assert.equal(stale.body.error.details.pricing.totalMinor, q.pricing.totalMinor);
    await s.place({ address: ADDRESS, expectedTotalMinor: q.pricing.totalMinor, unitPriceMinor: 1 }).expect(400); // no price fields accepted
    await s.place({ address: { ...ADDRESS, pincode: '012345' }, expectedTotalMinor: q.pricing.totalMinor }).expect(400);
    assert.equal(await models.Order.count(), 0, 'nothing was created');
  });

  it('places exactly one order per idempotency key, holds the stock, closes the cart and opens a gateway order', async () => {
    const { variants: [v] } = await makeProduct({ price: 50000, stock: 5 });
    const s = await shopper();
    await s.add(v.id, 2).expect(200);
    const k = key();
    const placed = await s.checkout(k);
    assert.equal(placed.status, 201, JSON.stringify(placed.body));
    const { order, payment } = placed.body.data;
    assert.equal(order.status, 'PENDING_PAYMENT');
    assert.equal(payment.keyId, 'rzp_test_FakeKey123');
    assert.equal(payment.testMode, true);
    assert.equal(gw.orders.get(payment.providerOrderId).amount, order.totalMinor);
    assert.equal((await stock(v.id)).reserved, 2);
    assert.equal((await s.cart().expect(200)).body.data.items.length, 0, 'the cart was turned into the order');

    const again = await s.place({ address: ADDRESS, expectedTotalMinor: order.totalMinor }, k).expect(201);
    assert.equal(again.headers['idempotent-replayed'], 'true');
    assert.equal(again.body.data.order.id, order.id);
    assert.equal(await models.Order.count(), 1);
    assert.equal(gw.orders.size, 1);
    assert.equal((await s.place({ address: { ...ADDRESS, city: 'Mumbai' }, expectedTotalMinor: order.totalMinor }, k).expect(422)).body.error.code, 'IDEMPOTENCY_KEY_REUSED');
    await s.quote().expect(422); // a different key finds an empty cart
    await s.place({ address: ADDRESS, expectedTotalMinor: order.totalMinor }).expect(422);
  });

  it('marks an order paid only when the gateway confirms it, and lets a failed payment be retried', async () => {
    const { variants: [v] } = await makeProduct({ price: 50000, stock: 5 });
    const s = await shopper();
    await s.add(v.id, 1).expect(200);
    const { order, payment } = (await s.checkout()).body.data;

    // A forged callback (made-up signature) changes nothing.
    const forged = await s.verify(order.id, { providerOrderId: payment.providerOrderId, providerPaymentId: 'pay_madeup', signature: 'a'.repeat(64) }).expect(400);
    assert.equal(forged.body.error.code, 'INVALID_SIGNATURE');

    // The bank declines: the gateway says failed, so the order stays unpaid and can be paid again.
    const declined = gw.pay(payment.providerOrderId, { status: 'failed' });
    const failed = (await s.verify(order.id, gw.checkoutResponse(declined)).expect(200)).body.data;
    assert.equal(failed.confirmation, 'FAILED');
    assert.equal(failed.status, 'PENDING_PAYMENT');
    assert.equal(failed.lastPayment.failureReason, 'Payment declined by the bank');

    const retry = (await s.pay(order.id).expect(200)).body.data;
    assert.equal(retry.payment.attempt, 2);
    assert.notEqual(retry.payment.providerOrderId, payment.providerOrderId);
    const paid = gw.pay(retry.payment.providerOrderId, { status: 'captured', method: 'card' });
    const done = (await s.verify(order.id, gw.checkoutResponse(paid)).expect(200)).body.data;
    assert.equal(done.confirmation, 'CONFIRMED');
    assert.equal(done.status, 'CONFIRMED');
    assert.equal(done.paymentStatus, 'PAID');

    const inv = await stock(v.id);
    assert.deepEqual([inv.onHand, inv.reserved], [4, 0], 'the held unit was sold');
    const row = await models.Order.findByPk(order.id);
    assert.ok(row.placedAt);
    const p2 = await models.Payment.findOne({ where: { orderId: order.id, attempt: 2 } });
    assert.deepEqual([p2.status, p2.method], ['CAPTURED', 'CARD']);
    await s.pay(order.id).expect(409);
    const details = (await s.details(order.id).expect(200)).body.data;
    assert.deepEqual(details.payments.map((p) => p.status), ['FAILED', 'CAPTURED']);
    assert.ok(details.timeline.some((t) => /Payment of ₹\d/.test(t.note ?? '')));
  });

  it('confirms through signed webhooks once, refuses bad signatures and ignores duplicates', async () => {
    const { variants: [v] } = await makeProduct({ price: 30000, stock: 5 });
    const s = await shopper();
    await s.add(v.id, 1).expect(200);
    const { order, payment } = (await s.checkout()).body.data;
    const paid = gw.pay(payment.providerOrderId);

    await webhook(gw.webhook('payment.captured', { payment: paid, secret: 'not-the-secret' })).expect(400);
    assert.equal((await models.Order.findByPk(order.id)).status, 'PENDING_PAYMENT');

    const delivery = gw.webhook('payment.captured', { payment: paid });
    assert.equal((await webhook(delivery).expect(200)).body.data.status, 'PROCESSED');
    const replays = await Promise.all([webhook(delivery), webhook(delivery), webhook(gw.webhook('order.paid', { payment: paid }))]);
    assert.ok(replays.every((r) => r.status === 200));
    assert.equal((await models.Order.findByPk(order.id)).status, 'CONFIRMED');
    const events = await models.PaymentEvent.count({ where: { eventType: 'CAPTURED' } });
    assert.equal(events, 1, 'captured exactly once');
    assert.equal((await stock(v.id)).onHand, 4, 'stock taken once');
    assert.equal(await models.WebhookEvent.count({ where: { status: 'PROCESSED' } }), 2);

    // A late "failed" event for another attempt of a paid order changes nothing.
    await webhook(gw.webhook('payment.failed', { payment: { ...paid, id: 'pay_other', status: 'failed' } })).expect(200);
    assert.equal((await models.Payment.findOne({ where: { orderId: order.id } })).status, 'CAPTURED');
  });

  it('survives gateway timeouts without losing or wrongly confirming the order', async () => {
    const { variants: [v] } = await makeProduct({ price: 20000, stock: 5 });
    const s = await shopper();
    await s.add(v.id, 1).expect(200);
    gw.failNext(/^POST \/orders$/, 'timeout');
    const first = (await s.checkout()).body.data;
    assert.equal(first.payment, null, 'no gateway order yet');
    assert.equal(first.retry, true);
    assert.equal(first.order.status, 'PENDING_PAYMENT');

    const ready = (await s.pay(first.order.id).expect(200)).body.data;
    assert.equal(ready.payment.attempt, 1, 'the same attempt, now with a gateway order');
    const paid = gw.pay(ready.payment.providerOrderId);

    gw.failNext(/^GET \/payments\//, 'timeout');
    const pending = (await s.verify(first.order.id, gw.checkoutResponse(paid)).expect(200)).body.data;
    assert.equal(pending.confirmation, 'PENDING');
    assert.equal(pending.status, 'PENDING_PAYMENT', 'not confirmed without the gateway');

    // The customer's status page asks the gateway itself.
    await models.Payment.update({ lastCheckedAt: new Date(Date.now() - 60_000) }, { where: { orderId: first.order.id } });
    const after = (await s.status(first.order.id, true).expect(200)).body.data;
    assert.equal(after.status, 'CONFIRMED');

    // A webhook whose processing fails is answered 500 (the gateway retries) and processed on the retry.
    const { variants: [w] } = await makeProduct({ price: 20000, stock: 5 });
    await s.add(w.id, 1).expect(200);
    const second = (await s.checkout()).body.data;
    const paid2 = gw.pay(second.payment.providerOrderId);
    const delivery = gw.webhook('payment.captured', { payment: paid2 });
    await sequelize.query("CREATE OR REPLACE FUNCTION sakhi_test_block() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'simulated outage'; END; $$ LANGUAGE plpgsql");
    await sequelize.query('CREATE TRIGGER sakhi_test_block BEFORE INSERT ON payment_events FOR EACH ROW EXECUTE FUNCTION sakhi_test_block()');
    try {
      await webhook(delivery).expect(500);
    } finally {
      await sequelize.query('DROP TRIGGER IF EXISTS sakhi_test_block ON payment_events');
      await sequelize.query('DROP FUNCTION IF EXISTS sakhi_test_block()');
    }
    assert.equal((await models.WebhookEvent.findOne({ where: { eventId: delivery.headers['X-Razorpay-Event-Id'] } })).status, 'FAILED');
    assert.equal((await webhook(delivery).expect(200)).body.data.status, 'PROCESSED');
    assert.equal((await models.Order.findByPk(second.order.id)).status, 'CONFIRMED');
  });

  it('cancels unpaid orders after the deadline (asking the gateway first) and refunds a payment that arrives late', async () => {
    const { variants: [v] } = await makeProduct({ price: 40000, stock: 3 });
    await models.Coupon.create({ code: 'ONCE', discountType: 'FIXED', discountValue: 5000, usageLimitTotal: 1 });
    const s = await shopper();
    await s.add(v.id, 2).expect(200);
    await s.coupon('ONCE').expect(200);
    const { order, payment } = (await s.checkout()).body.data;
    assert.equal((await models.Coupon.findOne({ where: { code: 'ONCE' } })).usedCount, 1);

    // Paid at the gateway but the webhook never came: the sweeper finds it instead of cancelling.
    const { variants: [w] } = await makeProduct({ price: 40000, stock: 3 });
    const other = await shopper();
    await other.add(w.id, 1).expect(200);
    const kept = (await other.checkout()).body.data;
    gw.pay(kept.payment.providerOrderId);

    await models.Order.update({ paymentDueAt: new Date(Date.now() - 1000) }, { where: {} });
    const swept = await expireUnpaidOrders();
    assert.deepEqual(swept, { checked: 2, cancelled: 1 });
    assert.equal((await models.Order.findByPk(kept.order.id)).status, 'CONFIRMED');

    const cancelled = await models.Order.findByPk(order.id);
    assert.equal(cancelled.status, 'CANCELLED');
    assert.equal((await stock(v.id)).reserved, 0, 'held stock released');
    assert.equal((await models.Coupon.findOne({ where: { code: 'ONCE' } })).usedCount, 0, 'coupon use given back');
    const cart = (await s.cart().expect(200)).body.data;
    assert.equal(cart.items[0].quantity, 2, 'items back in the cart');
    assert.equal((await models.Payment.findByPk((await models.Payment.findOne({ where: { orderId: order.id } })).id)).status, 'EXPIRED');
    await s.pay(order.id).expect(409);

    // The customer completes the old payment anyway: the money is returned automatically.
    const late = gw.pay(payment.providerOrderId);
    await webhook(gw.webhook('payment.captured', { payment: late })).expect(200);
    const refund = await models.Refund.findOne({ where: { orderId: order.id } });
    assert.deepEqual([refund.status, refund.initiatedBy, refund.amountMinor], ['PROCESSING', 'SYSTEM', cancelled.totalMinor]);
    const gatewayRefund = gw.processRefund(refund.providerRefundId);
    await webhook(gw.webhook('refund.processed', { refund: gatewayRefund })).expect(200);
    assert.equal((await models.Refund.findByPk(refund.id)).status, 'COMPLETED');
    assert.equal((await models.Order.findByPk(order.id)).paymentStatus, 'REFUNDED');
  });

  it('never oversells: two customers racing for the last unit', async () => {
    const { variants: [v] } = await makeProduct({ price: 99900, stock: 1 });
    const a = await shopper();
    const b = await shopper();
    await a.add(v.id, 1).expect(200);
    await b.add(v.id, 1).expect(200);
    const [qa, qb] = await Promise.all([a.quote(), b.quote()]);
    const results = await Promise.all([
      a.place({ address: ADDRESS, expectedTotalMinor: qa.body.data.pricing.totalMinor }),
      b.place({ address: ADDRESS, expectedTotalMinor: qb.body.data.pricing.totalMinor }),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
    // Which check refuses the loser depends on timing: the stock hold inside the winner's transaction (OUT_OF_STOCK),
    // or, once the winner has committed, the cart check that already sees no stock (CART_CHANGED, "is out of stock").
    const loser = results.find((r) => r.status === 409).body.error;
    if (loser.code === 'CART_CHANGED') assert.equal(loser.details.issues[0].problem, 'is out of stock');
    else assert.equal(loser.code, 'OUT_OF_STOCK');
    const inv = await stock(v.id);
    assert.deepEqual([inv.onHand, inv.reserved], [1, 1]);
    assert.equal(await models.Order.count(), 1);
  });

  it('refunds a second payment for an already paid order', async () => {
    const { variants: [v] } = await makeProduct({ price: 25000, stock: 5 });
    const s = await shopper();
    await s.add(v.id, 1).expect(200);
    const { order, payment } = (await s.checkout()).body.data;
    const one = gw.pay(payment.providerOrderId);
    const two = gw.pay(payment.providerOrderId); // the customer paid twice in two windows
    await webhook(gw.webhook('payment.captured', { payment: one })).expect(200);
    await webhook(gw.webhook('payment.captured', { payment: two })).expect(200);
    assert.equal((await models.Order.findByPk(order.id)).status, 'CONFIRMED');
    const refunds = await models.Refund.findAll({ where: { orderId: order.id } });
    assert.equal(refunds.length, 1);
    assert.equal(refunds[0].amountMinor, 25000 + 9900);
    assert.equal(gw.refunds.size, 1);
    assert.equal([...gw.refunds.values()][0].payment_id, two.id);
  });

  it('lets the customer cancel unshipped items with partial, then full, refunds through the gateway', async () => {
    const { variants: [a] } = await makeProduct({ price: 60000, stock: 5 });
    const { variants: [b] } = await makeProduct({ price: 40000, stock: 5 });
    const s = await shopper();
    await s.add(a.id, 1).expect(200);
    await s.add(b.id, 2).expect(200);
    const { order, payment } = (await s.checkout()).body.data;
    await webhook(gw.webhook('payment.captured', { payment: gw.pay(payment.providerOrderId) })).expect(200);
    const total = order.totalMinor;
    assert.equal(total, 60000 + 80000 + 9900);

    let details = (await s.details(order.id).expect(200)).body.data;
    assert.equal(details.sellers.length, 2, 'one fulfilment group per seller');
    const itemA = details.sellers.flatMap((g) => g.items).find((i) => i.unitPriceMinor === 60000);
    const first = (await s.cancel(order.id, { reason: 'Changed my mind', itemIds: [itemA.id] }).expect(200)).body.data;
    assert.equal(first.refund.amountMinor, 60000);
    assert.equal((await stock(a.id)).onHand, 5, 'the unit is back on the shelf');
    let refund = await models.Refund.findByPk(first.refund.id);
    assert.equal(refund.status, 'PROCESSING');
    await webhook(gw.webhook('refund.processed', { refund: gw.processRefund(refund.providerRefundId) })).expect(200);
    assert.equal((await models.Order.findByPk(order.id)).paymentStatus, 'PARTIALLY_REFUNDED');

    // The other seller ships: those items can no longer be cancelled by the customer.
    const itemB = details.sellers.flatMap((g) => g.items).find((i) => i.unitPriceMinor === 40000);
    const soB = await models.OrderItem.findByPk(itemB.id);
    await models.SellerOrder.update({ status: 'SHIPPED' }, { where: { id: soB.sellerOrderId } });
    await s.cancel(order.id, { reason: 'Too slow', itemIds: [itemB.id] }).expect(409);
    await models.SellerOrder.update({ status: 'PENDING' }, { where: { id: soB.sellerOrderId } });

    const rest = (await s.cancel(order.id, { reason: 'Changed my mind' }).expect(200)).body.data;
    assert.equal(rest.refund.amountMinor, total - 60000, 'everything else, shipping included');
    refund = await models.Refund.findByPk(rest.refund.id);
    await webhook(gw.webhook('refund.processed', { refund: gw.processRefund(refund.providerRefundId) })).expect(200);
    details = (await s.details(order.id).expect(200)).body.data;
    assert.equal(details.status, 'CANCELLED');
    assert.equal(details.paymentStatus, 'REFUNDED');
    assert.equal(details.totals.refundedMinor, total);
    assert.ok(details.sellers.every((g) => g.status === 'CANCELLED'));
    await s.cancel(order.id, { reason: 'again' }).expect(409);
  });

  it('keeps refunds within the captured amount, retries refunds the gateway did not accept, and sends approved staff refunds', async () => {
    const { variants: [v] } = await makeProduct({ price: 50000, stock: 5 });
    const s = await shopper();
    await s.add(v.id, 1).expect(200);
    const { order, payment } = (await s.checkout()).body.data;
    await webhook(gw.webhook('payment.captured', { payment: gw.pay(payment.providerOrderId) })).expect(200);
    const pay = await models.Payment.findOne({ where: { orderId: order.id, status: 'CAPTURED' } });
    await assert.rejects(models.Refund.create({ paymentId: pay.id, orderId: order.id, amountMinor: order.totalMinor + 1, status: 'REQUESTED' }), /exceed the captured amount/);

    const finance = await signIn(app, 'admin', await makeAccount({ roles: ['SUPER_ADMIN'] }));
    const approver = await signIn(app, 'admin', await makeAccount({ roles: ['FINANCE_MANAGER'] }));
    const requested = (await request(app).post(`/api/v1/admin/orders/${order.id}/refunds`).set(bearer(finance.token)).send({ amountMinor: 10000, reason: 'Goodwill for a late delivery' }).expect(201)).body.data;
    await request(app).post(`/api/v1/admin/refunds/${requested.id}/approve`).set(bearer(finance.token)).send({}).expect(403);
    gw.failNext(/^GET \/payments\/[^/]+\/refunds$/, 'timeout');
    const approved = (await request(app).post(`/api/v1/admin/refunds/${requested.id}/approve`).set(bearer(approver.token)).send({}).expect(200)).body.data;
    assert.equal(approved.status, 'APPROVED', 'the gateway timed out; it will be sent again');
    await request(app).post(`/api/v1/admin/refunds/${requested.id}/complete`).set(bearer(approver.token)).send({ reference: 'manual' }).expect(409);
    await retryRefunds({ now: new Date(Date.now() + 3_600_000) }); // an hour later, past the back-off
    const sent = await models.Refund.findByPk(requested.id);
    assert.equal(sent.status, 'PROCESSING');
    assert.equal(gw.refunds.get(sent.providerRefundId).receipt, requested.id, 'our refund id is the receipt, so a retry is never a second refund');
    assert.equal(gw.refunds.size, 1);
  });

  it('asks for sign-in, an idempotency key and a configured gateway', async () => {
    await request(app).post('/api/v1/checkout/quote').send({}).expect(401);
    const { variants: [v] } = await makeProduct({ price: 10000, stock: 5 });
    const s = await shopper();
    await s.add(v.id, 1).expect(200);
    await request(app).post('/api/v1/checkout/orders').set({ ...bearer(s.token), Origin: ORIGIN }).send({ address: ADDRESS, expectedTotalMinor: 19900 }).expect(400);
    setPaymentProviderForTests(null);
    assert.equal((await s.checkout(key(), 503)).body.error.code, 'PAYMENTS_NOT_CONFIGURED');
    assert.equal(await models.Order.count(), 0);
    const reconciled = await reconcileOpenPayments();
    assert.deepEqual(reconciled, { checked: 0, errors: 0 });
  });
});
