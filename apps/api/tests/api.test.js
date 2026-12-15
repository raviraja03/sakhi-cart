import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { state } from '../src/modules/health/health.service.js';
import { clearTransactionalData, prepareDatabase, sequelize } from './helpers/db.js';
import { makeCategory, makeProduct, makeSeller, makeUser } from './helpers/factories.js';

const app = createApp();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('API foundation', () => {
  before(prepareDatabase);
  beforeEach(clearTransactionalData);
  after(async () => {
    await clearTransactionalData();
    await sequelize.close();
  });

  describe('health checks', () => {
    it('GET /health is a dependency-free liveness probe, also available under /api/v1', async () => {
      for (const path of ['/health', '/api/v1/health']) {
        const res = await request(app).get(path).expect(200);
        assert.equal(res.body.data.status, 'ok');
        assert.equal(res.headers['cache-control'], 'no-store');
      }
    });

    it('GET /health/ready checks PostgreSQL and migrations', async () => {
      const res = await request(app).get('/health/ready').expect(200);
      assert.deepEqual(res.body.data.checks, { database: 'ok', schema: 'ok' });
    });

    it('reports not ready while shutting down', async () => {
      state.shuttingDown = true;
      try {
        const res = await request(app).get('/health/ready').expect(503);
        assert.equal(res.body.data.status, 'not_ready');
      } finally {
        state.shuttingDown = false;
      }
    });
  });

  describe('request ids, envelope and errors', () => {
    it('generates a request id, returns it in the header and body, and honours a safe inbound id', async () => {
      const res = await request(app).get('/api/v1/categories').expect(200);
      assert.match(res.headers['x-request-id'], UUID);
      assert.equal(res.body.meta.requestId, res.headers['x-request-id']);

      const echoed = await request(app).get('/api/v1/categories').set('X-Request-Id', 'trace-abc12345').expect(200);
      assert.equal(echoed.headers['x-request-id'], 'trace-abc12345');

      const unsafe = await request(app).get('/api/v1/categories').set('X-Request-Id', 'bad id<script>');
      assert.match(unsafe.headers['x-request-id'], UUID, 'a malformed inbound id is replaced');
    });

    it('returns the standard 404 envelope for unknown routes', async () => {
      const res = await request(app).get('/api/v1/nope').expect(404);
      assert.equal(res.body.success, false);
      assert.equal(res.body.error.code, 'NOT_FOUND');
      assert.ok(res.body.meta.requestId);
    });

    it('rejects invalid JSON, wrong content types and unknown routes with stable codes', async () => {
      const bad = await request(app).post('/api/v1/products').set('Content-Type', 'application/json').send('{oops').expect(400);
      assert.equal(bad.body.error.code, 'INVALID_JSON');
      const wrongType = await request(app).post('/api/v1/products').set('Content-Type', 'text/plain').send('hello').expect(415);
      assert.equal(wrongType.body.error.code, 'UNSUPPORTED_MEDIA_TYPE');
      await request(app).post('/api/v1/products').send({}).expect(404); // no such POST route
    });

    it('rejects oversized bodies', async () => {
      const res = await request(app).post('/api/v1/products').send({ x: 'a'.repeat(200_000) }).expect(413);
      assert.equal(res.body.error.code, 'PAYLOAD_TOO_LARGE');
    });

    it('validates query parameters with field-level messages and never leaks internals', async () => {
      const res = await request(app).get('/api/v1/products?pageSize=500&minPrice=abc&surprise=1&sort=random').expect(400);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      assert.ok(res.body.error.fields['query.pageSize']);
      assert.ok(res.body.error.fields['query.minPrice']);
      assert.ok(res.body.error.fields['query.sort']);
      assert.match(res.body.error.fields.query, /Unknown field/);
      assert.ok(!JSON.stringify(res.body).includes('node_modules'));
      const range = await request(app).get('/api/v1/products?minPrice=500&maxPrice=100').expect(400);
      assert.ok(range.body.error.fields['query.minPrice']);
    });
  });

  describe('security middleware', () => {
    it('sets security headers and hides the framework', async () => {
      const res = await request(app).get('/api/v1/categories');
      assert.equal(res.headers['x-powered-by'], undefined);
      assert.equal(res.headers['x-content-type-options'], 'nosniff');
      assert.match(res.headers['content-security-policy'], /default-src 'none'/);
      assert.equal(res.headers['referrer-policy'], 'no-referrer');
    });

    it('allows only configured CORS origins', async () => {
      const allowed = await request(app).get('/api/v1/categories').set('Origin', 'http://localhost:5173').expect(200);
      assert.equal(allowed.headers['access-control-allow-origin'], 'http://localhost:5173');
      assert.equal(allowed.headers['access-control-allow-credentials'], 'true');
      const denied = await request(app).get('/api/v1/categories').set('Origin', 'https://evil.example').expect(403);
      assert.equal(denied.body.error.code, 'CORS_ORIGIN_DENIED');
      assert.equal(denied.headers['access-control-allow-origin'], undefined);
      const preflight = await request(app)
        .options('/api/v1/products')
        .set('Origin', 'http://localhost:5173')
        .set('Access-Control-Request-Method', 'GET');
      assert.equal(preflight.status, 204);
    });
  });

  describe('public catalogue', () => {
    it('returns the category tree', async () => {
      const res = await request(app).get('/api/v1/categories').expect(200);
      const home = res.body.data.find((c) => c.slug === 'home-decor');
      assert.ok(home, 'seeded reference categories are present');
      assert.ok(home.children.some((c) => c.slug === 'home-decor-cushions-throws'));
    });

    it('lists only ACTIVE products of ACTIVE sellers', async () => {
      const seller = await makeSeller();
      const category = await makeCategory();
      const live = await makeProduct({ seller, category });
      await makeProduct({ seller, category, status: 'DRAFT' });
      await makeProduct({ seller, category, status: 'PENDING_REVIEW' });
      const suspended = await makeSeller({ status: 'SUSPENDED' });
      await makeProduct({ seller: suspended, category });

      const res = await request(app).get(`/api/v1/products?category=${category.slug}`).expect(200);
      assert.deepEqual(res.body.data.map((p) => p.slug), [live.product.slug]);
      assert.equal(res.body.meta.pagination.total, 1);
      assert.equal(res.body.data[0].priceMinor, 50000);
      assert.equal(res.body.data[0].seller.slug, seller.slug);
      assert.ok(!('passwordHash' in res.body.data[0]));
    });

    it('paginates, sorts and filters by price', async () => {
      const category = await makeCategory();
      for (const price of [100, 300, 200, 400]) await makeProduct({ category, price });
      const page1 = await request(app).get(`/api/v1/products?category=${category.slug}&sort=price_asc&pageSize=2`).expect(200);
      assert.deepEqual(page1.body.data.map((p) => p.priceMinor), [100, 200]);
      assert.deepEqual(page1.body.meta.pagination, { page: 1, pageSize: 2, total: 4, totalPages: 2 });
      const page2 = await request(app).get(`/api/v1/products?category=${category.slug}&sort=price_asc&pageSize=2&page=2`).expect(200);
      assert.deepEqual(page2.body.data.map((p) => p.priceMinor), [300, 400]);
      const ranged = await request(app).get(`/api/v1/products?category=${category.slug}&minPrice=150&maxPrice=350&sort=price_desc`).expect(200);
      assert.deepEqual(ranged.body.data.map((p) => p.priceMinor), [300, 200]);
    });

    it('searches safely, including hostile input', async () => {
      await makeProduct({ title: 'Indigo Dabu Table Runner' });
      const hit = await request(app).get('/api/v1/products?q=indigo').expect(200);
      assert.equal(hit.body.data.length, 1);
      const injection = await request(app).get(`/api/v1/products?q=${encodeURIComponent("'; DROP TABLE products; --")}`).expect(200);
      assert.deepEqual(injection.body.data, []);
      assert.equal((await request(app).get('/api/v1/products').expect(200)).body.meta.pagination.total, 1, 'table still exists');
    });

    it('returns product detail with variants, availability and only VERIFIED provenance', async () => {
      const { product, variants } = await makeProduct({ variants: 2, stock: 3 });
      await sequelize.query('UPDATE inventory_items SET on_hand = 0 WHERE variant_id = :id', { replacements: { id: variants[1].id } });
      const { ProductProvenance, ProvenanceEvidence } = sequelize.models;
      await ProductProvenance.create({ productId: product.id, provenanceType: 'GI', verificationStatus: 'UNVERIFIED', claimText: 'seller says GI' });
      // A claim is only verified by an independent reviewer and only with evidence (database guard, migration 0011).
      const odop = await ProductProvenance.create({ productId: product.id, provenanceType: 'ODOP', verificationStatus: 'PENDING', referenceCode: 'ODOP-1' });
      await ProvenanceEvidence.create({ provenanceId: odop.id, sellerId: product.sellerId, objectKey: `sellers/${product.sellerId}/00000000-0000-4000-8000-000000000001.pdf`, originalFilename: 'odop.pdf', mimeType: 'application/pdf', detectedType: 'pdf', sizeBytes: 10 });
      const reviewer = await makeUser();
      await odop.update({ verificationStatus: 'VERIFIED', verifiedAt: new Date(), verifiedBy: reviewer.id });

      const res = await request(app).get(`/api/v1/products/${product.slug}`).expect(200);
      assert.deepEqual(res.body.data.verifiedProvenance, [{ type: 'ODOP', label: 'ODOP', referenceCode: 'ODOP-1' }]);
      assert.deepEqual(res.body.data.verifiedClaims, ['ODOP']);
      assert.equal(res.body.data.variants.length, 2);
      assert.deepEqual(res.body.data.variants.map((v) => v.inStock), [true, false]);
      assert.ok(!JSON.stringify(res.body).includes('claimText'));
    });

    it('hides unpublished products and rejects malformed slugs', async () => {
      const { product } = await makeProduct({ status: 'DRAFT' });
      const res = await request(app).get(`/api/v1/products/${product.slug}`).expect(404);
      assert.equal(res.body.error.code, 'NOT_FOUND');
      await request(app).get('/api/v1/products/Bad%20Slug!').expect(400);
    });
  });

  describe('API documentation', () => {
    it('serves the OpenAPI document, and every documented GET path responds', async () => {
      const res = await request(app).get('/api/v1/openapi.json').expect(200);
      assert.equal(res.body.openapi, '3.0.3');
      const { product } = await makeProduct();
      for (const [path, item] of Object.entries(res.body.paths)) {
        if (!item.get) continue;
        const url = `/api/v1${path.replace('{slug}', product.slug)}`;
        const r = await request(app).get(url);
        assert.ok(item.get.responses[String(r.status)], `${url} returned undocumented status ${r.status}`);
      }
      await request(app).get('/api/v1/docs/').expect(200).expect('Content-Type', /html/);
    });
  });
});
