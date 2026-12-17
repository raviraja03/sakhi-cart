import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { models } from '../../src/db/models/index.js';
import { setPaymentProviderForTests } from '../../src/integrations/payments/index.js';
import { clearSettingsCache } from '../../src/modules/backoffice/settings.service.js';
import { clearTransactionalData, prepareDatabase, reseed, sequelize } from '../helpers/db.js';
import { bearer, makeAccount, resetRoleCache, signIn } from '../helpers/auth.js';
import { makeCategory, makeProduct } from '../helpers/factories.js';
import { createFakeRazorpay } from '../helpers/fakeRazorpay.js';

const app = createApp();

describe('admin: coupons, GST rates and payment reconciliation', () => {
  before(async () => { await prepareDatabase(); await reseed(); });
  beforeEach(async () => { await clearTransactionalData(); resetRoleCache(); clearSettingsCache(); });
  afterEach(() => setPaymentProviderForTests(undefined));
  after(async () => { await clearTransactionalData(); await sequelize.close(); });

  it('creates and edits coupons, and locks the terms of a coupon that was used', async () => {
    const admin = (await signIn(app, 'admin', await makeAccount({ roles: ['SUPER_ADMIN'] }))).token;
    const api = (method, path, body) => request(app)[method](`/api/v1${path}`).set(bearer(admin)).send(body);
    const coupon = (await api('post', '/admin/coupons', { code: 'diwali15', discountType: 'PERCENT', discountValue: 1500, maxDiscountMinor: 100000, usageLimitPerUser: 1 }).expect(201)).body.data;
    assert.equal(coupon.code, 'DIWALI15');
    await api('post', '/admin/coupons', { code: 'DIWALI15', discountType: 'FIXED', discountValue: 100 }).expect(400);
    await api('post', '/admin/coupons', { code: 'BAD1', discountType: 'PERCENT', discountValue: 20000 }).expect(400);
    await api('post', '/admin/coupons', { code: 'SHIP', discountType: 'FREE_SHIPPING', discountValue: 500 }).expect(400);
    await api('post', '/admin/coupons', { code: 'WIN', discountType: 'FIXED', discountValue: 100, startsAt: '2027-01-10', endsAt: '2027-01-01' }).expect(400);

    await api('patch', `/admin/coupons/${coupon.id}`, { discountValue: 2000 }).expect(200);
    await models.Coupon.update({ usedCount: 3 }, { where: { id: coupon.id } });
    assert.equal((await api('patch', `/admin/coupons/${coupon.id}`, { discountValue: 2500 }).expect(409)).body.error.code, 'COUPON_IN_USE');
    await api('patch', `/admin/coupons/${coupon.id}`, { usageLimitTotal: 2 }).expect(400);
    const paused = (await api('patch', `/admin/coupons/${coupon.id}`, { isActive: false, endsAt: '2027-12-31' }).expect(200)).body.data;
    assert.equal(paused.isActive, false);
    assert.deepEqual([paused.discountValue, paused.minOrderMinor], [2000, 0], 'an edit never resets fields it does not name');
    const list = (await api('get', '/admin/coupons?q=diwa').expect(200)).body;
    assert.equal(list.meta.pagination.total, 1);
    assert.equal(await models.AuditLog.count({ where: { entityType: 'coupon' } }), 3);

    const content = (await signIn(app, 'admin', await makeAccount({ roles: ['CONTENT_MANAGER'] }))).token;
    await request(app).get('/api/v1/admin/coupons').set(bearer(content)).expect(403);
  });

  it('sets a GST rate on a category, which checkout uses for the GST included in prices', async () => {
    const catalogue = (await signIn(app, 'admin', await makeAccount({ roles: ['CATALOGUE_MANAGER'] }))).token;
    const parent = await makeCategory();
    const child = await makeCategory({ parentId: parent.id });
    await request(app).patch(`/api/v1/admin/categories/${parent.id}`).set(bearer(catalogue)).send({ gstRateBp: 500 }).expect(200);
    await request(app).patch(`/api/v1/admin/categories/${parent.id}`).set(bearer(catalogue)).send({ gstRateBp: 5000 }).expect(400);

    setPaymentProviderForTests(createFakeRazorpay().adapter);
    const { variants: [v] } = await makeProduct({ category: child, price: 105000 });
    const customer = await makeAccount();
    const token = (await signIn(app, 'customer', customer)).token;
    await request(app).post('/api/v1/cart/items').set({ ...bearer(token), Origin: 'http://localhost:5173' }).send({ variantId: v.id }).expect(200);
    const quote = (await request(app).post('/api/v1/checkout/quote').set(bearer(token)).send({}).expect(200)).body.data;
    assert.equal(quote.pricing.taxIncludedMinor, 5000, 'the subcategory uses its parent\'s 5%');
  });

  it('reconciles open payments on demand, for finance only', async () => {
    setPaymentProviderForTests(createFakeRazorpay().adapter);
    const finance = (await signIn(app, 'admin', await makeAccount({ roles: ['FINANCE_MANAGER'] }))).token;
    const result = (await request(app).post('/api/v1/admin/finance/payments/reconcile').set(bearer(finance)).send({}).expect(200)).body.data;
    assert.deepEqual(result.payments, { checked: 0, errors: 0 });
    const support = (await signIn(app, 'admin', await makeAccount({ roles: ['SUPPORT_AGENT'] }))).token;
    await request(app).post('/api/v1/admin/finance/payments/reconcile').set(bearer(support)).send({}).expect(403);
  });
});
