import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { models } from '../../src/db/models/index.js';
import { clearTransactionalData, prepareDatabase, reseed, sequelize } from '../helpers/db.js';
import { bearer, makeAccount, resetRoleCache, signIn } from '../helpers/auth.js';

const app = createApp();
async function staff(role) {
  const user = await makeAccount({ roles: [role] });
  const { token } = await signIn(app, 'admin', user);
  const call = (m) => (p, b) => request(app)[m](`/api/v1${p}`).set(bearer(token)).send(b);
  return { user, token, get: (p) => request(app).get(`/api/v1${p}`).set(bearer(token)), patch: call('patch'), put: call('put') };
}

describe('admin: settings, roles and audit', () => {
  before(async () => { await prepareDatabase(); await reseed(); });
  beforeEach(async () => { await clearTransactionalData(); resetRoleCache(); });
  after(async () => { await reseed(); await clearTransactionalData(); await sequelize.close(); });

  it('changes only known settings, with type checks, and exposes public ones', async () => {
    const admin = await staff('SUPER_ADMIN');
    const list = (await admin.get('/admin/settings').expect(200)).body.data;
    assert.ok(list.find((s) => s.key === 'finance.settlement_hold_days'));
    await admin.patch('/admin/settings/finance.settlement_hold_days', { value: 'seven' }).expect(400);
    await admin.patch('/admin/settings/finance.settlement_hold_days', { value: 90 }).expect(400);
    await admin.patch('/admin/settings/finance.settlement_hold_days', { value: 10 }).expect(200);
    await admin.patch('/admin/settings/made.up.key', { value: 1 }).expect(404);
    await admin.patch('/admin/settings/platform.currency', { value: 'USD' }).expect(409);
    await admin.patch('/admin/settings/marketplace.support_phone', { value: '9876543210' }).expect(400);
    await admin.patch('/admin/settings/marketplace.support_phone', { value: '+919876543210' }).expect(200);
    const pub = (await request(app).get('/api/v1/settings/public').expect(200)).body.data;
    assert.equal(pub['marketplace.support_phone'], '+919876543210');
    assert.ok(!('finance.settlement_hold_days' in pub), 'private settings stay private');
    assert.ok(await models.AuditLog.findOne({ where: { action: 'setting.update' } }));
    const support = await staff('SUPPORT_AGENT');
    await support.patch('/admin/settings/marketplace.support_hours', { value: '9 to 5' }).expect(403);
    await models.SystemSetting.update({ value: 7 }, { where: { key: 'finance.settlement_hold_days' } });
  });

  it('lets only a super admin change what a platform role allows, immediately', async () => {
    const admin = await staff('SUPER_ADMIN');
    const content = await staff('CONTENT_MANAGER');
    await content.get('/admin/customers').expect(403);
    await admin.put('/admin/roles/CONTENT_MANAGER/permissions', { permissions: ['cms.manage', 'customers.view'] }).expect(200);
    await content.get('/admin/customers').expect(200);
    await admin.put('/admin/roles/CONTENT_MANAGER/permissions', { permissions: ['cms.manage', 'seller_products.manage'] }).expect(400);
    await admin.put('/admin/roles/SUPER_ADMIN/permissions', { permissions: ['cms.manage'] }).expect(409);
    await admin.put('/admin/roles/SELLER_OWNER/permissions', { permissions: ['cms.manage'] }).expect(409);
    await admin.put('/admin/roles/CONTENT_MANAGER/permissions', { permissions: ['nope.nope'] }).expect(400);
    assert.ok(await models.AuditLog.findOne({ where: { action: 'role.permissions_set' } }));
    await admin.put('/admin/roles/CONTENT_MANAGER/permissions', { permissions: ['cms.manage'] }).expect(200);
  });

  it('lists staff only, and shows who did what in the audit log', async () => {
    const admin = await staff('SUPER_ADMIN');
    await makeAccount({ fullName: 'Just A Customer' });
    const people = (await admin.get('/admin/users?staff=true').expect(200)).body.data;
    assert.ok(people.every((u) => u.roles.some((r) => !['CUSTOMER', 'SELLER_OWNER', 'SELLER_STAFF'].includes(r))));
    assert.ok(!people.some((u) => u.fullName === 'Just A Customer'));
    await admin.patch('/admin/settings/marketplace.support_hours', { value: 'Mon to Sat, 10 to 6' }).expect(200);
    const log = (await admin.get('/admin/audit-logs?action=setting.update').expect(200)).body.data;
    assert.equal(log[0].actorName, admin.user.fullName);
  });
});
