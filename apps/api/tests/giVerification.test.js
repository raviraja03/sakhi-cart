import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import sharp from 'sharp';
import { createApp } from '../src/app.js';
import { models } from '../src/db/models/index.js';
import { clearTransactionalData, prepareDatabase, reseed, sequelize } from './helpers/db.js';
import { bearer, makeAccount, makeSellerWithOwner, resetRoleCache, signIn } from './helpers/auth.js';
import { PDF } from './helpers/onboarding.js';

// Client feedback, Phase 5: GI tag authenticity verification (migration 0023, claims.service.js, giVerification.service.js).

const app = createApp();
const v1 = (p) => `/api/v1${p}`;
const as = (token) => ({
  get: (p) => request(app).get(v1(p)).set(bearer(token)),
  post: (p, body) => request(app).post(v1(p)).set(bearer(token)).send(body),
  put: (p, body) => request(app).put(v1(p)).set(bearer(token)).send(body),
  delete: (p) => request(app).delete(v1(p)).set(bearer(token)),
  image: (p, buffer) => request(app).post(v1(p)).set(bearer(token)).field('altText', 'Blue pottery vase on a table').attach('file', buffer, { filename: 'photo.png', contentType: 'image/png' }),
  file: (p, buffer, filename = 'certificate.pdf', contentType = 'application/pdf') => request(app).post(v1(p)).set(bearer(token)).attach('file', buffer, { filename, contentType }),
});
const sql = async (query, replacements) => (await sequelize.query(query, { replacements }))[0];
const pub = async (slug) => (await request(app).get(v1(`/products/${slug}`)).expect(200)).body.data;
const giListing = async () => (await request(app).get(v1('/products?identity=gi')).expect(200)).body.data;

let refs;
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
async function liveProduct(s, a) {
  const created = await s.post('/seller/products', {
    title: 'Blue pottery surahi', shortDescription: 'Quartz-based pottery', description: 'Shaped from quartz paste, painted with cobalt and fired at a low temperature in Jaipur workshops.',
    ...refs, materials: ['Quartz'], priceMinor: 149900, stock: 4,
  }).expect(201);
  const id = created.body.data.id;
  const png = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#2b5aa0' } }).png().toBuffer();
  await s.image(`/seller/products/${id}/media`, png).expect(201);
  await s.post(`/seller/products/${id}/submit`).expect(200);
  await a.post(`/admin/products/${id}/approve`, {}).expect(200);
  return (await s.post(`/seller/products/${id}/publish`).expect(200)).body.data;
}
const GI = { giName: 'Jaipur Blue Pottery', referenceCode: 'GI-APP-0012', giProprietor: 'Jaipur Blue Pottery Artisans Association', giAuthorisedUser: 'Meena Kumari', giAuthorisedUserNumber: 'AU/2021/0456', originPlace: 'Jaipur' };

/** A submitted GI claim on a live product: details, one document, submitted. */
async function submitted(s, a, input = GI) {
  const product = await liveProduct(s, a);
  const claim = (await s.put(`/seller/products/${product.id}/claims/GI`, input).expect(200)).body.data;
  await s.file(`/seller/products/${product.id}/claims/GI/evidence`, PDF()).expect(201);
  const sent = (await s.post(`/seller/products/${product.id}/claims/GI/submit`, {}).expect(200)).body.data;
  assert.equal(sent.status, 'PENDING');
  return { product, claim: sent, claimId: claim.id };
}
const audits = async (entityId) => (await sql('SELECT action FROM audit_logs WHERE entity_id = :id ORDER BY created_at', { id: entityId })).map((r) => r.action);
const sentTo = async (code) => (await sql("SELECT channel, status, body FROM notifications WHERE event_code = :code ORDER BY created_at", { code }));

describe('GI tag verification (Phase 5)', () => {
  before(async () => {
    await prepareDatabase();
    await reseed();
    const [category] = await sql("SELECT id FROM categories WHERE slug = 'home-decor-cushions-throws'");
    const [region] = await sql("SELECT id FROM regions WHERE slug = 'rajasthan'");
    refs = { categoryId: category.id, regionId: region.id };
  });
  beforeEach(async () => {
    await clearTransactionalData();
    resetRoleCache();
  });
  after(() => sequelize.close());

  describe('seller submission', () => {
    it('keeps a draft until the seller submits, and lists what is missing', async () => {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const product = await liveProduct(s, a);
      await s.post(`/seller/products/${product.id}/claims/GI/submit`, {}).expect(404);
      const draft = (await s.put(`/seller/products/${product.id}/claims/GI`, { claimText: 'Made by our group in Jaipur' }).expect(200)).body.data;
      assert.equal(draft.status, 'UNVERIFIED');
      assert.equal(draft.reviewFlow, true);
      assert.deepEqual(draft.checklist.filter((c) => !c.done).map((c) => c.key), ['giName', 'origin', 'evidence']);

      const refused = await s.post(`/seller/products/${product.id}/claims/GI/submit`, {}).expect(400);
      assert.deepEqual(Object.keys(refused.body.error.fields).sort(), ['evidence', 'giName', 'origin']);

      // A registration number is not required: the name, the origin and a document are enough to submit.
      await s.put(`/seller/products/${product.id}/claims/GI`, { giName: 'Jaipur Blue Pottery', originRegionId: refs.regionId }).expect(200);
      const withFile = (await s.file(`/seller/products/${product.id}/claims/GI/evidence`, PDF()).expect(201)).body.data;
      assert.equal(withFile.status, 'UNVERIFIED', 'evidence alone never submits or verifies a GI claim');
      const sent = (await s.post(`/seller/products/${product.id}/claims/GI/submit`, {}).expect(200)).body.data;
      assert.equal(sent.status, 'PENDING');
      assert.equal(sent.referenceCode, null);
      assert.ok(sent.submittedAt);
      assert.deepEqual(await audits(draft.id), ['product.claim_save', 'product.claim_save', 'product.claim_submit']);
      assert.deepEqual(await audits(withFile.evidence[0].id), ['product.claim_evidence_add']);
      const notes = await sentTo('gi_verification.submitted');
      assert.equal(notes.length, 1);
      assert.equal(notes[0].channel, 'IN_APP');
      assert.match(notes[0].body, /Blue pottery surahi/);
      assert.equal((await pub(product.slug)).verifiedProvenance.length, 0);
    });

    it('validates the GI fields', async () => {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const product = await liveProduct(s, a);
      const bad = await s.put(`/seller/products/${product.id}/claims/GI`, { giName: 'J', validUntil: '2020-01-01', originRegionId: '00000000-0000-4000-8000-000000000000' }).expect(400);
      assert.ok(bad.body.error.fields.giName);
      const past = await s.put(`/seller/products/${product.id}/claims/GI`, { giName: 'Jaipur Blue Pottery', validUntil: '2020-01-01' }).expect(400);
      assert.ok(past.body.error.fields.validUntil);
      const region = await s.put(`/seller/products/${product.id}/claims/GI`, { giName: 'Jaipur Blue Pottery', originRegionId: '00000000-0000-4000-8000-000000000000' }).expect(400);
      assert.ok(region.body.error.fields.originRegionId);
      await s.put(`/seller/products/${product.id}/claims/GI`, { validUntil: '31-12-2030' }).expect(400);
      // GI fields belong to GI claims only, and a seller can never send a status.
      const odop = await s.put(`/seller/products/${product.id}/claims/ODOP`, { giName: 'Jaipur Blue Pottery' }).expect(400);
      assert.ok(odop.body.error.fields.giName);
      await s.put(`/seller/products/${product.id}/claims/GI`, { giName: 'Jaipur Blue Pottery', verificationStatus: 'VERIFIED' }).expect(400);
    });

    it('locks the claim while it is with a reviewer, and keeps a submitted claim instead of deleting it', async () => {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const { product, claim } = await submitted(s, a);
      const locked = await s.put(`/seller/products/${product.id}/claims/GI`, { giName: 'Another name' }).expect(409);
      assert.equal(locked.body.error.code, 'CLAIM_IN_REVIEW');
      await s.file(`/seller/products/${product.id}/claims/GI/evidence`, PDF()).expect(409);
      await s.delete(`/seller/products/${product.id}/claims/GI/evidence/${claim.evidence[0].id}`).expect(409);
      assert.equal((await s.delete(`/seller/products/${product.id}/claims/GI`).expect(409)).body.error.code, 'USE_WITHDRAW');
      await s.post(`/seller/products/${product.id}/claims/GI/submit`, {}).expect(409);
    });

    it('shows the seller every product with its GI state', async () => {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const { product } = await submitted(s, a);
      const other = await liveProduct(s, a);
      const list = (await s.get('/seller/gi-verifications').expect(200)).body.data;
      assert.equal(list.length, 2);
      assert.deepEqual(list.find((x) => x.product.id === product.id).claim, { ...list.find((x) => x.product.id === product.id).claim, status: 'PENDING', giName: 'Jaipur Blue Pottery', badgeActive: false });
      assert.equal(list.find((x) => x.product.id === other.id).claim, null);
      // Another seller sees only their own products.
      const { s: s2 } = await sellerSession();
      assert.deepEqual((await s2.get('/seller/gi-verifications').expect(200)).body.data, []);
    });
  });

  describe('documents', () => {
    it('accepts only real documents, and serves them only to the owner and to reviewers', async () => {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const product = await liveProduct(s, a);
      await s.put(`/seller/products/${product.id}/claims/GI`, GI).expect(200);
      await s.file(`/seller/products/${product.id}/claims/GI/evidence`, Buffer.from('MZ not a pdf'), 'certificate.pdf').expect(415);
      await s.file(`/seller/products/${product.id}/claims/GI/evidence`, PDF('/JavaScript (app.alert(1))')).expect(422);
      const up = (await s.file(`/seller/products/${product.id}/claims/GI/evidence`, PDF()).expect(201)).body.data;
      const evidenceId = up.evidence[0].id;

      await s.get(`/seller/products/${product.id}/claims/GI/evidence/${evidenceId}/file`).expect(200);
      const { s: s2 } = await sellerSession();
      await s2.get(`/seller/products/${product.id}/claims/GI/evidence/${evidenceId}/file`).expect(404);
      await s2.delete(`/seller/products/${product.id}/claims/GI/evidence/${evidenceId}`).expect(404);
      await request(app).get(v1(`/admin/products/${product.id}/evidence/${evidenceId}/file`)).expect(401);
      const { a: ops } = await adminSession('ORDER_OPERATIONS');
      await ops.get(`/admin/products/${product.id}/evidence/${evidenceId}/file`).expect(403);
      const file = await a.get(`/admin/products/${product.id}/evidence/${evidenceId}/file`).expect(200);
      assert.match(file.headers['content-disposition'], /^attachment/);
      assert.equal(file.headers['cache-control'], 'no-store');
      assert.ok((await audits(evidenceId)).includes('product.claim_evidence_view'));
    });
  });

  describe('review', () => {
    it('is only for reviewers with products.verify_claims, never for the seller or its members', async () => {
      const { s, seller, token } = await sellerSession();
      const { a } = await adminSession();
      const { product, claim } = await submitted(s, a);
      const base = `/admin/products/${product.id}/claims/${claim.id}`;
      for (const role of ['ORDER_OPERATIONS', 'CONTENT_MANAGER', 'SELLER_VERIFIER', 'SUPPORT_AGENT', 'FINANCE_MANAGER']) {
        const { a: other } = await adminSession(role);
        await other.get('/admin/gi-verifications').expect(403);
        await other.get(`/admin/gi-verifications/${claim.id}`).expect(403);
        await other.post(`${base}/start-review`, {}).expect(403);
        await other.post(`${base}/verify`, {}).expect(403);
        await other.post(`${base}/request-correction`, { remarks: 'Please upload page 2.' }).expect(403);
        await other.post(`${base}/reject`, { reason: 'Not a GI product.' }).expect(403);
      }
      await as(token).post(`${base}/verify`, {}).expect(403);
      await as(token).get('/admin/gi-verifications').expect(403);
      const insider = await makeAccount({ roles: ['CATALOGUE_MANAGER'] });
      await models.SellerUser.create({ sellerId: seller.id, userId: insider.id, role: 'STAFF', permissions: [] });
      const insiderA = as((await signIn(app, 'admin', insider)).token);
      assert.equal((await insiderA.post(`${base}/start-review`, {}).expect(403)).body.error.code, 'CONFLICT_OF_INTEREST');
      assert.equal((await insiderA.post(`${base}/verify`, {}).expect(403)).body.error.code, 'CONFLICT_OF_INTEREST');
      assert.equal((await insiderA.post(`${base}/request-correction`, { remarks: 'Please upload page 2.' }).expect(403)).body.error.code, 'CONFLICT_OF_INTEREST');
      assert.equal((await s.get(`/seller/products/${product.id}`)).body.data.claims[0].status, 'PENDING');
      // The super admin holds it too.
      const { a: superAdmin } = await adminSession('SUPER_ADMIN');
      await superAdmin.get('/admin/gi-verifications').expect(200);
    });

    it('corrections: remarks are required, the seller corrects and resubmits, and every step is audited and notified', async () => {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const { product, claim } = await submitted(s, a);
      const base = `/admin/products/${product.id}/claims/${claim.id}`;
      assert.equal((await a.post(`${base}/start-review`, {}).expect(200)).body.data.status, 'UNDER_REVIEW');
      await a.post(`${base}/start-review`, {}).expect(409);
      assert.equal((await pub(product.slug)).verifiedProvenance.length, 0);
      await a.post(`${base}/request-correction`, {}).expect(400);
      await a.post(`${base}/request-correction`, { remarks: 'no' }).expect(400);
      const back = (await a.post(`${base}/request-correction`, { remarks: 'Please upload both pages of the authorised-user certificate.' }).expect(200)).body.data;
      assert.equal(back.status, 'CORRECTION_REQUIRED');
      assert.equal((await pub(product.slug)).verifiedProvenance.length, 0);
      assert.equal((await giListing()).length, 0);

      const seen = (await s.get(`/seller/products/${product.id}`)).body.data;
      assert.equal(seen.claims[0].reviewNote, 'Please upload both pages of the authorised-user certificate.');
      assert.ok(seen.history.some((h) => h.toStatus === 'CORRECTION_REQUIRED' && h.note.includes('both pages')));
      const fixed = (await s.file(`/seller/products/${product.id}/claims/GI/evidence`, PDF()).expect(201)).body.data;
      assert.equal(fixed.status, 'CORRECTION_REQUIRED');
      assert.equal(fixed.evidence.length, 2);
      const resent = (await s.post(`/seller/products/${product.id}/claims/GI/submit`, {}).expect(200)).body.data;
      assert.equal(resent.status, 'PENDING');
      assert.equal(resent.reviewNote, null);

      const actions = await audits(claim.id);
      for (const action of ['product.claim_submit', 'product.claim_start_review', 'product.claim_request_correction']) assert.ok(actions.includes(action), action);
      assert.equal(actions.filter((x) => x === 'product.claim_submit').length, 2);
      const corrections = await sentTo('gi_verification.correction_requested');
      assert.deepEqual(corrections.map((n) => n.channel).sort(), ['EMAIL', 'IN_APP']);
      assert.ok(corrections.every((n) => n.body.includes('both pages')));
      const detail = (await a.get(`/admin/gi-verifications/${claim.id}`).expect(200)).body.data;
      assert.deepEqual(detail.history.map((h) => h.toStatus), ['UNVERIFIED', 'PENDING', 'UNDER_REVIEW', 'CORRECTION_REQUIRED', 'PENDING']);
    });

    it('approval publishes the badge and the GI details, and nothing private', async () => {
      const { s } = await sellerSession();
      const { a, user } = await adminSession();
      const { product, claim } = await submitted(s, a, { ...GI, originPlace: null, originRegionId: refs.regionId });
      const approved = (await a.post(`/admin/products/${product.id}/claims/${claim.id}/verify`, { note: 'Authorised-user certificate checked', validUntil: '2099-12-31' }).expect(200)).body.data;
      assert.equal(approved.status, 'VERIFIED');
      assert.equal(approved.badgeActive, true);
      assert.equal(approved.validUntil, '2099-12-31');
      const [row] = await sql('SELECT verified_by, verified_at FROM product_provenance WHERE id = :id', { id: claim.id });
      assert.equal(row.verified_by, user.id);

      const detail = await pub(product.slug);
      assert.equal(detail.verifiedProvenance.length, 1);
      assert.deepEqual(detail.verifiedProvenance[0], {
        type: 'GI', label: 'GI Tag', referenceCode: 'GI-APP-0012',
        gi: { name: 'Jaipur Blue Pottery', originPlace: null, originRegion: { slug: 'rajasthan', name: 'Rajasthan' }, verifiedAt: detail.verifiedProvenance[0].gi.verifiedAt, validUntil: '2099-12-31' },
      });
      const listing = await giListing();
      assert.deepEqual(listing.map((p) => p.id), [product.id]);
      assert.ok(listing[0].verifiedClaims.includes('GI'));
      const byIds = (await request(app).get(v1(`/products/by-ids?ids=${product.id}`)).expect(200)).body.data;
      assert.ok(byIds[0].verifiedClaims.includes('GI'));
      // Proprietor, authorised user, documents and review notes never reach the public API.
      const everything = JSON.stringify([detail, listing, byIds]);
      for (const secret of ['Artisans Association', 'Meena Kumari', 'AU/2021/0456', 'certificate.pdf', 'sellers/', claim.evidence[0].id, 'Authorised-user certificate checked']) {
        assert.ok(!everything.includes(secret), `public API leaks ${secret}`);
      }
      assert.ok((await audits(claim.id)).includes('product.claim_verify'));
      const notes = await sentTo('gi_verification.approved');
      assert.ok(notes.some((n) => n.channel === 'IN_APP' && n.body.includes('Jaipur Blue Pottery')));
    });

    it('rejection needs a reason and removes the badge; a rejected claim can start again as a draft', async () => {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const { product, claim } = await submitted(s, a);
      const base = `/admin/products/${product.id}/claims/${claim.id}`;
      await a.post(`${base}/verify`, {}).expect(200);
      assert.equal((await giListing()).length, 1);
      await a.post(`${base}/reject`, {}).expect(400);
      const rejected = (await a.post(`${base}/reject`, { reason: 'The certificate has been cancelled by the registry.' }).expect(200)).body.data;
      assert.equal(rejected.status, 'REJECTED');
      assert.equal((await pub(product.slug)).verifiedProvenance.length, 0);
      assert.equal((await giListing()).length, 0);
      assert.ok((await sentTo('gi_verification.rejected')).some((n) => n.body.includes('cancelled by the registry')));
      assert.ok((await audits(claim.id)).includes('product.claim_reject'));
      await a.post(`${base}/verify`, {}).expect(409);
      const again = (await s.put(`/seller/products/${product.id}/claims/GI`, { referenceCode: 'GI-APP-0099' }).expect(200)).body.data;
      assert.equal(again.status, 'UNVERIFIED');
      await s.post(`/seller/products/${product.id}/claims/GI/submit`, {}).expect(200);
    });

    it('approval needs a submitted, complete claim and a current validity date', async () => {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const product = await liveProduct(s, a);
      const draft = (await s.put(`/seller/products/${product.id}/claims/GI`, GI).expect(200)).body.data;
      await s.file(`/seller/products/${product.id}/claims/GI/evidence`, PDF()).expect(201);
      assert.equal((await a.post(`/admin/products/${product.id}/claims/${draft.id}/verify`, {}).expect(409)).body.error.code, 'NOT_SUBMITTED');
      await a.post(`/admin/products/${product.id}/claims/${draft.id}/reject`, { reason: 'Nothing was submitted yet.' }).expect(409);
      await a.post(`/admin/products/${product.id}/claims/${draft.id}/request-correction`, { remarks: 'Nothing was submitted yet.' }).expect(409);
      await s.post(`/seller/products/${product.id}/claims/GI/submit`, {}).expect(200);
      await a.post(`/admin/products/${product.id}/claims/${draft.id}/verify`, { validUntil: '2001-01-01' }).expect(400);
      assert.equal((await s.get(`/seller/products/${product.id}`)).body.data.claims[0].status, 'PENDING');
    });
  });

  describe('badge visibility', () => {
    it('never shows for pending, under review, sent back, rejected or withdrawn claims, nor after the validity date', async () => {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const { product, claim } = await submitted(s, a);
      const base = `/admin/products/${product.id}/claims/${claim.id}`;
      const visible = async () => {
        const detail = await pub(product.slug);
        const list = await giListing();
        const search = (await request(app).get(v1('/catalogue/search?identity=gi&facets=false')).expect(200)).body.data;
        return [detail.verifiedProvenance.some((c) => c.type === 'GI'), list.length > 0, search.total > 0];
      };
      assert.deepEqual(await visible(), [false, false, false]); // PENDING
      await a.post(`${base}/start-review`, {}).expect(200);
      assert.deepEqual(await visible(), [false, false, false]); // UNDER_REVIEW
      await a.post(`${base}/verify`, {}).expect(200);
      assert.deepEqual(await visible(), [true, true, true]); // VERIFIED

      // Past its validity date, a verified claim shows nothing, without anything having to run.
      await sql("UPDATE product_provenance SET valid_until = (now() AT TIME ZONE 'Asia/Kolkata')::date - 1 WHERE id = :id", { id: claim.id });
      assert.deepEqual(await visible(), [false, false, false]);
      assert.equal((await s.get(`/seller/products/${product.id}`)).body.data.claims[0].badgeActive, false);
      await sql("UPDATE product_provenance SET valid_until = (now() AT TIME ZONE 'Asia/Kolkata')::date WHERE id = :id", { id: claim.id });
      assert.deepEqual(await visible(), [true, true, true]); // valid through the whole day

      // The seller withdraws: the badge goes, the record and its history stay.
      const withdrawn = (await s.post(`/seller/products/${product.id}/claims/GI/withdraw`, {}).expect(200)).body.data;
      assert.equal(withdrawn.status, 'WITHDRAWN');
      assert.deepEqual(await visible(), [false, false, false]);
      assert.equal((await sql('SELECT count(*)::int AS n FROM product_provenance WHERE id = :id', { id: claim.id }))[0].n, 1);
      await s.post(`/seller/products/${product.id}/claims/GI/withdraw`, {}).expect(409);
      assert.ok((await audits(claim.id)).includes('product.claim_withdraw'));

      // Editing the description or arbitrary text cannot produce a badge.
      await s.put(`/seller/products/${product.id}/claims/GI`, { claimText: 'GI VERIFIED by the government' }).expect(200);
      assert.deepEqual(await visible(), [false, false, false]);
    });

    it('changing an approved claim\'s details makes it a draft again, without a badge', async () => {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const { product, claim } = await submitted(s, a);
      await a.post(`/admin/products/${product.id}/claims/${claim.id}/verify`, {}).expect(200);
      const same = (await s.put(`/seller/products/${product.id}/claims/GI`, { claimText: 'Painted by hand' }).expect(200)).body.data;
      assert.equal(same.status, 'VERIFIED', 'wording that is not part of the evidence keeps the approval');
      const changed = (await s.put(`/seller/products/${product.id}/claims/GI`, { giName: 'Sanganer Hand Block Printing' }).expect(200)).body.data;
      assert.equal(changed.status, 'UNVERIFIED');
      assert.equal((await pub(product.slug)).verifiedProvenance.length, 0);
    });

    // H1 (Phase 5 review): a GI claim approved before migration 0023 has no GI name or origin. It must not count as a
    // verified GI anywhere, and its record must stay as it is.
    it('a GI badge needs an approved, unexpired claim with a GI name and an origin, on every public surface', async () => {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const approve = async (x) => a.post(`/admin/products/${x.product.id}/claims/${x.claim.id}/verify`, {}).expect(200);
      const complete = await submitted(s, a);
      await approve(complete);
      const noName = await submitted(s, a);
      await approve(noName);
      const noOrigin = await submitted(s, a, { ...GI, originPlace: null, originRegionId: refs.regionId });
      await approve(noOrigin);
      const expired = await submitted(s, a);
      await approve(expired);
      const pending = await submitted(s, a);
      // What a pre-0023 approval looks like: approved, with evidence and a reviewer, but no GI details.
      await sql('UPDATE product_provenance SET gi_name = NULL WHERE id = :id', { id: noName.claim.id });
      await sql('UPDATE product_provenance SET origin_place = NULL, origin_region_id = NULL WHERE id = :id', { id: noOrigin.claim.id });
      await sql("UPDATE product_provenance SET valid_until = (now() AT TIME ZONE 'Asia/Kolkata')::date - 1 WHERE id = :id", { id: expired.claim.id });

      const all = [complete, noName, noOrigin, expired, pending];
      const ids = all.map((x) => x.product.id);
      const listing = (await request(app).get(v1('/products?identity=gi&pageSize=100')).expect(200)).body.data.map((p) => p.id);
      const search = (await request(app).get(v1('/catalogue/search?identity=gi&pageSize=100')).expect(200)).body.data;
      const cards = (await request(app).get(v1(`/products/by-ids?ids=${ids.join(',')}`)).expect(200)).body.data;
      const facet = (await request(app).get(v1('/catalogue/search?pageSize=1')).expect(200)).body.data.facets.identity.find((f) => f.value === 'gi');
      for (const x of all) {
        const shown = x === complete;
        const detail = await pub(x.product.slug);
        assert.equal(detail.verifiedProvenance.some((c) => c.type === 'GI'), shown, 'product page');
        assert.equal(detail.verifiedClaims.includes('GI'), shown, 'product page badges');
        assert.equal(listing.includes(x.product.id), shown, 'GI filter (/products)');
        assert.equal(search.items.some((p) => p.id === x.product.id), shown, 'GI filter (/catalogue/search)');
        assert.equal(cards.find((p) => p.id === x.product.id).verifiedClaims.includes('GI'), shown, 'product cards and quick view');
      }
      assert.equal(facet.count, 1, 'the GI facet counts only the complete approval');

      // Nothing was deleted, changed or revoked: the legacy-shaped records are still approved.
      const statuses = await sql('SELECT id, verification_status FROM product_provenance WHERE id IN (:ids)', { ids: [noName.claim.id, noOrigin.claim.id, expired.claim.id] });
      assert.deepEqual(statuses.map((r) => r.verification_status), ['VERIFIED', 'VERIFIED', 'VERIFIED']);

      // The seller and the reviewers see it without a badge.
      const overview = (await s.get('/seller/gi-verifications').expect(200)).body.data;
      assert.equal(overview.find((x) => x.product.id === noName.product.id).claim.badgeActive, false);
      assert.equal(overview.find((x) => x.product.id === complete.product.id).claim.badgeActive, true);
      assert.equal((await a.get(`/admin/gi-verifications/${noName.claim.id}`).expect(200)).body.data.claim.badgeActive, false);
      const queue = (await a.get('/admin/gi-verifications?status=VERIFIED').expect(200)).body.data;
      assert.equal(queue.find((x) => x.id === noOrigin.claim.id).badgeActive, false);

      // Supported way back: the seller adds the GI details (the claim becomes a draft), submits it, and it is approved again.
      const draft = (await s.put(`/seller/products/${noName.product.id}/claims/GI`, { giName: 'Jaipur Blue Pottery' }).expect(200)).body.data;
      assert.equal(draft.status, 'UNVERIFIED');
      await s.post(`/seller/products/${noName.product.id}/claims/GI/submit`, {}).expect(200);
      await a.post(`/admin/products/${noName.product.id}/claims/${noName.claim.id}/verify`, {}).expect(200);
      assert.ok((await pub(noName.product.slug)).verifiedProvenance.some((c) => c.type === 'GI'));
    });

    it('verified ODOP, SHG and Handmade claims show as before, with no GI details and never as GI', async () => {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const product = await liveProduct(s, a);
      for (const type of ['ODOP', 'SHG', 'HANDMADE']) {
        const claim = (await s.put(`/seller/products/${product.id}/claims/${type}`, type === 'HANDMADE' ? {} : { referenceCode: `${type}-REF-1` }).expect(200)).body.data;
        const pending = (await s.file(`/seller/products/${product.id}/claims/${type}/evidence`, PDF()).expect(201)).body.data;
        assert.equal(pending.status, 'PENDING', `${type}: evidence still sends the claim for verification at once`);
        const verified = (await a.post(`/admin/products/${product.id}/claims/${claim.id}/verify`, {}).expect(200)).body.data;
        assert.equal(verified.badgeActive, true);
      }
      const detail = await pub(product.slug);
      assert.deepEqual(detail.verifiedProvenance.map((c) => c.type).sort(), ['HANDMADE', 'ODOP', 'SHG']);
      assert.ok(detail.verifiedProvenance.every((c) => !('gi' in c)));
      assert.deepEqual([...detail.verifiedClaims].sort(), ['HANDMADE', 'ODOP', 'SHG']);
      for (const identity of ['odop', 'shg', 'handmade']) {
        const ids = (await request(app).get(v1(`/products?identity=${identity}&pageSize=100`)).expect(200)).body.data.map((p) => p.id);
        assert.ok(ids.includes(product.id), `${identity} filter`);
      }
      assert.deepEqual((await request(app).get(v1('/products?identity=gi&pageSize=100')).expect(200)).body.data, []);
    });
  });

  describe('reviewer queue', () => {
    it('filters by status, searches by seller, product, GI name or number, and leaves out unsubmitted drafts', async () => {
      const { s } = await sellerSession();
      const { a } = await adminSession();
      const first = await submitted(s, a);
      const second = await submitted(s, a, { ...GI, giName: 'Sanganer Hand Block Printing', referenceCode: 'GI-77' });
      await a.post(`/admin/products/${second.product.id}/claims/${second.claim.id}/start-review`, {}).expect(200);
      const draftProduct = await liveProduct(s, a);
      await s.put(`/seller/products/${draftProduct.id}/claims/GI`, { giName: 'Kota Doria' }).expect(200);

      const all = (await a.get('/admin/gi-verifications').expect(200)).body;
      assert.equal(all.data.length, 2);
      assert.equal(all.meta.counts.PENDING, 1);
      assert.equal(all.meta.counts.UNDER_REVIEW, 1);
      assert.equal(all.meta.counts.OPEN, 2);
      assert.deepEqual((await a.get('/admin/gi-verifications?status=UNDER_REVIEW')).body.data.map((x) => x.id), [second.claim.id]);
      assert.deepEqual((await a.get('/admin/gi-verifications?q=sanganer')).body.data.map((x) => x.id), [second.claim.id]);
      assert.deepEqual((await a.get('/admin/gi-verifications?q=GI-77')).body.data.map((x) => x.id), [second.claim.id]);
      assert.equal((await a.get('/admin/gi-verifications?q=Blue%20pottery')).body.data.length, 2);
      assert.equal((await a.get('/admin/gi-verifications?q=100%25')).body.data.length, 0);
      await a.get('/admin/gi-verifications?status=NOPE').expect(400);

      const detail = (await a.get(`/admin/gi-verifications/${first.claim.id}`).expect(200)).body.data;
      assert.equal(detail.claim.giProprietor, GI.giProprietor);
      assert.equal(detail.claim.giAuthorisedUserNumber, GI.giAuthorisedUserNumber);
      assert.equal(detail.claim.evidence.length, 1);
      assert.equal(detail.product.id, first.product.id);
      assert.ok(detail.seller.name);
      await a.get('/admin/gi-verifications/00000000-0000-4000-8000-000000000000').expect(404);
    });
  });
});
