import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { models } from '../src/db/models/index.js';
import { clearOutbox } from '../src/integrations/notifier.js';
import { clearTransactionalData, prepareDatabase, sequelize } from './helpers/db.js';
import { PASSWORD, bearer, makeAccount, resetRoleCache, signIn } from './helpers/auth.js';
import { PDF, api, completeApplication, newApplicant, verifierToken } from './helpers/onboarding.js';

const app = createApp();

/** An applicant with a complete application, already submitted. */
async function submitted(options = {}) {
  const applicant = await newApplicant(app, options);
  const a = await completeApplication(applicant, options);
  await a.post('/seller/application/submit').expect(200);
  return { applicant, a };
}

const docsOf = async (admin, sellerId) => (await admin.get(`/admin/sellers/${sellerId}`)).body.data.documents;

async function approveAllDocuments(admin, sellerId) {
  for (const d of await docsOf(admin, sellerId)) await admin.post(`/admin/sellers/${sellerId}/documents/${d.id}/review`, { decision: 'APPROVED' }).expect(200);
}

describe('seller application: administrator verification', () => {
  before(prepareDatabase);
  beforeEach(async () => { await clearTransactionalData(); resetRoleCache(); clearOutbox(); });
  after(async () => { await clearTransactionalData(); await sequelize.close(); });

  describe('who may do what', () => {
    it('lets only verifiers and super admins see applications, and hides drafts', async () => {
      const { applicant } = await submitted();
      await newApplicant(app); // a draft
      const verifier = api(app, await verifierToken(app));
      const list = await verifier.get('/admin/sellers').expect(200);
      assert.deepEqual(list.body.data.map((s) => s.id), [applicant.sellerId]);
      assert.equal(list.body.data[0].applicationStatus, 'SUBMITTED');
      const drafts = await verifier.get('/admin/sellers?applicationStatus=DRAFT').expect(200);
      assert.equal(drafts.body.data.length, 1);

      for (const role of ['CATALOGUE_MANAGER', 'ORDER_OPERATIONS', 'FINANCE_MANAGER', 'SUPPORT_AGENT', 'CONTENT_MANAGER']) {
        const other = api(app, await verifierToken(app, role));
        await other.get('/admin/sellers').expect(403);
        await other.post(`/admin/sellers/${applicant.sellerId}/start-review`).expect(403);
      }
      await request(app).get('/api/v1/admin/sellers').expect(401);
      const customer = await signIn(app, 'customer', await makeAccount());
      await request(app).get('/api/v1/admin/sellers').set(bearer(customer.token)).expect(403);
      const seller = await signIn(app, 'seller', applicant.user);
      await request(app).get('/api/v1/admin/sellers').set(bearer(seller.token)).expect(403);
    });

    it('shows the full application to the reviewer: documents, bank summary, members, never the account number', async () => {
      const { applicant } = await submitted({ bank: true });
      const admin = api(app, await verifierToken(app));
      const { data } = (await admin.get(`/admin/sellers/${applicant.sellerId}`).expect(200)).body;
      assert.equal(data.profile.contactPerson, 'Meena Devi');
      assert.ok(data.documents.length >= 3);
      assert.equal(data.bank.accountNumberMasked, 'XXXXXX9012');
      assert.equal(data.members[0].role, 'OWNER');
      assert.ok(!JSON.stringify(data).includes('123456789012'));
      assert.ok(!JSON.stringify(data).includes('v1.'), 'no ciphertext either');
    });

    it('lets a reviewer open an uploaded document, and audits that', async () => {
      const { applicant } = await submitted();
      const admin = api(app, await verifierToken(app));
      const [doc] = await docsOf(admin, applicant.sellerId);
      const res = await admin.get(`/admin/sellers/${applicant.sellerId}/documents/${doc.id}/file`).buffer(true).parse((r, cb) => { const c = []; r.on('data', (d) => c.push(d)); r.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
      assert.ok(res.body.length > 0);
      assert.match(res.headers['content-disposition'], /^attachment/);
      assert.ok(await models.AuditLog.findOne({ where: { action: 'seller_document.view', entityId: doc.id } }));
      // A document id is only valid under its own seller.
      const other = await newApplicant(app);
      await admin.get(`/admin/sellers/${other.sellerId}/documents/${doc.id}/file`).expect(404);
    });
  });

  describe('review workflow', () => {
    it('moves SUBMITTED -> UNDER_REVIEW, and approval is impossible before a review starts', async () => {
      const { applicant } = await submitted();
      const admin = api(app, await verifierToken(app));
      const id = applicant.sellerId;
      assert.equal((await admin.post(`/admin/sellers/${id}/approve`, {}).expect(409)).body.error.code, 'INVALID_STATE');
      await admin.post(`/admin/sellers/${id}/documents/${(await docsOf(admin, id))[0].id}/review`, { decision: 'APPROVED' }).expect(409);
      const started = await admin.post(`/admin/sellers/${id}/start-review`).expect(200);
      assert.equal(started.body.data.applicationStatus, 'UNDER_REVIEW');
      await admin.post(`/admin/sellers/${id}/start-review`).expect(409);
    });

    it('cannot approve until every required document is approved', async () => {
      const { applicant } = await submitted();
      const admin = api(app, await verifierToken(app));
      const id = applicant.sellerId;
      await admin.post(`/admin/sellers/${id}/start-review`).expect(200);
      const blocked = await admin.post(`/admin/sellers/${id}/approve`, {}).expect(422);
      assert.equal(blocked.body.error.code, 'APPROVAL_BLOCKED');
      assert.deepEqual(blocked.body.error.details.documentsNotApproved.sort(), ['ADDRESS_PROOF', 'IDENTITY_PROOF']);
      const seller = await models.Seller.findByPk(id);
      assert.equal(seller.status, 'PENDING');
    });

    it('requires a note to reject a document, and keeps the review on the document and in history', async () => {
      const { applicant } = await submitted();
      const admin = api(app, await verifierToken(app));
      const id = applicant.sellerId;
      await admin.post(`/admin/sellers/${id}/start-review`).expect(200);
      const [doc] = await docsOf(admin, id);
      await admin.post(`/admin/sellers/${id}/documents/${doc.id}/review`, { decision: 'REJECTED' }).expect(400);
      await admin.post(`/admin/sellers/${id}/documents/${doc.id}/review`, { decision: 'MAYBE' }).expect(400);
      const res = await admin.post(`/admin/sellers/${id}/documents/${doc.id}/review`, { decision: 'REJECTED', note: 'The photo is blurred.' }).expect(200);
      const reviewed = res.body.data.documents.find((d) => d.id === doc.id);
      assert.equal(reviewed.reviewStatus, 'REJECTED');
      assert.equal(reviewed.reviewNote, 'The photo is blurred.');
      assert.ok(res.body.data.history.some((h) => h.kind === 'DOCUMENT' && h.documentStatus === 'REJECTED' && h.actor));
    });

    it('asks for more information (reason required) and the applicant can fix and resubmit', async () => {
      const { applicant, a } = await submitted();
      const admin = api(app, await verifierToken(app));
      const id = applicant.sellerId;
      await admin.post(`/admin/sellers/${id}/start-review`).expect(200);
      const [identity] = (await docsOf(admin, id)).filter((d) => d.documentType === 'IDENTITY_PROOF');
      await admin.post(`/admin/sellers/${id}/documents/${identity.id}/review`, { decision: 'REJECTED', note: 'Please upload a clear copy.' }).expect(200);
      await admin.post(`/admin/sellers/${id}/request-info`, { note: 'short' }).expect(400);
      await admin.post(`/admin/sellers/${id}/request-info`, { note: 'Your identity proof is unclear; please replace it.' }).expect(200);
      await admin.post(`/admin/sellers/${id}/notes`, { note: 'Internal: looks like a genuine group, check district.' }).expect(200);

      const view = (await a.get('/seller/application').expect(200)).body.data;
      assert.equal(view.applicationStatus, 'MORE_INFO_REQUIRED');
      assert.equal(view.statusReason, 'Your identity proof is unclear; please replace it.');
      assert.equal(view.editable, true);
      assert.ok(!JSON.stringify(view.history).includes('Internal:'), 'internal notes are hidden from the applicant');
      assert.equal(view.documents.find((d) => d.documentType === 'IDENTITY_PROOF').reviewNote, 'Please upload a clear copy.');
      const adminView = (await admin.get(`/admin/sellers/${id}`)).body.data;
      assert.ok(adminView.history.some((h) => h.note?.startsWith('Internal:') && h.visibleToSeller === false));

      // The rejected document has to be replaced before the application can go back.
      const blocked = await a.post('/seller/application/submit').expect(422);
      assert.ok(blocked.body.error.details.missing.includes('documents'));
      await a.upload('IDENTITY_PROOF', 'png').expect(201);
      await a.patch('/seller/application', { shortBio: 'Updated after review.' }).expect(200);
      const again = await a.post('/seller/application/submit').expect(200);
      assert.equal(again.body.data.applicationStatus, 'SUBMITTED');
      assert.equal(again.body.data.statusReason, null);
      assert.equal(again.body.data.documents.find((d) => d.documentType === 'IDENTITY_PROOF').reviewStatus, 'PENDING');
      assert.equal(again.body.data.documents.find((d) => d.documentType === 'ADDRESS_PROOF').reviewStatus, 'PENDING');
    });
  });

  describe('approval', () => {
    it('approves only after a person reviewed the documents, then switches on the seller portal immediately', async () => {
      const { applicant, a } = await submitted({ bank: true });
      const admin = api(app, await verifierToken(app));
      const id = applicant.sellerId;
      await a.get('/seller/products').expect(403);
      await admin.post(`/admin/sellers/${id}/start-review`).expect(200);
      await approveAllDocuments(admin, id);
      const res = await admin.post(`/admin/sellers/${id}/approve`, { note: 'Documents verified.' }).expect(200);
      assert.equal(res.body.data.applicationStatus, 'APPROVED');
      assert.equal(res.body.data.accountStatus, 'ACTIVE');
      assert.ok(res.body.data.permissionsEnabled.includes('seller_products.manage'));
      assert.ok(res.body.data.permissionsEnabled.includes('seller_profile.manage'));
      assert.equal(res.body.data.bank.verificationStatus, 'VERIFIED');

      // The same access token works at once: permissions come from the live seller state, not from the token.
      await a.get('/seller/products').expect(200);
      await a.patch('/seller/profile', { shortBio: 'Now editable.' }).expect(200);
      const login = await request(app).post('/api/v1/auth/seller/login').send({ identifier: applicant.email, password: PASSWORD }).expect(200);
      assert.ok(login.body.data.user.sellers[0].permissions.includes('seller_products.manage'));
      assert.equal(login.body.data.user.sellers[0].status, 'ACTIVE');

      const seller = await models.Seller.findByPk(id);
      assert.ok(seller.approvedAt && seller.approvedBy);
      const audit = await models.AuditLog.findOne({ where: { action: 'seller_application.approve', entityId: id } });
      assert.ok(audit.afterData.permissionsEnabled.includes('seller_products.manage'));
      const history = (await a.get('/seller/application')).body.data.history;
      assert.equal(history.at(-1).to, 'APPROVED');
    });

    it('cannot approve twice, reject an approved seller, or edit the application afterwards', async () => {
      const { applicant, a } = await submitted();
      const admin = api(app, await verifierToken(app));
      const id = applicant.sellerId;
      await admin.post(`/admin/sellers/${id}/start-review`).expect(200);
      await approveAllDocuments(admin, id);
      await admin.post(`/admin/sellers/${id}/approve`, {}).expect(200);
      await admin.post(`/admin/sellers/${id}/approve`, {}).expect(409);
      await admin.post(`/admin/sellers/${id}/reject`, { note: 'Changed my mind entirely.' }).expect(409);
      await a.patch('/seller/application', { shortBio: 'x' }).expect(409);
    });

    it('lets exactly one of two simultaneous approvals through', async () => {
      const { applicant } = await submitted();
      const admin = api(app, await verifierToken(app));
      const id = applicant.sellerId;
      await admin.post(`/admin/sellers/${id}/start-review`).expect(200);
      await approveAllDocuments(admin, id);
      const results = await Promise.all([admin.post(`/admin/sellers/${id}/approve`, {}), admin.post(`/admin/sellers/${id}/approve`, {})]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      assert.equal(await models.SellerVerificationEvent.count({ where: { sellerId: id, toStatus: 'APPROVED' } }), 1);
    });

    it('requires the approve permission, which a catalogue manager lacks', async () => {
      const { applicant } = await submitted();
      const verifier = api(app, await verifierToken(app));
      await verifier.post(`/admin/sellers/${applicant.sellerId}/start-review`).expect(200);
      const other = api(app, await verifierToken(app, 'CATALOGUE_MANAGER'));
      await other.post(`/admin/sellers/${applicant.sellerId}/approve`, {}).expect(403);
    });
  });

  describe('rejection', () => {
    it('records the reason, shows it to the applicant, and locks the application', async () => {
      const { applicant, a } = await submitted();
      const admin = api(app, await verifierToken(app));
      const id = applicant.sellerId;
      await admin.post(`/admin/sellers/${id}/reject`, { note: 'no' }).expect(400);
      await admin.post(`/admin/sellers/${id}/start-review`).expect(200);
      const res = await admin.post(`/admin/sellers/${id}/reject`, { note: 'The group could not be verified as an SHG.' }).expect(200);
      assert.equal(res.body.data.applicationStatus, 'REJECTED');

      const view = (await a.get('/seller/application').expect(200)).body.data;
      assert.equal(view.applicationStatus, 'REJECTED');
      assert.equal(view.statusReason, 'The group could not be verified as an SHG.');
      assert.equal(view.editable, false);
      await a.patch('/seller/application', { shortBio: 'x' }).expect(409);
      await a.post('/seller/application/submit').expect(409);
      await a.get('/seller/products').expect(403);
      const audit = await models.AuditLog.findOne({ where: { action: 'seller_application.reject', entityId: id } });
      assert.equal(audit.afterData.reason, 'The group could not be verified as an SHG.');
    });

    it('can reject straight from SUBMITTED, and never from APPROVED', async () => {
      const { applicant } = await submitted();
      const admin = api(app, await verifierToken(app));
      await admin.post(`/admin/sellers/${applicant.sellerId}/reject`, { note: 'Duplicate application.' }).expect(200);
    });
  });

  describe('suspension', () => {
    it('shows SUSPENDED, ends sessions, keeps the portal limited to the status screen, and can be reversed', async () => {
      const { applicant } = await submitted();
      const admin = api(app, await verifierToken(app));
      const root = api(app, await verifierToken(app, 'SUPER_ADMIN'));
      const id = applicant.sellerId;
      await admin.post(`/admin/sellers/${id}/start-review`).expect(200);
      await approveAllDocuments(admin, id);
      await admin.post(`/admin/sellers/${id}/approve`, {}).expect(200);
      const session = await signIn(app, 'seller', applicant.user);
      await api(app, session.token).get('/seller/products').expect(200);

      await admin.post(`/admin/sellers/${id}/suspend`, { note: 'x' }).expect(403); // verifiers cannot suspend
      const res = await root.post(`/admin/sellers/${id}/suspend`, { note: 'Complaints under investigation.' }).expect(200);
      assert.equal(res.body.data.applicationStatus, 'SUSPENDED');
      await api(app, session.token).get('/seller/products').expect(401); // sessions revoked
      const again = await signIn(app, 'seller', applicant.user);
      const view = await api(app, again.token).get('/seller/application').expect(200);
      assert.equal(view.body.data.applicationStatus, 'SUSPENDED');
      assert.equal(view.body.data.statusReason, 'Complaints under investigation.');
      await api(app, again.token).get('/seller/products').expect(403);
      await api(app, again.token).patch('/seller/application', { shortBio: 'x' }).expect(409);

      const listed = await root.get('/admin/sellers?applicationStatus=SUSPENDED').expect(200);
      assert.equal(listed.body.data.length, 1);
      await root.post(`/admin/sellers/${id}/reinstate`, {}).expect(200);
      await api(app, again.token).get('/seller/products').expect(200);
    });
  });

  describe('audit trail', () => {
    it('records every step with the actor and no document contents or account numbers', async () => {
      const { applicant } = await submitted({ bank: true });
      const admin = api(app, await verifierToken(app));
      const id = applicant.sellerId;
      await admin.post(`/admin/sellers/${id}/start-review`).expect(200);
      await approveAllDocuments(admin, id);
      await admin.post(`/admin/sellers/${id}/approve`, {}).expect(200);
      const actions = (await models.AuditLog.findAll()).map((r) => r.action);
      for (const wanted of ['seller_application.update', 'seller_document.upload', 'seller_bank.save', 'seller_application.submit', 'seller_application.start_review', 'seller_document.review', 'seller_application.approve']) {
        assert.ok(actions.includes(wanted), `missing audit action ${wanted}`);
      }
      const reviewRows = await models.AuditLog.findAll({ where: { action: 'seller_application.approve' } });
      assert.ok(reviewRows[0].actorUserId);
      const dump = JSON.stringify((await models.AuditLog.findAll()).map((r) => r.toJSON()));
      assert.ok(!dump.includes('123456789012'));
      assert.ok(!dump.includes(PDF().toString('base64')));
    });
  });
});
