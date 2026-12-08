import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { models } from '../src/db/models/index.js';
import { clearTransactionalData, prepareDatabase, sequelize } from './helpers/db.js';
import { bearer, makeAccount, makeOrder, makeStaffMember, resetRoleCache, sellerWithProduct, signIn } from './helpers/auth.js';

const app = createApp();
const api = (method, path, token, body, headers = {}) => {
  const r = request(app)[method](`/api/v1${path}`).set(headers);
  if (token) r.set(bearer(token));
  return body ? r.send(body) : r;
};

describe('tenant and customer isolation (enforced in the backend)', () => {
  before(prepareDatabase);
  beforeEach(async () => { await clearTransactionalData(); resetRoleCache(); });
  after(async () => { await clearTransactionalData(); await sequelize.close(); });

  describe('seller A can never reach seller B', () => {
    async function twoSellers() {
      const a = await sellerWithProduct();
      const b = await sellerWithProduct();
      a.token = (await signIn(app, 'seller', a.owner)).token;
      b.token = (await signIn(app, 'seller', b.owner)).token;
      return { a, b };
    }

    it('lists only own products and 404s on the other seller\'s product (read and write)', async () => {
      const { a, b } = await twoSellers();
      const list = await api('get', '/seller/products', a.token).expect(200);
      const ids = list.body.data.map((p) => p.id);
      assert.deepEqual(ids, [a.product.id]);
      await api('get', `/seller/products/${a.product.id}`, a.token).expect(200);
      await api('get', `/seller/products/${b.product.id}`, a.token).expect(404);
      await api('patch', `/seller/products/${b.product.id}`, a.token, { description: 'Hijacked' }).expect(404);
      assert.notEqual((await models.Product.findByPk(b.product.id)).description, 'Hijacked');
      await api('patch', `/seller/products/${a.product.id}`, a.token, { description: 'Mine' }).expect(200);
    });

    it('rejects mass assignment of owner, status and price fields', async () => {
      const { a, b } = await twoSellers();
      for (const body of [{ sellerId: b.seller.id }, { status: 'ACTIVE' }, { priceMinor: 1 }, { approvedAt: new Date().toISOString() }]) {
        await api('patch', `/seller/products/${a.product.id}`, a.token, body).expect(400);
      }
      assert.equal((await models.Product.findByPk(a.product.id)).sellerId, a.seller.id);
    });

    it('ignores a forged X-Seller-Id header: it can only select a seller you belong to', async () => {
      const { a, b } = await twoSellers();
      await api('get', '/seller/products', a.token, null, { 'X-Seller-Id': b.seller.id }).expect(403);
      const res = await api('get', '/seller/products', a.token, null, { 'X-Seller-Id': a.seller.id }).expect(200);
      assert.equal(res.body.data.length, 1);
      await api('get', '/seller/products', a.token, null, { 'X-Seller-Id': 'not-a-uuid' }).expect((r) => assert.ok([400, 403].includes(r.status)));
    });

    it('shows a seller only its own part of a multi-seller order, without payment or customer contact', async () => {
      const { a, b } = await twoSellers();
      const customer = await makeAccount();
      const { order } = await makeOrder(customer, [a, b]);
      const mine = await api('get', '/seller/orders', a.token).expect(200);
      assert.equal(mine.body.data.length, 1);
      const so = mine.body.data[0];
      const detail = await api('get', `/seller/orders/${so.id}`, a.token).expect(200);
      const text = JSON.stringify(detail.body);
      assert.ok(!text.includes(b.product.title) || b.product.title === a.product.title);
      assert.ok(!text.includes(customer.email), 'customer e-mail is not exposed to sellers');
      const bSo = await models.SellerOrder.findOne({ where: { orderId: order.id, sellerId: b.seller.id } });
      await api('get', `/seller/orders/${bSo.id}`, a.token).expect(404);
    });

    it('limits staff by their granted permissions and keeps staff management owner-only', async () => {
      const { a, b } = await twoSellers();
      const staff = await makeStaffMember(a.seller, ['seller_products.manage']);
      const { token } = await signIn(app, 'seller', staff);
      await api('get', '/seller/products', token).expect(200);
      await api('get', '/seller/orders', token).expect(403);
      await api('get', '/seller/staff', token).expect(403);
      await api('post', '/seller/staff', token, { fullName: 'X Y', email: 'x@example.test', permissions: ['seller_products.manage'] }).expect(403);
      await api('get', `/seller/products/${b.product.id}`, token).expect(404);
    });

    it('lets an owner manage only their own staff', async () => {
      const { a, b } = await twoSellers();
      const bStaff = await makeStaffMember(b.seller);
      await api('get', '/seller/staff', a.token).expect(200).expect((r) => assert.ok(!JSON.stringify(r.body).includes(bStaff.id)));
      await api('patch', `/seller/staff/${bStaff.id}`, a.token, { permissions: [] }).expect(404);
      await api('patch', `/seller/staff/${a.owner.id}`, a.token, { permissions: [] }).expect((r) => assert.ok(r.status >= 400));
    });

    it('cuts off a suspended seller immediately, with the token still unexpired', async () => {
      const { a } = await twoSellers();
      await api('get', '/seller/products', a.token).expect(200);
      await a.seller.update({ status: 'SUSPENDED' });
      await api('get', '/seller/products', a.token).expect(403);
    });

    it('blocks customer and admin-less tokens from seller routes', async () => {
      const customer = await makeAccount();
      const { token } = await signIn(app, 'customer', customer);
      await api('get', '/seller/products', token).expect(403);
      await api('get', '/seller/products').expect(401);
    });
  });

  describe('customer A can never reach customer B', () => {
    it('hides orders: own list only, 404 on another customer\'s order', async () => {
      const s = await sellerWithProduct();
      const [a, b] = [await makeAccount(), await makeAccount()];
      const orderA = await makeOrder(a, [s]);
      const orderB = await makeOrder(b, [s]);
      const { token } = await signIn(app, 'customer', a);
      const list = await api('get', '/me/orders', token).expect(200);
      assert.deepEqual(list.body.data.map((o) => o.id), [orderA.order.id]);
      await api('get', `/me/orders/${orderA.order.id}`, token).expect(200);
      await api('get', `/me/orders/${orderB.order.id}`, token).expect(404);
      await api('get', `/me/orders/${randomUUID()}`, token).expect(404);
    });

    it('scopes addresses: cannot read, edit or delete another customer\'s address', async () => {
      const [a, b] = [await makeAccount(), await makeAccount()];
      const ta = (await signIn(app, 'customer', a)).token;
      const tb = (await signIn(app, 'customer', b)).token;
      const addr = { fullName: 'Asha V', phone: '+919811111111', line1: '12 MG Road', city: 'Jaipur', state: 'Rajasthan', pincode: '302001' };
      const created = await api('post', '/me/addresses', tb, addr).expect(201);
      const id = created.body.data.id;
      assert.equal((await api('get', '/me/addresses', ta).expect(200)).body.data.length, 0);
      await api('patch', `/me/addresses/${id}`, ta, { city: 'Pune' }).expect(404);
      await api('delete', `/me/addresses/${id}`, ta).expect(404);
      await api('post', '/me/addresses', ta, { ...addr, userId: b.id }).expect(400);
      assert.equal((await models.Address.findByPk(id)).city, 'Jaipur');
    });

    it('scopes sessions: cannot list or revoke another user\'s sessions', async () => {
      const [a, b] = [await makeAccount(), await makeAccount()];
      const sa = await signIn(app, 'customer', a);
      const sb = await signIn(app, 'customer', b);
      const mine = await api('get', '/me/sessions', sa.token).expect(200);
      assert.ok(mine.body.data.every((s) => s.id !== sb.sessionId));
      await api('delete', `/me/sessions/${sb.sessionId}`, sa.token).expect(404);
      await api('get', '/me', sb.token).expect(200);
    });

    it('stops sellers and admins using customer-only routes', async () => {
      const s = await sellerWithProduct();
      const seller = await signIn(app, 'seller', s.owner);
      await api('get', '/me/orders', seller.token).expect(403);
      await api('get', '/me/addresses', seller.token).expect(403);
      const admin = await signIn(app, 'admin', await makeAccount({ roles: ['SUPER_ADMIN'] }));
      await api('get', '/me/orders', admin.token).expect(403);
    });
  });
});
