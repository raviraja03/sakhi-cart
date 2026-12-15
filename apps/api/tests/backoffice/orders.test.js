import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { models } from '../../src/db/models/index.js';
import { commitReservation, reserveStock } from '../../src/modules/catalogue/inventory.service.js';
import { clearTransactionalData, prepareDatabase, reseed, sequelize } from '../helpers/db.js';
import { bearer, makeAccount, resetRoleCache, signIn } from '../helpers/auth.js';
import { placedOrder } from '../helpers/commerce.js';

const app = createApp();
async function staff(role) {
  const { token } = await signIn(app, 'admin', await makeAccount({ roles: [role] }));
  const call = (m) => (p, b) => request(app)[m](`/api/v1${p}`).set(bearer(token)).send(b);
  return { get: (p) => request(app).get(`/api/v1${p}`).set(bearer(token)), post: call('post'), patch: call('patch') };
}
const stockOf = async (variantId) => (await models.InventoryItem.findOne({ where: { variantId } })).onHand;

describe('admin: orders, returns and refunds', () => {
  before(async () => { await prepareDatabase(); await reseed(); });
  beforeEach(async () => { await clearTransactionalData(); resetRoleCache(); });
  after(async () => { await clearTransactionalData(); await sequelize.close(); });

  it('lists and filters orders server-side and shows full detail', async () => {
    const customer = await makeAccount({ fullName: 'Kavya Rao' });
    const a = await placedOrder({ customer, quantity: 2 });
    await placedOrder({ seller: a, status: 'CANCELLED', paymentStatus: 'FAILED' });
    await placedOrder({ paymentStatus: 'COD_PENDING', method: 'COD' });
    const ops = await staff('ORDER_OPERATIONS');
    assert.equal((await ops.get('/admin/orders').expect(200)).body.meta.pagination.total, 3);
    assert.equal((await ops.get('/admin/orders?status=CANCELLED').expect(200)).body.data.length, 1);
    assert.equal((await ops.get('/admin/orders?paymentMethod=COD').expect(200)).body.data.length, 1);
    assert.equal((await ops.get(`/admin/orders?sellerId=${a.seller.id}`).expect(200)).body.data.length, 2);
    assert.deepEqual((await ops.get('/admin/orders?q=kavya').expect(200)).body.data.map((o) => o.orderNumber), [a.order.orderNumber]);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    assert.equal((await ops.get(`/admin/orders?from=${today}&to=${today}`).expect(200)).body.data.length, 3);
    const d = (await ops.get(`/admin/orders/${a.order.id}`).expect(200)).body.data;
    assert.equal(d.customer.name, 'Kavya Rao');
    assert.equal(d.sellerOrders[0].items[0].quantity, 2);
    assert.equal(d.shippingAddress.city, 'Jaipur');
    assert.equal(d.capturedMinor, 100000);
    assert.equal(d.refundableMinor, 100000);
    assert.equal(d.canCancel, true);
  });

  it('cancels an unshipped order: stock goes back, and a paid order gets a full refund request', async () => {
    const a = await placedOrder({ quantity: 1 });
    const hold = await reserveStock({ variantId: a.variant.id, quantity: 1, orderId: a.order.id });
    await commitReservation(hold.id);
    assert.equal(await stockOf(a.variant.id), 4);
    const ops = await staff('ORDER_OPERATIONS');
    await ops.post(`/admin/orders/${a.order.id}/cancel`, { reason: 'no' }).expect(400);
    const res = await ops.post(`/admin/orders/${a.order.id}/cancel`, { reason: 'Customer asked to cancel' }).expect(200);
    assert.equal(res.body.data.refundRequestedMinor, 50000);
    assert.equal(await stockOf(a.variant.id), 5);
    const d = (await ops.get(`/admin/orders/${a.order.id}`).expect(200)).body.data;
    assert.equal(d.status, 'CANCELLED');
    assert.equal(d.sellerOrders[0].items[0].status, 'CANCELLED');
    assert.equal(d.refunds[0].status, 'REQUESTED');
    assert.equal(d.history[0].to, 'CANCELLED');
    await ops.post(`/admin/orders/${a.order.id}/cancel`, { reason: 'Second time' }).expect(409);
    const support = await staff('SUPPORT_AGENT');
    await support.post(`/admin/orders/${(await placedOrder()).order.id}/cancel`, { reason: 'Not allowed' }).expect(403);
  });

  it('tracks shipments and rolls their status up to the order; shipped orders cannot be cancelled', async () => {
    const a = await placedOrder();
    const ops = await staff('ORDER_OPERATIONS');
    const ship = (await ops.post(`/admin/orders/${a.order.id}/seller-orders/${a.sellerOrders[0].id}/shipments`, { carrier: 'India Post', trackingNumber: 'EK123456789IN' }).expect(201)).body.data;
    assert.equal(ship.status, 'LABEL_CREATED');
    assert.equal((await ops.patch(`/admin/shipments/${ship.id}`, { status: 'IN_TRANSIT', location: 'Jaipur hub' }).expect(200)).body.data.orderStatus, 'SHIPPED');
    await ops.post(`/admin/orders/${a.order.id}/cancel`, { reason: 'Too late now' }).expect(409);
    await ops.patch(`/admin/shipments/${ship.id}`, { status: 'PICKED_UP' }).expect(409);
    assert.equal((await ops.patch(`/admin/shipments/${ship.id}`, { status: 'DELIVERED' }).expect(200)).body.data.orderStatus, 'DELIVERED');
    const d = (await ops.get(`/admin/orders/${a.order.id}`).expect(200)).body.data;
    assert.equal(d.sellerOrders[0].status, 'DELIVERED');
    assert.equal(d.sellerOrders[0].shipments[0].events.length, 3);
    assert.ok(d.sellerOrders[0].shipments[0].shippedAt && d.sellerOrders[0].shipments[0].deliveredAt);
  });

  it('runs a return through receipt, restock and refund, with refund controls', async () => {
    const a = await placedOrder({ quantity: 2, status: 'DELIVERED' });
    const ops = await staff('ORDER_OPERATIONS');
    const item = a.items[0];
    await ops.post(`/admin/orders/${a.order.id}/returns`, { orderItemId: item.id, quantity: 3, reasonCode: 'DAMAGED' }).expect(400);
    const ret = (await ops.post(`/admin/orders/${a.order.id}/returns`, { orderItemId: item.id, quantity: 1, reasonCode: 'DAMAGED', reasonText: 'Cracked' }).expect(201)).body.data;
    assert.match(ret.returnNumber, /^RT\d+/);
    await ops.post(`/admin/returns/${ret.id}/receive`, {}).expect(409);
    await ops.post(`/admin/returns/${ret.id}/approve`, {}).expect(200);
    const before = await stockOf(a.variant.id);
    await ops.post(`/admin/returns/${ret.id}/receive`, { restock: true }).expect(200);
    assert.equal(await stockOf(a.variant.id), before + 1);
    const { refund } = (await ops.post(`/admin/returns/${ret.id}/refund`).expect(201)).body.data;
    assert.equal(refund.amountMinor, 50000);
    await ops.post(`/admin/returns/${ret.id}/refund`).expect(409);
    await ops.post(`/admin/refunds/${refund.id}/approve`, {}).expect(403); // ORDER_OPERATIONS cannot approve refunds

    const finance = await staff('FINANCE_MANAGER');
    await finance.post(`/admin/refunds/${refund.id}/complete`, { reference: 'UTR123' }).expect(409); // not approved yet
    await finance.post(`/admin/refunds/${refund.id}/approve`, { note: 'Photo confirms damage' }).expect(200);
    await finance.post(`/admin/refunds/${refund.id}/complete`, { reference: 'UPI-REF-778899' }).expect(200);
    const d = (await ops.get(`/admin/orders/${a.order.id}`).expect(200)).body.data;
    assert.equal(d.paymentStatus, 'PARTIALLY_REFUNDED');
    assert.equal(d.returns[0].status, 'REFUNDED');
    assert.equal(d.refunds[0].reference, 'UPI-REF-778899');
    assert.equal(d.refundableMinor, 50000);
    assert.equal((await ops.get('/admin/returns?status=REFUNDED').expect(200)).body.data.length, 1);
  });

  it('caps refunds at what was captured and stops anyone approving their own refund', async () => {
    const a = await placedOrder();
    const admin = await staff('SUPER_ADMIN');
    await admin.post(`/admin/orders/${a.order.id}/refunds`, { amountMinor: 60000, reason: 'Goodwill refund' }).expect(400);
    const r = (await admin.post(`/admin/orders/${a.order.id}/refunds`, { amountMinor: 30000, reason: 'Goodwill refund' }).expect(201)).body.data;
    const self = await admin.post(`/admin/refunds/${r.id}/approve`, {}).expect(403);
    assert.equal(self.body.error.code, 'SEPARATION_OF_DUTIES');
    await admin.post(`/admin/orders/${a.order.id}/refunds`, { amountMinor: 30000, reason: 'Second goodwill' }).expect(400);
    const finance = await staff('FINANCE_MANAGER');
    await finance.post(`/admin/refunds/${r.id}/reject`, { note: 'Not eligible under policy' }).expect(200);
    await admin.post(`/admin/orders/${a.order.id}/refunds`, { amountMinor: 50000, reason: 'Full refund instead' }).expect(201);
    const cod = await placedOrder({ paymentStatus: 'COD_PENDING', method: 'COD' });
    assert.equal((await admin.post(`/admin/orders/${cod.order.id}/refunds`, { amountMinor: 100, reason: 'Nothing captured' }).expect(409)).body.error.code, 'NOTHING_TO_REFUND');
    assert.ok(await models.AuditLog.findOne({ where: { action: 'refund.reject', entityId: r.id } }));
  });
});
