// Production readiness (Milestone 2, phase 10): security checks that look at the whole API at once, so a route added later
// without a guard, or a query built from user input, fails here even if nobody wrote a test for that route.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { models } from '../src/db/models/index.js';
import { clearTransactionalData, prepareDatabase, sequelize } from './helpers/db.js';
import { bearer, makeAccount, resetRoleCache, sellerWithProduct, signIn } from './helpers/auth.js';

const app = createApp();
const PREFIX = '/api/v1';

/** Every route of the app, read from Express's own router tree: [{ method, path }] with paths relative to /api/v1. */
function allRoutes() {
  const found = [];
  const walk = (stack) => {
    for (const layer of stack) {
      if (layer.route) {
        for (const method of Object.keys(layer.route.methods)) found.push({ method, path: layer.route.path });
      } else if (layer.handle?.stack) {
        walk(layer.handle.stack);
      }
    }
  };
  walk(app.router.stack);
  // De-duplicate (the health router is mounted twice) and keep only string paths.
  const seen = new Set();
  return found.filter((r) => typeof r.path === 'string' && !seen.has(`${r.method} ${r.path}`) && seen.add(`${r.method} ${r.path}`));
}

/** Fills route parameters with a well-formed value that matches nothing. */
const concrete = (path) => path
  .replace(/:kind\b/g, 'logo')
  .replace(/:type\b/g, 'GI')
  .replace(/:code\b/g, 'ORDER_PLACED')
  .replace(/:channel\b/g, 'EMAIL')
  .replace(/:[A-Za-z]+/g, randomUUID());

const send = (route, token) => {
  const r = request(app)[route.method](`${PREFIX}${concrete(route.path)}`);
  if (token) r.set(bearer(token));
  return ['post', 'put', 'patch'].includes(route.method) ? r.send({}) : r;
};

describe('security: whole-API checks', () => {
  let routes;
  before(async () => {
    await prepareDatabase();
    await clearTransactionalData();
    routes = allRoutes();
  });
  after(async () => {
    await clearTransactionalData();
    await models.Role.destroy({ where: { code: 'TEST_NO_ACCESS' } });
    resetRoleCache();
    await sequelize.close();
  });

  it('finds the routes it is checking', () => {
    const admin = routes.filter((r) => r.path.startsWith('/admin'));
    const seller = routes.filter((r) => r.path.startsWith('/seller'));
    assert.ok(admin.length > 150, `expected the full admin surface, found ${admin.length}`);
    assert.ok(seller.length > 40, `expected the full seller surface, found ${seller.length}`);
  });

  it('refuses every admin, seller, account and checkout route to anonymous callers (401)', async () => {
    const privatePrefixes = ['/admin/', '/seller/', '/me/', '/me', '/checkout/'];
    const open = [];
    for (const route of routes.filter((r) => privatePrefixes.some((p) => (p === '/me' ? r.path === p : r.path.startsWith(p))))) {
      const res = await send(route);
      if (res.status !== 401) open.push(`${route.method.toUpperCase()} ${route.path} -> ${res.status}`);
    }
    assert.deepEqual(open, [], 'private routes that answered an anonymous caller');
  });

  it('refuses every admin route to a staff account that holds no permission (403): no admin route is guarded by sign-in alone', async () => {
    // A platform-scope role with no permissions can sign in to the admin portal, and should be able to do nothing there
    // except read and manage its own inbox (allowed below, by name).
    const [role] = await models.Role.findOrCreate({
      where: { code: 'TEST_NO_ACCESS' },
      defaults: { code: 'TEST_NO_ACCESS', name: 'Test: no access', scope: 'PLATFORM', description: 'security test', isSystem: false },
    });
    assert.ok(role);
    const user = await makeAccount({ roles: ['TEST_NO_ACCESS'] });
    const { token } = await signIn(app, 'admin', user);
    const ownInbox = /^\/admin\/me\//;
    // These four check permissions inside the handler, because what they return depends on the caller's permissions.
    // They are checked by behaviour below instead.
    const filtered = new Set(['GET /admin/dashboard', 'GET /admin/reports', 'GET /admin/reports/:key', 'GET /admin/assignees']);
    const unguarded = [];
    for (const route of routes.filter((r) => r.path.startsWith('/admin') && !ownInbox.test(r.path) && !filtered.has(`${r.method.toUpperCase()} ${r.path}`))) {
      const res = await send(route, token);
      if (res.status !== 403) unguarded.push(`${route.method.toUpperCase()} ${route.path} -> ${res.status}`);
    }
    assert.deepEqual(unguarded, [], 'admin routes that a permission-less admin could use');

    const get = (path) => request(app).get(`${PREFIX}${path}`).set(bearer(token));
    const dashboard = (await get('/admin/dashboard').expect(200)).body.data;
    for (const [key, value] of Object.entries(dashboard)) {
      if (['period', 'days', 'generatedAt', 'timezone'].includes(key)) continue;
      assert.ok(value === null || value === undefined || (Array.isArray(value) && !value.length), `dashboard section ${key} shown without permission`);
    }
    assert.deepEqual((await get('/admin/reports').expect(200)).body.data, []);
    for (const key of ['sales', 'ledger', 'payouts', 'reconciliation']) await get(`/admin/reports/${key}?from=2026-01-01&to=2026-01-31`).expect(403);
    await get('/admin/assignees?for=enquiries').expect(403);
    await get('/admin/assignees?for=support').expect(403);
  });

  it('refuses every seller and admin route to a customer token, and every admin route to a seller owner', async () => {
    const customer = await makeAccount();
    const { token: customerToken } = await signIn(app, 'customer', customer);
    const { owner } = await sellerWithProduct();
    const { token: sellerToken } = await signIn(app, 'seller', owner);
    const leaks = [];
    for (const route of routes.filter((r) => r.path.startsWith('/seller/') || r.path.startsWith('/admin/'))) {
      const res = await send(route, customerToken);
      if (res.status !== 403) leaks.push(`customer: ${route.method.toUpperCase()} ${route.path} -> ${res.status}`);
    }
    for (const route of routes.filter((r) => r.path.startsWith('/admin'))) {
      const res = await send(route, sellerToken);
      if (res.status !== 403) leaks.push(`seller: ${route.method.toUpperCase()} ${route.path} -> ${res.status}`);
    }
    assert.deepEqual(leaks, []);
  });

  it('treats SQL in search, filters and sorting as plain data (no error, no effect)', async () => {
    const { product } = await sellerWithProduct();
    const probes = [
      { q: "' OR 1=1 --" },
      { q: "x'); DROP TABLE products; --" },
      { q: '%' },
      { q: '_' },
      { q: '\\' },
      { sort: 'price; DROP TABLE users' },
      { sort: '(SELECT 1)' },
      { category: "x' OR '1'='1" },
      { minPrice: '1 OR 1=1' },
      { page: '1; SELECT pg_sleep(5)' },
      { pageSize: '100000' },
    ];
    for (const query of probes) {
      const res = await request(app).get(`${PREFIX}/catalogue/search`).query(query);
      assert.ok(res.status === 200 || res.status === 400, `${JSON.stringify(query)} answered ${res.status}`);
      if (res.status === 200 && query.q) {
        // Search is fuzzy, so words such as "or" and "1" may match something. The SQL punctuation must not change what is found.
        const words = query.q.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim();
        const plain = words ? (await request(app).get(`${PREFIX}/catalogue/search`).query({ q: words }).expect(200)).body.data.items : [];
        assert.deepEqual(res.body.data.items.map((p) => p.id).sort(), plain.map((p) => p.id).sort(), `${JSON.stringify(query)} found different products`);
      }
    }
    // The catalogue and the users table are intact.
    assert.ok(await models.Product.findByPk(product.id));
    assert.ok(await models.User.count() > 0);
    const suggestion = await request(app).get(`${PREFIX}/search/suggestions`).query({ q: "'; DELETE FROM products; --" });
    assert.ok([200, 400].includes(suggestion.status));
    assert.ok(await models.Product.findByPk(product.id));
  });

  it('ignores cookies as API credentials: a state change needs the bearer token (so a forged cross-site form cannot act)', async () => {
    const customer = await makeAccount();
    const { agent } = await signIn(app, 'customer', customer); // the agent holds the refresh cookie
    const res = await agent.patch(`${PREFIX}/me`).send({ fullName: 'Changed by a forged form' });
    assert.equal(res.status, 401);
    assert.notEqual((await models.User.findByPk(customer.id)).fullName, 'Changed by a forged form');
    // The only cookie-authenticated endpoints check Origin (tests/sessions.test.js covers refresh and logout).
    const forged = await agent.post(`${PREFIX}/auth/refresh`).set('Origin', 'https://evil.example').send({});
    assert.equal(forged.status, 403);
  });

  it('refuses form posts and other content types on JSON endpoints (415)', async () => {
    const customer = await makeAccount();
    const { token } = await signIn(app, 'customer', customer);
    const res = await request(app).patch(`${PREFIX}/me`).set(bearer(token)).type('form').send('fullName=Form+post');
    assert.equal(res.status, 415);
  });

  it('never echoes stack traces, SQL or internal paths in error responses', async () => {
    const res = await request(app).get(`${PREFIX}/catalogue/products/${'x'.repeat(300)}`);
    const text = JSON.stringify(res.body);
    assert.ok(!/at .+\.js:\d+/.test(text) && !/SequelizeDatabaseError|syntax error at/i.test(text) && !/[A-Z]:\\|\/src\//.test(text), text);
  });

  it('sends security headers and no framework banner on API responses', async () => {
    const res = await request(app).get(`${PREFIX}/categories`);
    assert.equal(res.headers['x-powered-by'], undefined);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.match(res.headers['content-security-policy'], /default-src 'none'/);
    assert.match(res.headers['content-security-policy'], /frame-ancestors 'none'/);
  });
});
