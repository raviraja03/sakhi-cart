import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import sharp from 'sharp';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { models } from '../src/db/models/index.js';
import { clearTransactionalData, prepareDatabase, reseed, sequelize } from './helpers/db.js';
import { bearer, makeAccount, makeSellerWithOwner, makeStaffMember, resetRoleCache, signIn } from './helpers/auth.js';
import { PDF } from './helpers/onboarding.js';
import { commitReservation, expireReservations, releaseReservation, reserveStock } from '../src/modules/catalogue/inventory.service.js';

const app = createApp();
const v1 = (p) => `/api/v1${p}`;
const as = (token) => ({
  get: (p) => request(app).get(v1(p)).set(bearer(token)),
  post: (p, body) => request(app).post(v1(p)).set(bearer(token)).send(body),
  patch: (p, body) => request(app).patch(v1(p)).set(bearer(token)).send(body),
  put: (p, body) => request(app).put(v1(p)).set(bearer(token)).send(body),
  delete: (p) => request(app).delete(v1(p)).set(bearer(token)),
  image: (p, buffer, altText = 'Indigo cushion on a cane chair') =>
    request(app).post(v1(p)).set(bearer(token)).field('altText', altText).attach('file', buffer, { filename: 'photo.png', contentType: 'image/png' }),
  file: (p, buffer, filename = 'certificate.pdf', contentType = 'application/pdf') =>
    request(app).post(v1(p)).set(bearer(token)).attach('file', buffer, { filename, contentType }),
});
const sql = async (query, replacements) => (await sequelize.query(query, { replacements }))[0];
const photo = (width = 900, height = 700, colour = '#b5462f') => sharp({ create: { width, height, channels: 3, background: colour } }).png().toBuffer();

let refs;
async function reference() {
  const [category] = await sql("SELECT id FROM categories WHERE slug = 'home-decor-cushions-throws'");
  const [craft] = await sql("SELECT id FROM crafts WHERE slug = 'block-printing'");
  const [region] = await sql("SELECT id FROM regions WHERE slug = 'rajasthan'");
  return { categoryId: category.id, craftId: craft.id, regionId: region.id };
}

async function sellerSession() {
  const { seller, owner } = await makeSellerWithOwner();
  const { token } = await signIn(app, 'seller', owner);
  return { seller, owner, token, s: as(token) };
}
async function adminSession(role = 'CATALOGUE_MANAGER') {
  const user = await makeAccount({ roles: [role] });
  const { token } = await signIn(app, 'admin', user);
  return { user, token, a: as(token) };
}

const productInput = (overrides = {}) => ({
  title: 'Dabu block-print cushion cover',
  shortDescription: 'Hand-stamped mud-resist print',
  description: 'Printed by hand with carved wooden blocks and mud resist, then dyed in indigo and washed in the river.',
  ...refs,
  materials: ['Cotton'],
  priceMinor: 79900,
  compareAtPriceMinor: 99900,
  stock: 5,
  ...overrides,
});

/** A product taken through the real flow: draft, photo, submit, approve, publish. */
async function liveProduct(s, a, overrides = {}) {
  const created = await s.post('/seller/products', productInput(overrides)).expect(201);
  const id = created.body.data.id;
  await s.image(`/seller/products/${id}/media`, await photo()).expect(201);
  await s.post(`/seller/products/${id}/submit`).expect(200);
  await a.post(`/admin/products/${id}/approve`, {}).expect(200);
  const published = await s.post(`/seller/products/${id}/publish`).expect(200);
  return published.body.data;
}

describe('catalogue management', () => {
  before(async () => {
    await prepareDatabase();
    await reseed(); // picks up products.verify_claims on a database seeded before this phase
    refs = await reference();
  });
  beforeEach(async () => {
    await clearTransactionalData();
    resetRoleCache();
  });
  after(async () => {
    await clearTransactionalData();
    await fs.rm(env.media.dir, { recursive: true, force: true });
    await sequelize.close();
  });

  describe('seller product life cycle', () => {
    it('creates a draft, refuses an incomplete submission, then goes through review to the storefront', async () => {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const created = await s.post('/seller/products', productInput()).expect(201);
      const product = created.body.data;
      assert.equal(product.status, 'DRAFT');
      assert.equal(product.variants.length, 1);
      assert.equal(product.variants[0].stock.onHand, 5);
      assert.deepEqual(product.materials, ['cotton']);
      assert.ok(product.checklist.some((c) => c.key === 'images' && !c.done));

      const incomplete = await s.post(`/seller/products/${product.id}/submit`).expect(422);
      assert.equal(incomplete.body.error.code, 'INCOMPLETE_PRODUCT');
      assert.deepEqual(incomplete.body.error.details.missing.map((m) => m.key), ['images']);

      const upload = await s.image(`/seller/products/${product.id}/media`, await photo(2400, 1800)).expect(201);
      assert.equal(upload.body.data.media.width, 1600, 'resized to the 1600 px maximum');
      assert.match(upload.body.data.media.url, /\/media\/products\/.+\.webp$/);
      await s.post(`/seller/products/${product.id}/submit`).expect(200);

      // Not public while waiting for review, and not editable until withdrawn.
      await request(app).get(v1(`/products/${product.slug}`)).expect(404);
      assert.equal((await s.patch(`/seller/products/${product.id}`, { colour: 'Indigo' }).expect(409)).body.error.code, 'PRODUCT_IN_REVIEW');

      const queue = await a.get('/admin/products?status=PENDING_REVIEW').expect(200);
      assert.deepEqual(queue.body.data.map((p) => p.id), [product.id]);
      const approved = await a.post(`/admin/products/${product.id}/approve`, {}).expect(200);
      assert.equal(approved.body.data.status, 'APPROVED', 'first approval waits for the seller to publish');
      await request(app).get(v1(`/products/${product.slug}`)).expect(404);

      const live = await s.post(`/seller/products/${product.id}/publish`).expect(200);
      assert.equal(live.body.data.status, 'ACTIVE');
      const pub = await request(app).get(v1(`/products/${product.slug}`)).expect(200);
      assert.equal(pub.body.data.priceMinor, 79900);
      assert.equal(pub.body.data.discountPercent, 20);
      assert.equal(pub.body.data.media.length, 1);
      assert.equal(pub.body.data.stockStatus, 'in_stock');

      const history = (await s.get(`/seller/products/${product.id}`)).body.data.history.map((h) => h.toStatus);
      assert.deepEqual(history.slice(0, 4), ['ACTIVE', 'APPROVED', 'PENDING_REVIEW', 'DRAFT']);
    });

    it('sends a live product back to review on content edits but not on price or stock changes', async () => {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const product = await liveProduct(s, a);
      const variantId = product.variants[0].id;

      const priced = await s.patch(`/seller/products/${product.id}/variants/${variantId}`, { priceMinor: 69900, compareAtPriceMinor: null }).expect(200);
      assert.equal(priced.body.data.status, 'ACTIVE');
      assert.equal(priced.body.data.sentToReview, false);
      assert.equal(priced.body.data.priceMinor, 69900, 'product price follows the cheapest variant');

      const edited = await s.patch(`/seller/products/${product.id}`, { title: 'Dabu cushion cover, indigo' }).expect(200);
      assert.equal(edited.body.data.sentToReview, true);
      assert.equal(edited.body.data.status, 'PENDING_REVIEW');
      await request(app).get(v1(`/products/${product.slug}`)).expect(404);

      const detail = await a.get(`/admin/products/${product.id}`).expect(200);
      assert.equal(detail.body.data.resumeSaleOnApproval, true);
      const back = await a.post(`/admin/products/${product.id}/approve`, {}).expect(200);
      assert.equal(back.body.data.status, 'ACTIVE', 'a product that was on sale goes straight back on sale');
    });

    it('rejects with a reason the seller sees, lets the seller fix and resubmit, and supports take-downs', async () => {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const product = await liveProduct(s, a);
      await a.post(`/admin/products/${product.id}/reject`, { reason: 'no' }).expect(400);
      await a.post(`/admin/products/${product.id}/reject`, { reason: 'The photo shows a different product.' }).expect(200);
      const mine = (await s.get(`/seller/products/${product.id}`)).body.data;
      assert.equal(mine.status, 'REJECTED');
      assert.equal(mine.moderationNote, 'The photo shows a different product.');
      await request(app).get(v1(`/products/${product.slug}`)).expect(404);
      await s.patch(`/seller/products/${product.id}`, { colour: 'Indigo' }).expect(200);
      await s.post(`/seller/products/${product.id}/submit`).expect(200);
    });

    it('never lets a seller approve, publish an unreviewed product or set its own status', async () => {
      const { s, token } = await sellerSession();
      const created = (await s.post('/seller/products', productInput()).expect(201)).body.data;
      await s.post(`/seller/products/${created.id}/publish`).expect(409);
      await s.patch(`/seller/products/${created.id}`, { status: 'ACTIVE' }).expect(400);
      await s.post('/seller/products', { ...productInput(), status: 'ACTIVE' }).expect(400);
      await request(app).post(v1(`/admin/products/${created.id}/approve`)).set(bearer(token)).send({}).expect(403);
    });

    it('unpublishes and republishes, and deletes or archives according to history', async () => {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const product = await liveProduct(s, a);
      assert.equal((await s.post(`/seller/products/${product.id}/unpublish`).expect(200)).body.data.status, 'INACTIVE');
      await request(app).get(v1(`/products/${product.slug}`)).expect(404);
      assert.equal((await s.post(`/seller/products/${product.id}/publish`).expect(200)).body.data.status, 'ACTIVE');

      // Opening stock is in the ledger, so this product is archived, not deleted.
      const archived = await s.delete(`/seller/products/${product.id}`).expect(200);
      assert.deepEqual([archived.body.data.archived, archived.body.data.deleted], [true, false]);
      assert.equal((await models.Product.findByPk(product.id)).status, 'ARCHIVED');
      await s.patch(`/seller/products/${product.id}`, { colour: 'x' }).expect(409);

      const draft = (await s.post('/seller/products', productInput({ stock: 0 })).expect(201)).body.data;
      await s.image(`/seller/products/${draft.id}/media`, await photo()).expect(201);
      const removed = await s.delete(`/seller/products/${draft.id}`).expect(200);
      assert.equal(removed.body.data.deleted, true);
      assert.equal(await models.Product.findByPk(draft.id), null);
      const leftovers = await fs.readdir(path.join(env.media.dir, 'products', draft.id)).catch(() => []);
      assert.deepEqual(leftovers, [], 'photo files are removed with the product');
    });

    it('manages variants with option rules and unique SKUs', async () => {
      const { s } = await sellerSession();
      const created = (await s.post('/seller/products', productInput({
        variants: [
          { sku: 'cush-16', options: { Size: '16 in' }, priceMinor: 59900, stock: 3 },
          { sku: 'CUSH-18', options: { Size: '18 in' }, priceMinor: 69900, stock: 2 },
        ],
      })).expect(201)).body.data;
      assert.deepEqual(created.variants.map((v) => v.sku), ['CUSH-16', 'CUSH-18']);
      assert.equal(created.priceMinor, 59900);

      const dup = await s.post(`/seller/products/${created.id}/variants`, { sku: 'Cush-16', options: { Size: '20 in' }, priceMinor: 100 }).expect(400);
      assert.match(dup.body.error.fields.sku, /already used/);
      await s.post(`/seller/products/${created.id}/variants`, { options: { Colour: 'Red' }, priceMinor: 100 }).expect(400);
      await s.post(`/seller/products/${created.id}/variants`, { options: { Size: '16 in' }, priceMinor: 100 }).expect(400);
      await s.post(`/seller/products/${created.id}/variants`, { options: { Size: '20 in' }, priceMinor: 100, compareAtPriceMinor: 50 }).expect(400);
      const added = await s.post(`/seller/products/${created.id}/variants`, { options: { Size: '20 in' }, priceMinor: 79900 }).expect(201);
      assert.equal(added.body.data.variants.length, 3);

      // A variant with stock history is switched off, not deleted.
      const removed = await s.delete(`/seller/products/${created.id}/variants/${created.variants[0].id}`).expect(200);
      assert.equal(removed.body.data.variantResult, 'deactivated');
      assert.equal(removed.body.data.priceMinor, 69900, 'price rolls up from active variants only');
    });

    it('validates photographs by content and strips their metadata', async () => {
      const { s } = await sellerSession();
      const created = (await s.post('/seller/products', productInput()).expect(201)).body.data;
      const fake = Buffer.concat([Buffer.from('<?php echo 1; ?>'), Buffer.alloc(100)]);
      assert.equal((await s.image(`/seller/products/${created.id}/media`, fake).expect(415)).body.error.code, 'UNSUPPORTED_FILE_TYPE');
      assert.equal((await s.image(`/seller/products/${created.id}/media`, await photo(200, 200)).expect(422)).body.error.code, 'IMAGE_TOO_SMALL');
      await s.image(`/seller/products/${created.id}/media`, await photo(), 'x').expect(400);

      const withExif = await sharp({ create: { width: 800, height: 800, channels: 3, background: '#335' } })
        .withMetadata({ exif: { IFD0: { Copyright: 'secret-location' } } }).jpeg().toBuffer();
      const ok2 = await s.image(`/seller/products/${created.id}/media`, withExif).expect(201);
      const key = ok2.body.data.media.url.split('/media/')[1];
      const stored = await fs.readFile(path.join(env.media.dir, key));
      assert.equal((await sharp(stored).metadata()).exif, undefined, 'EXIF is not copied to the stored file');
      const served = await request(app).get(`/media/${key}`).expect(200);
      assert.equal(served.headers['content-type'], 'image/webp');
      assert.equal(served.headers['x-content-type-options'], 'nosniff');
      assert.match(served.headers['cache-control'], /immutable/);
      await request(app).get('/media/../package.json').expect(404);
    });
  });

  describe('tenant isolation', () => {
    it('keeps every product, variant, photo, claim and stock row to its own seller', async () => {
      const one = await sellerSession();
      const two = await sellerSession();
      const mine = (await one.s.post('/seller/products', productInput()).expect(201)).body.data;
      const variantId = mine.variants[0].id;
      const t = two.s;
      await t.get(`/seller/products/${mine.id}`).expect(404);
      await t.patch(`/seller/products/${mine.id}`, { colour: 'x' }).expect(404);
      await t.delete(`/seller/products/${mine.id}`).expect(404);
      await t.post(`/seller/products/${mine.id}/submit`).expect(404);
      await t.patch(`/seller/products/${mine.id}/variants/${variantId}`, { priceMinor: 1 }).expect(404);
      await t.image(`/seller/products/${mine.id}/media`, await photo()).expect(404);
      await t.put(`/seller/products/${mine.id}/claims/GI`, { referenceCode: 'X' }).expect(404);
      await t.post(`/seller/inventory/${variantId}/adjustments`, { type: 'RECEIPT', quantity: 5 }).expect(404);
      await t.get(`/seller/inventory/${variantId}/movements`).expect(404);
      assert.deepEqual((await t.get('/seller/inventory').expect(200)).body.data, []);
      assert.equal((await models.InventoryItem.findOne({ where: { variantId } })).onHand, 5);
    });

    it('lets staff manage products or stock only with the permission the owner granted', async () => {
      const { seller } = await sellerSession();
      const stockOnly = await makeStaffMember(seller, ['seller_inventory.manage']);
      const { token } = await signIn(app, 'seller', stockOnly);
      await as(token).get('/seller/products').expect(403);
      await as(token).get('/seller/inventory').expect(200);
    });
  });

  describe('provenance claims (GI, ODOP, SHG, Handmade)', () => {
    it('lets a seller claim and attach evidence, but only an independent reviewer can verify it', async () => {
      const { s, seller, token } = await sellerSession();
      const { a } = await adminSession();
      const product = await liveProduct(s, a);

      // The seller cannot send a status, and cannot reach the reviewer endpoints.
      await s.put(`/seller/products/${product.id}/claims/GI`, { referenceCode: 'GI-178', verificationStatus: 'VERIFIED' }).expect(400);
      const claim = (await s.put(`/seller/products/${product.id}/claims/GI`, { referenceCode: 'GI-178', claimText: 'Registered GI weaver', giName: 'Jaipur Blue Pottery', originPlace: 'Jaipur' }).expect(200)).body.data;
      assert.equal(claim.status, 'UNVERIFIED');
      await a.post(`/admin/products/${product.id}/claims/${claim.id}/verify`, {}).expect(409);

      // GI claims use the review flow (Phase 5): evidence alone keeps the claim a draft; the seller submits it.
      const withEvidence = await s.file(`/seller/products/${product.id}/claims/GI/evidence`, PDF()).expect(201);
      assert.equal(withEvidence.body.data.status, 'UNVERIFIED');
      await a.post(`/admin/products/${product.id}/claims/${claim.id}/verify`, {}).expect(409);
      assert.equal((await s.post(`/seller/products/${product.id}/claims/GI/submit`, {}).expect(200)).body.data.status, 'PENDING');
      await request(app).post(v1(`/admin/products/${product.id}/claims/${claim.id}/verify`)).set(bearer(token)).send({}).expect(403);

      // A platform reviewer who is also a member of this seller is refused, by the API and by the database.
      const insider = await makeAccount({ roles: ['CATALOGUE_MANAGER'] });
      await models.SellerUser.create({ sellerId: seller.id, userId: insider.id, role: 'STAFF', permissions: [] });
      const insiderToken = (await signIn(app, 'admin', insider)).token;
      const refused = await as(insiderToken).post(`/admin/products/${product.id}/claims/${claim.id}/verify`, {}).expect(403);
      assert.equal(refused.body.error.code, 'CONFLICT_OF_INTEREST');
      await assert.rejects(
        sql("UPDATE product_provenance SET verification_status = 'VERIFIED', verified_by = :u, verified_at = now() WHERE id = :id", { u: insider.id, id: claim.id }),
        /cannot verify its own claims/,
      );

      // Nothing is public until verified.
      assert.deepEqual((await request(app).get(v1(`/products/${product.slug}`))).body.data.verifiedProvenance, []);
      const gi = await request(app).get(v1('/products?identity=gi')).expect(200);
      assert.equal(gi.body.data.length, 0);

      const verified = await a.post(`/admin/products/${product.id}/claims/${claim.id}/verify`, { note: 'Certificate checked' }).expect(200);
      assert.equal(verified.body.data.status, 'VERIFIED');
      const pub = (await request(app).get(v1(`/products/${product.slug}`))).body.data;
      assert.deepEqual(pub.verifiedProvenance.map(({ gi: _gi, ...rest }) => rest), [{ type: 'GI', label: 'GI Tag', referenceCode: 'GI-178' }]);
      assert.equal(pub.verifiedProvenance[0].gi.name, 'Jaipur Blue Pottery');
      assert.equal((await request(app).get(v1('/products?identity=gi'))).body.data.length, 1);

      // Changing the substance of a verified claim (its reference) requires verification again: for GI it becomes a draft.
      const changed = await s.put(`/seller/products/${product.id}/claims/GI`, { referenceCode: 'GI-999' }).expect(200);
      assert.equal(changed.body.data.status, 'UNVERIFIED');
      assert.deepEqual((await request(app).get(v1(`/products/${product.slug}`))).body.data.verifiedProvenance, []);
    });

    it('refuses verification without evidence at the database level, and records rejections with a reason', async () => {
      const { s } = await sellerSession();
      const { a, user } = await adminSession();
      const product = await liveProduct(s, a);
      const claim = (await s.put(`/seller/products/${product.id}/claims/ODOP`, { referenceCode: 'Jaipur' }).expect(200)).body.data;
      await assert.rejects(
        sql("UPDATE product_provenance SET verification_status = 'VERIFIED', verified_by = :u, verified_at = now() WHERE id = :id", { u: user.id, id: claim.id }),
        /without evidence/,
      );
      await s.file(`/seller/products/${product.id}/claims/ODOP/evidence`, PDF()).expect(201);
      const rejected = await a.post(`/admin/products/${product.id}/claims/${claim.id}/reject`, { reason: 'The certificate is for another district.' }).expect(200);
      assert.equal(rejected.body.data.status, 'REJECTED');
      const seen = (await s.get(`/seller/products/${product.id}`)).body.data.claims[0];
      assert.equal(seen.reviewNote, 'The certificate is for another district.');
      assert.ok(!JSON.stringify((await request(app).get(v1(`/products/${product.slug}`))).body).includes('another district'));
    });

    it('accepts only real PDF/JPG/PNG evidence and serves it privately', async () => {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const product = await liveProduct(s, a);
      await s.put(`/seller/products/${product.id}/claims/HANDMADE`, {}).expect(200);
      await s.file(`/seller/products/${product.id}/claims/HANDMADE/evidence`, PDF('/JavaScript (app.alert(1))')).expect(422);
      await s.file(`/seller/products/${product.id}/claims/HANDMADE/evidence`, Buffer.from('MZ fake exe'), 'x.pdf').expect(415);
      const up = await s.file(`/seller/products/${product.id}/claims/HANDMADE/evidence`, PDF()).expect(201);
      const evidenceId = up.body.data.evidence[0].id;
      await request(app).get(v1(`/admin/products/${product.id}/evidence/${evidenceId}/file`)).expect(401);
      const file = await a.get(`/admin/products/${product.id}/evidence/${evidenceId}/file`).expect(200);
      assert.match(file.headers['content-disposition'], /^attachment/);
      assert.equal(file.headers['cache-control'], 'no-store');
      const audit = await models.AuditLog.findOne({ where: { action: 'product.claim_evidence_view', entityId: evidenceId } });
      assert.ok(audit, 'reviewer access to evidence is audited');
    });
  });

  describe('inventory', () => {
    it('adjusts stock with a ledger entry and flips the product between ACTIVE and OUT_OF_STOCK', async () => {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const product = await liveProduct(s, a, { stock: 3 });
      const variantId = product.variants[0].id;

      await s.post(`/seller/inventory/${variantId}/adjustments`, { type: 'DAMAGE', quantity: 3, note: 'Water damage' }).expect(201);
      assert.equal((await models.Product.findByPk(product.id)).status, 'OUT_OF_STOCK');
      const pub = await request(app).get(v1(`/products/${product.slug}`)).expect(200);
      assert.equal(pub.body.data.stockStatus, 'out_of_stock', 'sold-out products stay visible');
      assert.equal((await request(app).get(v1('/products?inStock=true'))).body.data.length, 0);

      await s.post(`/seller/inventory/${variantId}/adjustments`, { type: 'RECEIPT', quantity: 10 }).expect(201);
      assert.equal((await models.Product.findByPk(product.id)).status, 'ACTIVE');
      await s.post(`/seller/inventory/${variantId}/adjustments`, { type: 'ADJUSTMENT', setOnHand: 7 }).expect(400); // a count needs a reason
      const counted = await s.post(`/seller/inventory/${variantId}/adjustments`, { type: 'ADJUSTMENT', setOnHand: 7, note: 'Stock count' }).expect(201);
      assert.equal(counted.body.data.onHand, 7);

      const moves = (await s.get(`/seller/inventory/${variantId}/movements`).expect(200)).body.data;
      assert.deepEqual(moves.map((m) => [m.type, m.delta, m.onHandAfter]), [['ADJUSTMENT', -3, 7], ['RECEIPT', 10, 10], ['DAMAGE', -3, 0], ['RECEIPT', 3, 3]]);
    });

    it('never sells the last unit twice: concurrent holds, release, commit and expiry', async () => {
      const { s, owner } = await sellerSession();
      const { a } = await adminSession();
      const product = await liveProduct(s, a, { stock: 1 });
      const variantId = product.variants[0].id;
      const customer = await makeAccount();
      const carts = await Promise.all([1, 2, 3].map(() => models.Cart.create({ userId: null, anonymousTokenHash: `t-${Math.random()}` })));
      // Alert when stock runs out (threshold 0): the opening stock of 1 is above it, so selling the last unit crosses it.
      await s.patch(`/seller/inventory/${variantId}`, { lowStockThreshold: 0 }).expect(200);

      const results = await Promise.allSettled(carts.map((c) => reserveStock({ variantId, quantity: 1, cartId: c.id, userId: customer.id })));
      const won = results.filter((r) => r.status === 'fulfilled');
      assert.equal(won.length, 1, 'exactly one buyer gets the last unit');
      assert.ok(results.filter((r) => r.status === 'rejected').every((r) => r.reason.code === 'OUT_OF_STOCK'));
      assert.equal((await models.Product.findByPk(product.id)).status, 'OUT_OF_STOCK', 'a held last unit is not offered to others');

      // Held stock cannot be written off.
      const blocked = await s.post(`/seller/inventory/${variantId}/adjustments`, { type: 'DAMAGE', quantity: 1 }).expect(409);
      assert.equal(blocked.body.error.code, 'INSUFFICIENT_STOCK');

      await releaseReservation(won[0].value.id);
      assert.equal((await models.Product.findByPk(product.id)).status, 'ACTIVE');

      const hold = await reserveStock({ variantId, quantity: 1, cartId: carts[0].id });
      await commitReservation(hold.id);
      const item = await models.InventoryItem.findOne({ where: { variantId } });
      assert.deepEqual([item.onHand, item.reserved], [0, 0]);
      await assert.rejects(commitReservation(hold.id), /already committed/);

      await s.post(`/seller/inventory/${variantId}/adjustments`, { type: 'RECEIPT', quantity: 2 }).expect(201);
      const stale = await reserveStock({ variantId, quantity: 2, cartId: carts[1].id, ttlMinutes: 1 });
      assert.equal(await expireReservations({ now: new Date(Date.now() + 120_000) }), 1);
      assert.equal((await stale.reload()).status, 'EXPIRED');
      assert.equal((await models.InventoryItem.findOne({ where: { variantId } })).reserved, 0);

      // Low-stock and out-of-stock alerts reached the owner.
      const alerts = (await s.get('/seller/inventory/alerts').expect(200)).body.data;
      assert.ok(alerts.notifications.some((n) => n.type === 'OUT_OF_STOCK'));
      assert.ok(alerts.unread > 0);
      await s.post('/seller/inventory/alerts/read').expect(200);
      assert.equal((await s.get('/seller/inventory/alerts')).body.data.unread, 0);
      assert.ok(owner);
    });

    it('refuses to hold stock for products that are not on sale', async () => {
      const { s } = await sellerSession();
      const draft = (await s.post('/seller/products', productInput()).expect(201)).body.data;
      const cart = await models.Cart.create({ anonymousTokenHash: 'draft-cart' });
      await assert.rejects(reserveStock({ variantId: draft.variants[0].id, quantity: 1, cartId: cart.id }), (e) => e.code === 'OUT_OF_STOCK');
    });

    it('lists low-stock variants for the seller and the platform', async () => {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const product = await liveProduct(s, a, { stock: 2, lowStockThreshold: 3 });
      const low = (await s.get('/seller/inventory?lowStock=true').expect(200)).body.data;
      assert.deepEqual(low.map((r) => r.variantId), [product.variants[0].id]);
      assert.equal((await a.get('/admin/inventory?lowStock=true').expect(200)).body.data.length, 1);
    });
  });

  describe('public search and filtering (PostgreSQL)', () => {
    async function catalogue() {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const [madhubani] = await sql("SELECT id FROM crafts WHERE slug = 'madhubani-painting'");
      const [art] = await sql("SELECT id FROM categories WHERE slug = 'handicrafts-folk-art'");
      const [bihar] = await sql("SELECT id FROM regions WHERE slug = 'bihar'");
      const cushion = await liveProduct(s, a, { title: 'Indigo dabu cushion cover', materials: ['Cotton'], priceMinor: 59900, compareAtPriceMinor: null });
      const painting = await liveProduct(s, a, {
        title: 'Madhubani fish painting', categoryId: art.id, craftId: madhubani.id, regionId: bihar.id, materials: ['Handmade paper', 'Natural pigments'],
        priceMinor: 249900, compareAtPriceMinor: null,
      });
      return { s, a, cushion, painting };
    }
    const search = (qs) => request(app).get(v1(`/catalogue/search?${qs}`)).expect(200).then((r) => r.body.data);

    it('finds products by words in the title, craft, category and material, and ranks title matches first', async () => {
      const { cushion, painting } = await catalogue();
      assert.deepEqual((await search('q=madhubani')).items.map((p) => p.id), [painting.id]);
      assert.deepEqual((await search('q=pigments')).items.map((p) => p.id), [painting.id], 'material');
      assert.deepEqual((await search('q=cushions')).items.map((p) => p.id), [cushion.id], 'stemmed plural');
      assert.deepEqual((await search('q=cush')).items.map((p) => p.id), [cushion.id], 'prefix');
      assert.deepEqual((await search('q=folk')).items.map((p) => p.id), [painting.id], 'category name');
    });

    it('tolerates spelling mistakes and suggests the right word', async () => {
      const { painting } = await catalogue();
      const res = await search('q=madhubni');
      assert.equal(res.matchedBy, 'fuzzy');
      assert.deepEqual(res.items.map((p) => p.id), [painting.id]);
      assert.equal(res.didYouMean, 'madhubani');
      const none = await search('q=zzzzqqq');
      assert.equal(none.total, 0);
      const hostile = await search(`q=${encodeURIComponent("') | (painting:* & !x")}`);
      assert.ok(hostile.total >= 0, 'tsquery syntax in input is ignored, not executed');
    });

    it('filters, sorts and returns disjunctive facet counts', async () => {
      const { cushion, painting } = await catalogue();
      const all = await search('sort=price-desc');
      assert.deepEqual(all.items.map((p) => p.id), [painting.id, cushion.id]);
      const bihar = await search('region=bihar');
      assert.deepEqual(bihar.items.map((p) => p.id), [painting.id]);
      // Selecting a region keeps the other regions visible with their counts.
      assert.deepEqual(bihar.facets.regions.map((r) => [r.value, r.count]).sort(), [['bihar', 1], ['rajasthan', 1]]);
      assert.equal(bihar.facets.categories.find((c) => c.value === 'handicrafts').count, 1);
      assert.deepEqual((await search('material=cotton')).items.map((p) => p.id), [cushion.id]);
      assert.deepEqual((await search('category=home-decor&category=handicrafts')).items.length, 2);
      assert.deepEqual((await search('subcategory=home-decor-cushions-throws')).items.map((p) => p.id), [cushion.id]);
      assert.deepEqual((await search('minPrice=100000')).items.map((p) => p.id), [painting.id]);
      assert.deepEqual(all.facets.price, { min: 59900, max: 249900 });
      await request(app).get(v1('/catalogue/search?sort=random')).expect(400);
      await request(app).get(v1('/catalogue/search?identity=fake')).expect(400);
    });

    it('uses the search and filter indexes', async () => {
      await catalogue();
      const plan = async (where) => {
        const t = await sequelize.transaction();
        try {
          await sequelize.query('SET LOCAL enable_seqscan = off', { transaction: t });
          const [rowsOut] = await sequelize.query(`EXPLAIN SELECT id FROM products p WHERE ${where}`, { transaction: t });
          return rowsOut.map((r) => r['QUERY PLAN']).join('\n');
        } finally {
          await t.rollback();
        }
      };
      assert.match(await plan("p.search_vector @@ to_tsquery('english', 'madhubani:*')"), /products_search_idx/);
      assert.match(await plan("'madhubni' <% p.search_text"), /products_search_text_trgm_idx/);
      assert.match(await plan("p.materials && ARRAY['cotton']"), /products_materials_idx/);
      // The public price listing (Phase 7.2, D-09). Two partial indexes cover exactly the public rows (status ACTIVE or
      // OUT_OF_STOCK): products_public_price_idx, already in price order, and products_public_published_idx, which then
      // needs a sort. On the few rows of a test table their costs nearly tie and PostgreSQL may pick either; the full
      // suite has produced "Sort -> Bitmap Heap Scan -> Bitmap Index Scan on products_public_published_idx". Both are
      // correct, a table scan is not.
      const pricePlan = await plan("p.status IN ('ACTIVE','OUT_OF_STOCK') ORDER BY p.base_price_minor, p.id LIMIT 10");
      assert.doesNotMatch(pricePlan, /Seq Scan/, pricePlan);
      assert.match(pricePlan, /products_public_(price|published)_idx/, pricePlan);
      if (!/products_public_price_idx/.test(pricePlan)) assert.match(pricePlan, /Sort Key: (p\.)?base_price_minor, (p\.)?id/, pricePlan);
      // The index this listing is built for exists with the listing's order and the public-status predicate.
      const [[priceIndex]] = await sequelize.query("SELECT indexdef FROM pg_indexes WHERE tablename = 'products' AND indexname = 'products_public_price_idx'");
      assert.match(priceIndex.indexdef, /\(base_price_minor, id\) WHERE \(status = ANY \(ARRAY\['ACTIVE'::text, 'OUT_OF_STOCK'::text\]\)\)/);
    });

    it('serves suggestions, related products, products by id, categories, crafts, regions and seller profiles', async () => {
      const { cushion, painting } = await catalogue();
      const sugg = (await request(app).get(v1('/search/suggestions?q=madh')).expect(200)).body.data;
      assert.deepEqual(sugg.products.map((p) => p.id), [painting.id]);
      assert.ok(sugg.crafts.some((c) => c.slug === 'madhubani-painting'));
      const related = (await request(app).get(v1(`/products/${cushion.slug}/related`)).expect(200)).body.data;
      assert.deepEqual(related.map((p) => p.id), [painting.id], 'same seller');
      const byIds = (await request(app).get(v1(`/products/by-ids?ids=${painting.id},${cushion.id}`)).expect(200)).body.data;
      assert.deepEqual(byIds.map((p) => p.id), [painting.id, cushion.id]);
      const categories = (await request(app).get(v1('/categories')).expect(200)).body.data;
      assert.equal(categories.find((c) => c.slug === 'handicrafts').productCount, 1);
      assert.ok(categories.find((c) => c.slug === 'handicrafts').image.url);
      const regions = (await request(app).get(v1('/regions')).expect(200)).body.data;
      assert.deepEqual(regions.map((r) => r.slug).sort(), ['bihar', 'rajasthan']);
      const craft = (await request(app).get(v1('/crafts/madhubani-painting')).expect(200)).body.data;
      assert.equal(craft.productCount, 1);
      const sellers = (await request(app).get(v1('/sellers')).expect(200)).body.data;
      assert.equal(sellers.length, 1);
      assert.equal(sellers[0].productCount, 2);
      assert.ok(!('contactEmail' in sellers[0]) && !('contactPhone' in sellers[0]));
      await request(app).get(v1('/sellers/no-such-seller')).expect(404);
    });
  });

  describe('administration', () => {
    it('manages categories and subcategories, crafts and regions without breaking products', async () => {
      const { a } = await adminSession();
      // Taxonomy tables are reference data (not cleared between tests), so names are unique per run.
      const tag = Math.random().toString(36).slice(2, 7);
      const parent = (await a.post('/admin/categories', { name: `Festive Gifts ${tag}` }).expect(201)).body.data;
      assert.equal(parent.slug, `festive-gifts-${tag}`);
      const sub = (await a.post('/admin/categories', { name: 'Diwali', parentId: parent.id }).expect(201)).body.data;
      assert.equal(sub.slug, `festive-gifts-${tag}-diwali`);
      const deep = await a.post('/admin/categories', { name: 'Lamps', parentId: sub.id }).expect(400);
      assert.match(deep.body.error.fields.parentId, /two levels/);
      await a.post('/admin/categories', { name: 'Duplicate', slug: parent.slug }).expect(400);

      const { s } = await sellerSession();
      await s.post('/seller/products', productInput({ categoryId: sub.id })).expect(201);
      assert.equal((await a.delete(`/admin/categories/${sub.id}`).expect(409)).body.error.code, 'IN_USE');
      await a.patch(`/admin/categories/${sub.id}`, { isActive: false }).expect(200);
      await s.post('/seller/products', productInput({ categoryId: sub.id })).expect(400);

      const region = (await a.post('/admin/regions', { name: `Ladakh ${tag}`, regionType: 'UNION_TERRITORY' }).expect(201)).body.data;
      const craft = (await a.post('/admin/crafts', { name: `Pashmina weaving ${tag}`, primaryRegionId: region.id }).expect(201)).body.data;
      await a.patch(`/admin/crafts/${craft.id}`, { name: 'Pashmina handloom' }).expect(200);
      assert.equal((await a.delete(`/admin/regions/${region.id}`).expect(409)).body.error.code, 'IN_USE');
      await a.delete(`/admin/crafts/${craft.id}`).expect(200);
      await a.delete(`/admin/regions/${region.id}`).expect(200);
      assert.ok(await models.AuditLog.findOne({ where: { action: 'category.create', entityId: parent.id } }));
    });

    it('features products and builds manual and rule-based homepage collections', async () => {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const first = await liveProduct(s, a, { title: 'Kantha throw' });
      const second = await liveProduct(s, a, { title: 'Block print cushion' });
      const draft = (await s.post('/seller/products', productInput()).expect(201)).body.data;
      await a.put(`/admin/products/${draft.id}/featured`, { featured: true }).expect(409);
      await a.put(`/admin/products/${second.id}/featured`, { featured: true, rank: 1 }).expect(200);
      assert.deepEqual((await search('flags=bestSeller')).items.map((p) => p.id), [second.id]);

      const manual = (await a.post('/admin/collections', { title: 'Editor picks', showOnHomepage: true, homepageRank: 2 }).expect(201)).body.data;
      await a.put(`/admin/collections/${manual.id}/products`, { productIds: [second.id, first.id, draft.id] }).expect(200);
      const shown = await search(`collection=${manual.slug}`);
      assert.deepEqual(shown.items.map((p) => p.id), [second.id, first.id], 'manual order; unpublished products are not shown');

      const rule = await a.post('/admin/collections', { title: 'Home', collectionType: 'RULE', rule: { filters: { category: ['home-decor'] }, sort: 'newest' }, showOnHomepage: true, homepageRank: 1 }).expect(201);
      await a.post('/admin/collections', { title: 'Empty rule', collectionType: 'RULE', rule: {} }).expect(400);
      const home = (await request(app).get(v1('/collections?homepage=true')).expect(200)).body.data;
      assert.deepEqual(home.map((c) => c.slug), [rule.body.data.slug, manual.slug]);
      assert.equal(home[0].productCount, 2);
      await request(app).get(v1('/catalogue/search?collection=nope')).expect(404);
    });

    it('requires the right permission for each admin area', async () => {
      const { a: content } = await adminSession('CONTENT_MANAGER');
      await content.get('/admin/products').expect(403);
      await content.post('/admin/categories', { name: 'Nope' }).expect(403);
      const { a: verifier } = await adminSession('SELLER_VERIFIER');
      await verifier.get('/admin/products').expect(403);
      const { a: catalogue } = await adminSession('CATALOGUE_MANAGER');
      await catalogue.get('/admin/products').expect(200);
      await catalogue.get('/admin/collections').expect(200);
    });
  });
});

const search = (qs) => request(app).get(v1(`/catalogue/search?${qs}`)).expect(200).then((r) => r.body.data);
