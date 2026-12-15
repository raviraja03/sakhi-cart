import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { models } from '../../src/db/models/index.js';
import { clearTransactionalData, prepareDatabase, reseed, sequelize } from '../helpers/db.js';
import { PASSWORD, bearer, makeAccount, resetRoleCache, signIn } from '../helpers/auth.js';
import { placedOrder } from '../helpers/commerce.js';

const app = createApp();
async function staff(role) {
  const { token } = await signIn(app, 'admin', await makeAccount({ roles: [role] }));
  return {
    get: (p) => request(app).get(`/api/v1${p}`).set(bearer(token)),
    post: (p, b) => request(app).post(`/api/v1${p}`).set(bearer(token)).send(b),
  };
}

describe('admin: customers', () => {
  before(async () => { await prepareDatabase(); await reseed(); });
  beforeEach(async () => { await clearTransactionalData(); resetRoleCache(); });
  after(async () => { await clearTransactionalData(); await sequelize.close(); });

  it('lists customers with order counts and spend, searches, filters and sorts server-side', async () => {
    const big = await makeAccount({ fullName: 'Asha Big Spender' });
    const first = await placedOrder({ customer: big, quantity: 3 });
    await placedOrder({ customer: big, seller: first });
    await makeAccount({ fullName: 'Nisha No Orders' });
    await makeAccount({ roles: ['CATALOGUE_MANAGER'], fullName: 'Staff Person' }); // not a customer
    const a = await staff('SUPPORT_AGENT');

    const all = await a.get('/admin/customers?sort=spend&pageSize=2').expect(200);
    assert.equal(all.body.meta.pagination.total, 2); // staff and seller accounts are not customers
    assert.equal(all.body.data[0].fullName, 'Asha Big Spender');
    assert.equal(all.body.data[0].orderCount, 2);
    assert.equal(all.body.data[0].totalSpentMinor, 200000);
    assert.ok(!all.body.data.some((c) => c.fullName === 'Staff Person'));
    assert.deepEqual((await a.get('/admin/customers?q=nisha').expect(200)).body.data.map((c) => c.fullName), ['Nisha No Orders']);
    assert.ok((await a.get('/admin/customers?hasOrders=false').expect(200)).body.data.every((c) => c.orderCount === 0));
    await a.get('/admin/customers?sort=bogus').expect(400);
  });

  it('shows a profile with addresses and paginated order history, and audits the view', async () => {
    const c = await makeAccount({ fullName: 'Meera' });
    await models.Address.create({ userId: c.id, fullName: 'Meera', phone: '+919811111111', line1: '4 Lake Road', city: 'Pune', state: 'Maharashtra', pincode: '411001', isDefault: true });
    const s = await placedOrder({ customer: c });
    await placedOrder({ customer: c, seller: s, status: 'CANCELLED', paymentStatus: 'FAILED' });
    const a = await staff('SUPPORT_AGENT');
    const profile = (await a.get(`/admin/customers/${c.id}`).expect(200)).body.data;
    assert.equal(profile.addresses[0].city, 'Pune');
    assert.deepEqual(profile.ordersByStatus, { CONFIRMED: 1, CANCELLED: 1 });
    assert.equal(profile.totalSpentMinor, 50000, 'cancelled orders do not count as spend');
    const orders = await a.get(`/admin/customers/${c.id}/orders?pageSize=1`).expect(200);
    assert.equal(orders.body.meta.pagination.total, 2);
    assert.equal(orders.body.data.length, 1);
    assert.ok(await models.AuditLog.findOne({ where: { action: 'customer.view', entityId: c.id } }));
    await a.get('/admin/customers/00000000-0000-4000-8000-000000000000').expect(404);
  });

  it('suspends and reactivates with a reason, signs the customer out, and needs customers.manage', async () => {
    const c = await makeAccount({ fullName: 'Rekha' });
    const session = await signIn(app, 'customer', c);
    const agent = await staff('SUPPORT_AGENT');
    await agent.post(`/admin/customers/${c.id}/status`, { status: 'SUSPENDED', reason: 'Fraud report' }).expect(403);
    const admin = await staff('SUPER_ADMIN');
    await admin.post(`/admin/customers/${c.id}/status`, { status: 'SUSPENDED' }).expect(400);
    await admin.post(`/admin/customers/${c.id}/status`, { status: 'SUSPENDED', reason: 'Chargeback fraud report' }).expect(200);
    await request(app).get('/api/v1/me').set(bearer(session.token)).expect(401);
    await session.agent.post('/api/v1/auth/login').send({ identifier: c.email, password: PASSWORD }).expect(403);
    await admin.post(`/admin/customers/${c.id}/status`, { status: 'SUSPENDED', reason: 'again please' }).expect(409);
    await admin.post(`/admin/customers/${c.id}/status`, { status: 'ACTIVE', reason: 'Resolved with bank' }).expect(200);
    const staffer = await makeAccount({ roles: ['CUSTOMER', 'SUPPORT_AGENT'] });
    await admin.post(`/admin/customers/${staffer.id}/status`, { status: 'SUSPENDED', reason: 'Not via this screen' }).expect(403);
    assert.ok(await models.AuditLog.findOne({ where: { action: 'customer.suspend', entityId: c.id } }));
  });
});
