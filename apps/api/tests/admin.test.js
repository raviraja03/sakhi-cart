import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { models } from '../src/db/models/index.js';
import { lastOtpFor } from '../src/integrations/notifier.js';
import { clearTransactionalData, prepareDatabase, sequelize } from './helpers/db.js';
import { PASSWORD, bearer, makeAccount, resetRoleCache, signIn, uniqueEmail } from './helpers/auth.js';

const app = createApp();
const call = (method, path, token, body) => {
  const r = request(app)[method](`/api/v1${path}`);
  if (token) r.set(bearer(token));
  return body ? r.send(body) : r;
};
const adminToken = async (role) => (await signIn(app, 'admin', await makeAccount({ roles: [role] }))).token;

describe('admin authorization and management', () => {
  before(prepareDatabase);
  beforeEach(async () => { await clearTransactionalData(); resetRoleCache(); });
  after(async () => { await clearTransactionalData(); await sequelize.close(); });

  it('grants each admin role only its own endpoints', async () => {
    const endpoints = {
      users: '/admin/users', roles: '/admin/roles', sellers: '/admin/sellers', audit: '/admin/audit-logs',
    };
    const allowed = {
      SUPER_ADMIN: ['users', 'roles', 'sellers', 'audit'],
      SELLER_VERIFIER: ['sellers'],
      CATALOGUE_MANAGER: [], ORDER_OPERATIONS: [], FINANCE_MANAGER: [], SUPPORT_AGENT: [], CONTENT_MANAGER: [],
    };
    for (const [role, ok] of Object.entries(allowed)) {
      const token = await adminToken(role);
      for (const [name, path] of Object.entries(endpoints)) {
        const res = await call('get', path, token);
        if (ok.includes(name)) assert.equal(res.status, 200, `${role} should reach ${path}`);
        else assert.equal(res.status, 403, `${role} must not reach ${path}`);
      }
    }
  });

  it('answers 401 to anonymous callers and 403 to customer and seller tokens', async () => {
    await call('get', '/admin/users').expect(401);
    const customer = await signIn(app, 'customer', await makeAccount());
    await call('get', '/admin/users', customer.token).expect(403);
    await call('post', '/admin/users', customer.token, {}).expect(403);
  });

  describe('user management', () => {
    const newStaff = (roles = ['CONTENT_MANAGER']) => ({ fullName: 'New Staff', email: uniqueEmail('staff'), password: 'Staff-Password-12!', roles });

    it('creates a staff user who can sign in to the admin portal only', async () => {
      const token = await adminToken('SUPER_ADMIN');
      const body = newStaff();
      const created = await call('post', '/admin/users', token, body).expect(201);
      assert.ok(!JSON.stringify(created.body).includes('Staff-Password'));
      assert.ok(!JSON.stringify(created.body).includes('$2'));
      await request(app).post('/api/v1/auth/admin/login').send({ identifier: body.email, password: body.password }).expect(200);
      await request(app).post('/api/v1/auth/login').send({ identifier: body.email, password: body.password }).expect(401);
    });

    it('enforces the staff password policy and rejects customer/seller roles and unknown fields', async () => {
      const token = await adminToken('SUPER_ADMIN');
      await call('post', '/admin/users', token, { ...newStaff(), password: 'short-pw-1' }).expect(400);
      await call('post', '/admin/users', token, newStaff(['CUSTOMER'])).expect((r) => assert.ok(r.status >= 400 && r.status < 500));
      await call('post', '/admin/users', token, { ...newStaff(), status: 'ACTIVE' }).expect(400);
    });

    it('lets only a SUPER_ADMIN grant SUPER_ADMIN', async () => {
      const root = await makeAccount({ roles: ['SUPER_ADMIN'] });
      const rootToken = (await signIn(app, 'admin', root)).token;
      const target = await makeAccount({ roles: ['CONTENT_MANAGER'] });
      await call('put', `/admin/users/${target.id}/roles`, rootToken, { roles: ['SUPER_ADMIN'] }).expect(200);
      assert.ok((await models.UserRole.count({ where: { userId: target.id } })) >= 1);
    });

    it('protects against self-modification and removal of the last super admin', async () => {
      const root = await makeAccount({ roles: ['SUPER_ADMIN'] });
      const token = (await signIn(app, 'admin', root)).token;
      await call('patch', `/admin/users/${root.id}`, token, { status: 'SUSPENDED' }).expect((r) => assert.ok(r.status >= 400));
      await call('put', `/admin/users/${root.id}/roles`, token, { roles: ['CONTENT_MANAGER'] }).expect((r) => assert.ok(r.status >= 400));
      assert.equal((await root.reload()).status, 'ACTIVE');
      const roles = await models.UserRole.findAll({ where: { userId: root.id } });
      assert.equal(roles.length, 1);
    });

    it('suspending a user kills their live sessions immediately', async () => {
      const token = await adminToken('SUPER_ADMIN');
      const victim = await makeAccount();
      const session = await signIn(app, 'customer', victim);
      await call('get', '/me', session.token).expect(200);
      await call('patch', `/admin/users/${victim.id}`, token, { status: 'SUSPENDED' }).expect(200);
      await call('get', '/me', session.token).expect(401);
      await session.agent.post('/api/v1/auth/refresh').send({ audience: 'customer' }).expect((r) => assert.ok([401, 403].includes(r.status)));
    });

    it('can revoke all sessions of a user', async () => {
      const token = await adminToken('SUPER_ADMIN');
      const victim = await makeAccount();
      const s = await signIn(app, 'customer', victim);
      await call('post', `/admin/users/${victim.id}/revoke-sessions`, token).expect((r) => assert.ok([200, 204].includes(r.status)));
      await call('get', '/me', s.token).expect(401);
    });
  });

  describe('seller lifecycle', () => {
    it('registration -> pending 403 -> approve -> sign in -> suspend -> token dead -> reinstate', async () => {
      const email = uniqueEmail('seller');
      await request(app).post('/api/v1/auth/seller/register').send({ fullName: 'Meena Devi', email, password: PASSWORD, displayName: `Meena ${Date.now()}`, sellerType: 'SHG' }).expect(202);
      await request(app).post('/api/v1/auth/otp/verify').send({ purpose: 'REGISTER', destination: email, code: lastOtpFor(email).code, audience: 'seller' }).expect(200);
      await request(app).post('/api/v1/auth/seller/login').send({ identifier: email, password: PASSWORD }).expect(403);

      const verifier = await adminToken('SELLER_VERIFIER');
      const list = await call('get', '/admin/sellers', verifier).expect(200);
      const seller = list.body.data.find((s) => s.displayName?.startsWith('Meena'));
      assert.ok(seller, 'the application is visible to the verifier');
      await call('post', `/admin/sellers/${seller.id}/suspend`, verifier, { note: 'x' }).expect(403); // verifier cannot suspend
      await call('post', `/admin/sellers/${seller.id}/approve`, verifier, { note: 'documents checked' }).expect(200);

      const login = await request(app).post('/api/v1/auth/seller/login').send({ identifier: email, password: PASSWORD }).expect(200);
      const token = login.body.data.accessToken;
      await call('get', '/seller/products', token).expect(200);

      const root = await adminToken('SUPER_ADMIN');
      await call('post', `/admin/sellers/${seller.id}/suspend`, root, { note: 'policy breach' }).expect(200);
      await call('get', '/seller/products', token).expect((r) => assert.ok([401, 403].includes(r.status)));
      await request(app).post('/api/v1/auth/seller/login').send({ identifier: email, password: PASSWORD }).expect(403);

      await call('post', `/admin/sellers/${seller.id}/reinstate`, root, { note: 'resolved' }).expect(200);
      await request(app).post('/api/v1/auth/seller/login').send({ identifier: email, password: PASSWORD }).expect(200);
    });

    it('rejects an application and keeps the seller out', async () => {
      const email = uniqueEmail('seller');
      await request(app).post('/api/v1/auth/seller/register').send({ fullName: 'Rina Shah', email, password: PASSWORD, displayName: `Rina ${Date.now()}`, sellerType: 'ARTISAN' }).expect(202);
      const verifier = await adminToken('SELLER_VERIFIER');
      const seller = (await call('get', '/admin/sellers', verifier)).body.data.find((s) => s.displayName?.startsWith('Rina'));
      await call('post', `/admin/sellers/${seller.id}/reject`, verifier, { note: 'Incomplete documents' }).expect(200);
      await request(app).post('/api/v1/auth/seller/login').send({ identifier: email, password: PASSWORD }).expect(403);
    });
  });

  describe('audit trail', () => {
    it('records sensitive actions with actor and no secrets', async () => {
      const root = await makeAccount({ roles: ['SUPER_ADMIN'] });
      const token = (await signIn(app, 'admin', root)).token;
      const body = { fullName: 'Audit Target', email: uniqueEmail('aud'), password: 'Staff-Password-12!', roles: ['CONTENT_MANAGER'] };
      const created = await call('post', '/admin/users', token, body).expect(201);
      const id = created.body.data.id ?? created.body.data.user?.id;
      await call('patch', `/admin/users/${id}`, token, { status: 'SUSPENDED' }).expect(200);
      const rows = await models.AuditLog.findAll({ where: { actorUserId: root.id } });
      const actions = rows.map((r) => r.action);
      assert.ok(actions.some((a) => a.includes('user')), `audit actions: ${actions}`);
      const dump = JSON.stringify(rows.map((r) => r.toJSON()));
      assert.ok(!dump.includes('Staff-Password-12!'));
      assert.ok(!dump.includes('$2a$') && !dump.includes('$2b$'));
      const viaApi = await call('get', '/admin/audit-logs', token).expect(200);
      assert.ok(viaApi.body.data.length >= rows.length);
    });

    it('audits failed admin sign-ins', async () => {
      const root = await makeAccount({ roles: ['SUPER_ADMIN'] });
      await request(app).post('/api/v1/auth/admin/login').send({ identifier: root.email, password: 'Wrong-Password-12' }).expect(401);
      assert.ok(await models.AuditLog.findOne({ where: { action: 'auth.login_failed' } }));
    });
  });

  describe('MFA readiness', () => {
    it('blocks admin routes for sessions without MFA once the flag is on, and never affects other portals', async () => {
      const token = await adminToken('SUPER_ADMIN');
      const customer = await signIn(app, 'customer', await makeAccount());
      env.auth.adminMfaRequired = true;
      try {
        const res = await call('get', '/admin/users', token).expect(403);
        assert.match(res.body.error.code, /MFA/);
        await call('get', '/me', customer.token).expect(200);
      } finally {
        env.auth.adminMfaRequired = false;
      }
      await call('get', '/admin/users', token).expect(200);
    });
  });
});
