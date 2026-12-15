import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { models } from '../../src/db/models/index.js';
import { clearTransactionalData, prepareDatabase, reseed, sequelize } from '../helpers/db.js';
import { bearer, makeAccount, resetRoleCache, signIn } from '../helpers/auth.js';
import { placedOrder } from '../helpers/commerce.js';

const app = createApp();

describe('admin: seller performance', () => {
  before(async () => { await prepareDatabase(); await reseed(); });
  beforeEach(async () => { await clearTransactionalData(); resetRoleCache(); });
  after(async () => { await clearTransactionalData(); await sequelize.close(); });

  it('reports orders, sales, cancellations, returns, dispatch time and stock for one seller only', async () => {
    const a = await placedOrder({ quantity: 2 });
    const hourAgo = new Date(Date.now() - 3 * 3_600_000);
    await a.order.update({ placedAt: hourAgo });
    await models.Shipment.create({ orderId: a.order.id, sellerOrderId: a.sellerOrders[0].id, sellerId: a.seller.id, status: 'IN_TRANSIT', shippedAt: new Date() });
    await models.ReturnRequest.create({ orderId: a.order.id, orderItemId: a.items[0].id, sellerId: a.seller.id, customerId: a.customer.id, quantity: 1, reasonCode: 'DAMAGED' });
    const cancelled = await placedOrder({ seller: a, status: 'CANCELLED', paymentStatus: 'FAILED' });
    await cancelled.sellerOrders[0].update({ status: 'CANCELLED' });
    await placedOrder(); // another seller

    const { token } = await signIn(app, 'admin', await makeAccount({ roles: ['SELLER_VERIFIER'] }));
    const res = await request(app).get(`/api/v1/admin/sellers/${a.seller.id}/performance?days=30`).set(bearer(token)).expect(200);
    const d = res.body.data;
    assert.equal(d.orders, 2);
    assert.equal(d.cancelledOrders, 1);
    assert.equal(d.cancellationRate, 50);
    assert.equal(d.salesMinor, 100000);
    assert.equal(d.unitsSold, 2);
    assert.equal(d.returns, 1);
    assert.ok(d.averageDispatchHours >= 2.9 && d.averageDispatchHours <= 3.1);
    assert.equal(d.products.active, 1);
    assert.equal(d.topProducts[0].units, 2);
    await request(app).get(`/api/v1/admin/sellers/${a.seller.id}/performance?days=7`).set(bearer(token)).expect(400);
    const content = (await signIn(app, 'admin', await makeAccount({ roles: ['CONTENT_MANAGER'] }))).token;
    await request(app).get(`/api/v1/admin/sellers/${a.seller.id}/performance`).set(bearer(content)).expect(403);
  });
});
