import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { models } from '../../src/db/models/index.js';
import { clearTransactionalData, prepareDatabase, reseed, sequelize } from '../helpers/db.js';
import { bearer, makeAccount, resetRoleCache, signIn } from '../helpers/auth.js';
import { placedOrder } from '../helpers/commerce.js';

const app = createApp();
const as = async (role) => {
  const { token } = await signIn(app, 'admin', await makeAccount({ roles: [role] }));
  return (path) => request(app).get(`/api/v1${path}`).set(bearer(token));
};

describe('admin dashboard', () => {
  before(async () => { await prepareDatabase(); await reseed(); });
  beforeEach(async () => { await clearTransactionalData(); resetRoleCache(); });
  after(async () => { await clearTransactionalData(); await sequelize.close(); });

  it('computes sales, orders, cancellations, refunds and the daily trend from the database', async () => {
    const day = 86_400_000;
    const a = await placedOrder({ quantity: 2 }); // 2 x 500.00
    await placedOrder({ seller: a, placedAt: new Date(Date.now() - 2 * day) });
    await placedOrder({ seller: a, status: 'CANCELLED', paymentStatus: 'FAILED' });
    await placedOrder({ seller: a, placedAt: new Date(Date.now() - 60 * day) }); // outside a 30-day period
    await models.Refund.create({ paymentId: a.payment.id, orderId: a.order.id, amountMinor: 20000, status: 'COMPLETED', completedAt: new Date() });

    const get = await as('SUPER_ADMIN');
    const res = await get('/admin/dashboard?days=30').expect(200);
    const s = res.body.data.sales;
    assert.equal(s.salesMinor, 150000);
    assert.equal(s.orders, 3);
    assert.equal(s.cancelledOrders, 1);
    assert.equal(s.refundedMinor, 20000);
    assert.equal(s.netSalesMinor, 130000);
    assert.equal(s.lifetimeOrders, 4);
    assert.equal(s.trend.length, 30);
    assert.equal(s.trend.at(-1).salesMinor, 100000);
    assert.equal(s.trend.reduce((n, t) => n + t.orders, 0), 3);

    assert.ok(res.body.data.customers.totalCustomers >= 4);
    assert.equal(res.body.data.sellers.activeSellers, 1);
    assert.equal(res.body.data.products.activeProducts, 1);
    assert.ok(Array.isArray(res.body.data.recentActivity));
    await get('/admin/dashboard?days=12').expect(400);
  });

  it('returns only the sections the user may see', async () => {
    const support = await as('SUPPORT_AGENT');
    const data = (await support('/admin/dashboard').expect(200)).body.data;
    assert.equal(data.sales, null);
    assert.equal(data.sellers, null);
    assert.equal(data.recentActivity, null);
    assert.ok(data.customers && data.service);
    const content = await as('CONTENT_MANAGER');
    const c = (await content('/admin/dashboard').expect(200)).body.data;
    assert.deepEqual([c.sales, c.customers, c.products, c.service], [null, null, null, null]);
    await request(app).get('/api/v1/admin/dashboard').expect(401);
  });
});
