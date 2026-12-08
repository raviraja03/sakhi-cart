import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { models } from '../src/db/models/index.js';
import { clearOutbox } from '../src/integrations/notifier.js';
import { decryptField } from '../src/utils/fieldCrypto.js';
import { clearTransactionalData, prepareDatabase, sequelize } from './helpers/db.js';
import { bearer, makeAccount, makeSellerWithOwner, makeStaffMember, resetRoleCache, signIn } from './helpers/auth.js';
import { PDF, api, completeApplication, newApplicant, profileFields, rootCategories } from './helpers/onboarding.js';

const app = createApp();
const BANK = { accountHolderName: 'Meena Devi', bankName: 'State Bank of India', ifsc: 'SBIN0001234', accountNumber: '123456789012', confirmAccountNumber: '123456789012' };

describe('seller application: applicant side', () => {
  before(prepareDatabase);
  beforeEach(async () => { await clearTransactionalData(); resetRoleCache(); clearOutbox(); });
  after(async () => { await clearTransactionalData(); await sequelize.close(); });

  describe('public options and a fresh draft', () => {
    it('publishes the form options without authentication', async () => {
      const res = await request(app).get('/api/v1/seller-onboarding/options').expect(200);
      const d = res.body.data;
      assert.deepEqual(d.sellerTypes, ['SHG', 'ARTISAN', 'HOME_ENTREPRENEUR', 'COOPERATIVE', 'OTHER']);
      assert.ok(d.states.includes('Rajasthan'));
      assert.ok(d.categories.length >= 1 && d.categories.every((c) => c.id && c.slug));
      assert.ok(d.requiredBySellerType.SHG.includes('SHG_CERTIFICATE'));
      assert.ok(!d.requiredBySellerType.ARTISAN.includes('SHG_CERTIFICATE'));
    });

    it('starts as a DRAFT with a completion checklist, and nothing is submitted', async () => {
      const a = api(app, (await newApplicant(app)).token);
      const { data } = (await a.get('/seller/application').expect(200)).body;
      assert.equal(data.applicationStatus, 'DRAFT');
      assert.equal(data.editable, true);
      assert.equal(data.submittedAt, null);
      assert.equal(data.completion.canSubmit, false);
      assert.ok(data.completion.percent < 100);
      assert.ok(data.requirements.find((r) => r.type === 'IDENTITY_PROOF').required);
      assert.equal(data.bank, null);
    });

    it('refuses to submit an incomplete application and says what is missing', async () => {
      const a = api(app, (await newApplicant(app)).token);
      const res = await a.post('/seller/application/submit').expect(422);
      assert.equal(res.body.error.code, 'APPLICATION_INCOMPLETE');
      assert.ok(res.body.error.details.missing.includes('address'));
      assert.ok(res.body.error.details.missing.includes('documents'));
    });
  });

  describe('field validation', () => {
    it('validates PIN code, state, phone, e-mail, categories and GSTIN', async () => {
      const a = api(app, (await newApplicant(app)).token);
      const bad = await a.patch('/seller/application', { pincode: '12', state: 'Atlantis', contactPhone: '123', contactEmail: 'nope', categoryIds: [], gstin: 'ABC' }).expect(400);
      for (const f of ['pincode', 'state', 'contactPhone', 'contactEmail', 'categoryIds', 'gstin']) assert.ok(bad.body.error.fields[f], `${f} should be rejected`);
      await a.patch('/seller/application', { categoryIds: ['11111111-1111-4111-8111-111111111111'] }).expect(400);
    });

    it('normalises the mobile number and keeps e-mail lower case', async () => {
      const a = api(app, (await newApplicant(app)).token);
      const res = await a.patch('/seller/application', { contactPhone: '98765 43210', contactEmail: 'Meena@Example.COM' }).expect(200);
      assert.equal(res.body.data.profile.contactPhone, '+919876543210');
      assert.equal(res.body.data.profile.contactEmail, 'meena@example.com');
    });

    it('rejects fields the applicant must never set (status, slug, ownership, approval)', async () => {
      const applicant = await newApplicant(app);
      const a = api(app, applicant.token);
      for (const body of [{ status: 'ACTIVE' }, { verificationStatus: 'APPROVED' }, { slug: 'x' }, { approvedAt: new Date().toISOString() }, { id: applicant.sellerId }]) {
        await a.patch('/seller/application', body).expect(400);
      }
      const seller = await models.Seller.findByPk(applicant.sellerId);
      assert.equal(seller.status, 'PENDING');
      assert.equal(seller.verificationStatus, 'DRAFT');
    });
  });

  describe('bank details', () => {
    it('encrypts the account number and only ever returns the last four digits', async () => {
      const applicant = await newApplicant(app);
      const a = api(app, applicant.token);
      const res = await a.put('/seller/application/bank', BANK).expect(200);
      assert.equal(res.body.data.bank.accountNumberMasked, 'XXXXXX9012');
      assert.equal(res.body.data.bank.verificationStatus, 'PENDING');
      assert.ok(!JSON.stringify(res.body).includes('123456789012'));

      const row = await models.SellerBankAccount.findOne({ where: { sellerId: applicant.sellerId } });
      assert.ok(!JSON.stringify(row.toJSON()).includes('123456789012'), 'no plaintext in the table');
      assert.equal(decryptField(row.accountNumberEncrypted, applicant.sellerId), '123456789012');
      assert.throws(() => decryptField(row.accountNumberEncrypted, 'another-seller-id'), 'ciphertext is bound to the seller');

      const audit = JSON.stringify((await models.AuditLog.findAll()).map((r) => r.toJSON()));
      assert.ok(!audit.includes('123456789012'), 'the number never reaches the audit log');
      const get = await a.get('/seller/application').expect(200);
      assert.ok(!JSON.stringify(get.body).includes('123456789012'));
    });

    it('validates the account number, IFSC and confirmation, and replaces rather than duplicates', async () => {
      const a = api(app, (await newApplicant(app)).token);
      await a.put('/seller/application/bank', { ...BANK, ifsc: 'BAD' }).expect(400);
      await a.put('/seller/application/bank', { ...BANK, accountNumber: '12AB' }).expect(400);
      await a.put('/seller/application/bank', { ...BANK, confirmAccountNumber: '999999999999' }).expect(400);
      await a.put('/seller/application/bank', BANK).expect(200);
      await a.put('/seller/application/bank', { ...BANK, accountNumber: '555566667777', confirmAccountNumber: '555566667777' }).expect(200);
      assert.equal(await models.SellerBankAccount.count(), 1);
    });

    it('makes a bank proof mandatory once bank details are given', async () => {
      const applicant = await newApplicant(app);
      const a = await completeApplication(applicant);
      await a.put('/seller/application/bank', BANK).expect(200);
      const res = await a.post('/seller/application/submit').expect(422);
      assert.ok(res.body.error.details.missing.includes('documents'));
      await a.upload('BANK_PROOF', 'png').expect(201);
      await a.post('/seller/application/submit').expect(200);
    });
  });

  describe('document upload', () => {
    it('accepts PDF, JPG and PNG, stores them privately under a server-made key, and returns metadata only', async () => {
      const applicant = await newApplicant(app);
      const a = api(app, applicant.token);
      for (const [type, kind] of [['IDENTITY_PROOF', 'pdf'], ['ADDRESS_PROOF', 'jpg'], ['PAN', 'png']]) {
        const res = await a.upload(type, kind, { filename: `../../etc/${type}.${kind === 'jpg' ? 'jpg' : kind}` }).expect(201);
        const doc = res.body.data.documents.find((d) => d.documentType === type);
        assert.equal(doc.reviewStatus, 'PENDING');
        assert.ok(!doc.filename.includes('..') && !doc.filename.includes('/'), 'filename is sanitised');
        assert.ok(!('objectKey' in doc), 'the storage key is never exposed');
      }
      const rows = await models.SellerDocument.findAll({ where: { sellerId: applicant.sellerId } });
      for (const row of rows) {
        assert.match(row.objectKey, new RegExp(`^sellers/${applicant.sellerId}/[0-9a-f-]{36}\\.(pdf|jpg|png)$`));
        const stat = await fs.stat(path.join(env.storage.dir, row.objectKey));
        assert.equal(stat.size, row.sizeBytes);
        assert.match(row.checksumSha256, /^[0-9a-f]{64}$/);
      }
    });

    it('rejects files that are not what they claim to be', async () => {
      const a = api(app, (await newApplicant(app)).token);
      await a.upload('IDENTITY_PROOF', 'pdf', { buffer: Buffer.from('MZ\u0090\u0000 not a pdf at all'), filename: 'id.pdf' }).expect(415);
      await a.upload('IDENTITY_PROOF', 'pdf', { buffer: Buffer.from('plain text'), filename: 'id.txt', contentType: 'text/plain' }).expect(415);
      await a.upload('IDENTITY_PROOF', 'png', { filename: 'id.pdf' }).expect(415); // PNG bytes with a .pdf name and PNG type
      await a.upload('IDENTITY_PROOF', 'pdf', { contentType: 'image/png' }).expect(415);
      await a.upload('IDENTITY_PROOF', 'pdf', { buffer: Buffer.alloc(0) }).expect((r) => assert.ok([400, 415, 422].includes(r.status)));
      assert.equal(await models.SellerDocument.count(), 0);
    });

    it('rejects PDFs that carry scripts or embedded files', async () => {
      const a = api(app, (await newApplicant(app)).token);
      const res = await a.upload('IDENTITY_PROOF', 'pdf', { buffer: PDF('<< /S /JavaScript /JS (app.alert(1)) >>') }).expect(422);
      assert.equal(res.body.error.code, 'UNSAFE_FILE');
      await a.upload('IDENTITY_PROOF', 'pdf', { buffer: PDF('/EmbeddedFile') }).expect(422);
    });

    it('enforces the size limit', async () => {
      const a = api(app, (await newApplicant(app)).token);
      const big = Buffer.concat([PDF(), Buffer.alloc(env.storage.maxUploadBytes + 10, 0x20)]);
      const res = await a.upload('IDENTITY_PROOF', 'pdf', { buffer: big }).expect(413);
      assert.equal(res.body.error.code, 'FILE_TOO_LARGE');
    });

    it('validates the document type and the presence of a file', async () => {
      const a = api(app, (await newApplicant(app)).token);
      await a.upload('PASSPORT_PHOTO', 'pdf').expect(400);
      await request(app).post('/api/v1/seller/application/documents').set(bearer((await newApplicant(app)).token)).field('documentType', 'PAN').expect(400);
    });

    it('replaces an unapproved document of the same type, removing the old file', async () => {
      const applicant = await newApplicant(app);
      const a = api(app, applicant.token);
      await a.upload('IDENTITY_PROOF', 'pdf').expect(201);
      const first = await models.SellerDocument.findOne({ where: { sellerId: applicant.sellerId } });
      await a.upload('IDENTITY_PROOF', 'jpg').expect(201);
      const live = await models.SellerDocument.findAll({ where: { sellerId: applicant.sellerId, deletedAt: null } });
      assert.equal(live.length, 1);
      assert.notEqual(live[0].id, first.id);
      await assert.rejects(fs.access(path.join(env.storage.dir, first.objectKey)), 'old file is gone');
      assert.equal(await models.SellerDocument.count({ where: { sellerId: applicant.sellerId } }), 2, 'the row is kept for history');
    });

    it('limits "other" documents and lets the applicant delete their own', async () => {
      const a = api(app, (await newApplicant(app)).token);
      for (let i = 0; i < 5; i += 1) await a.upload('OTHER', 'pdf').expect(201);
      assert.equal((await a.upload('OTHER', 'pdf').expect(409)).body.error.code, 'DOCUMENT_LIMIT');
      const doc = (await a.get('/seller/application')).body.data.documents[0];
      const after = await a.delete(`/seller/application/documents/${doc.id}`).expect(200);
      assert.equal(after.body.data.documents.length, 4);
    });

    it('lets the owner download their own file, as an attachment that browsers cannot sniff', async () => {
      const a = api(app, (await newApplicant(app)).token);
      const original = PDF('unique-content-123');
      const up = await a.upload('IDENTITY_PROOF', 'pdf', { buffer: original }).expect(201);
      const id = up.body.data.documents[0].id;
      const res = await a.get(`/seller/application/documents/${id}/file`).buffer(true).parse((r, cb) => { const c = []; r.on('data', (d) => c.push(d)); r.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
      assert.deepEqual(res.body, original);
      assert.match(res.headers['content-disposition'], /^attachment/);
      assert.equal(res.headers['x-content-type-options'], 'nosniff');
      assert.equal(res.headers['cache-control'], 'no-store');
      assert.equal(res.headers['content-type'], 'application/pdf');
    });
  });

  describe('submission, locking and resubmission', () => {
    it('submits, records history, and then locks the application against edits', async () => {
      const applicant = await newApplicant(app);
      const a = await completeApplication(applicant);
      const res = await a.post('/seller/application/submit').expect(200);
      assert.equal(res.body.data.applicationStatus, 'SUBMITTED');
      assert.equal(res.body.data.editable, false);
      assert.ok(res.body.data.submittedAt);
      assert.ok(res.body.data.history.some((h) => h.to === 'SUBMITTED'));

      assert.equal((await a.patch('/seller/application', { shortBio: 'changed' }).expect(409)).body.error.code, 'APPLICATION_LOCKED');
      await a.upload('PAN', 'pdf').expect(409);
      await a.put('/seller/application/bank', BANK).expect(409);
      await a.post('/seller/application/submit').expect(409);
      const doc = res.body.data.documents[0];
      await a.delete(`/seller/application/documents/${doc.id}`).expect(409);
    });

    it('never approves on its own: a complete, submitted application stays SUBMITTED', async () => {
      const applicant = await newApplicant(app);
      const a = await completeApplication(applicant);
      await a.post('/seller/application/submit').expect(200);
      const seller = await models.Seller.findByPk(applicant.sellerId);
      assert.equal(seller.status, 'PENDING');
      assert.equal(seller.verificationStatus, 'SUBMITTED');
      assert.equal(seller.approvedAt, null);
      await a.get('/seller/products').expect(403);
    });

    it('requires the SHG certificate for SHGs and the registration certificate for cooperatives', async () => {
      const shg = await newApplicant(app, { sellerType: 'SHG' });
      const a = api(app, shg.token);
      await a.patch('/seller/application', await profileFields()).expect(200);
      await a.upload('IDENTITY_PROOF', 'jpg').expect(201);
      await a.upload('ADDRESS_PROOF', 'pdf').expect(201);
      const miss = await a.post('/seller/application/submit').expect(422);
      assert.deepEqual(miss.body.error.details.missing, ['documents']);
      const view = (await a.get('/seller/application')).body.data;
      assert.ok(view.requirements.find((r) => r.type === 'SHG_CERTIFICATE').required);
      await a.upload('SHG_CERTIFICATE', 'pdf').expect(201);
      await a.post('/seller/application/submit').expect(200);

      const coop = await newApplicant(app, { sellerType: 'COOPERATIVE' });
      const c = api(app, coop.token);
      assert.ok((await c.get('/seller/application')).body.data.requirements.find((r) => r.type === 'GROUP_REGISTRATION').required);
    });

    it('lets the applicant change the seller type while still a draft', async () => {
      const a = api(app, (await newApplicant(app)).token);
      const res = await a.patch('/seller/application', { sellerType: 'SHG', displayName: 'Sakhi SHG', memberCount: 12 }).expect(200);
      assert.equal(res.body.data.profile.sellerType, 'SHG');
      assert.equal(res.body.data.profile.memberCount, 12);
    });
  });

  describe('isolation between applicants and roles', () => {
    it('keeps applicant A out of applicant B\'s application and documents', async () => {
      const [a, b] = [await newApplicant(app), await newApplicant(app)];
      const ca = api(app, a.token);
      const cb = api(app, b.token);
      const up = await cb.upload('IDENTITY_PROOF', 'pdf').expect(201);
      const docOfB = up.body.data.documents[0].id;
      assert.equal((await ca.get('/seller/application')).body.data.id, a.sellerId);
      assert.equal((await ca.get('/seller/application')).body.data.documents.length, 0);
      await ca.get(`/seller/application/documents/${docOfB}/file`).expect(404);
      await ca.delete(`/seller/application/documents/${docOfB}`).expect(404);
      await ca.get('/seller/application').set('X-Seller-Id', b.sellerId).expect(403);
      assert.equal(await models.SellerDocument.count({ where: { id: docOfB, deletedAt: null } }), 1);
    });

    it('is closed to customers, staff, admins and anonymous callers', async () => {
      const customer = await signIn(app, 'customer', await makeAccount());
      await request(app).get('/api/v1/seller/application').set(bearer(customer.token)).expect(403);
      await request(app).get('/api/v1/seller/application').expect(401);
      await request(app).post('/api/v1/seller/application/documents').field('documentType', 'PAN').attach('file', PDF(), { filename: 'a.pdf', contentType: 'application/pdf' }).expect(401);
      const admin = await signIn(app, 'admin', await makeAccount({ roles: ['SUPER_ADMIN'] }));
      await request(app).get('/api/v1/seller/application').set(bearer(admin.token)).expect(403);

      const { seller } = await makeSellerWithOwner();
      const staff = await signIn(app, 'seller', await makeStaffMember(seller));
      await request(app).get('/api/v1/seller/application').set(bearer(staff.token)).expect(403);
    });

    it('accepts multipart only on the upload endpoint', async () => {
      const a = (await newApplicant(app)).token;
      await request(app).patch('/api/v1/seller/application').set(bearer(a)).attach('file', PDF(), { filename: 'a.pdf', contentType: 'application/pdf' }).expect(415);
      await request(app).post('/api/v1/auth/login').attach('file', PDF(), { filename: 'a.pdf', contentType: 'application/pdf' }).expect(415);
    });
  });

  describe('approved seller profile', () => {
    async function activeOwner() {
      const { seller, owner } = await makeSellerWithOwner();
      await seller.update({ contactPerson: 'Owner', shortBio: 'old' });
      const { token } = await signIn(app, 'seller', owner);
      return { seller, owner, token };
    }

    it('lets the owner edit unlocked fields and refuses identity, legal and status fields', async () => {
      const { seller, token } = await activeOwner();
      const a = api(app, token);
      const ok = await a.patch('/seller/profile', { shortBio: 'New bio', story: 'x'.repeat(60), contactPerson: 'Asha', categoryIds: await rootCategories(1) }).expect(200);
      assert.equal(ok.body.data.profile.shortBio, 'New bio');
      for (const body of [{ displayName: 'Renamed' }, { sellerType: 'SHG' }, { gstin: '27ABCDE1234F1Z5' }, { state: 'Goa' }, { pincode: '403001' }, { status: 'ACTIVE' }, { legalName: 'X' }]) {
        await a.patch('/seller/profile', body).expect(400);
      }
      assert.equal((await seller.reload()).displayName, seller.displayName);
    });

    it('needs the seller_profile.manage permission: staff cannot edit the profile or the bank', async () => {
      const { seller } = await makeSellerWithOwner();
      const staff = await signIn(app, 'seller', await makeStaffMember(seller, ['seller_products.manage', 'seller_profile.manage']));
      await api(app, staff.token).patch('/seller/profile', { shortBio: 'hijack' }).expect(403);
      await api(app, staff.token).put('/seller/profile/bank', BANK).expect(403);
    });

    it('lets the owner change bank details, which go back to PENDING verification', async () => {
      const { seller, token } = await activeOwner();
      await models.SellerBankAccount.create({ sellerId: seller.id, accountHolderName: 'Old', bankName: 'Old Bank', ifsc: 'SBIN0000001', accountNumberEncrypted: 'v1.x.y.z', accountLast4: '1111', isPrimary: true, verificationStatus: 'VERIFIED', verifiedAt: new Date() });
      const res = await api(app, token).put('/seller/profile/bank', BANK).expect(200);
      assert.equal(res.body.data.bank.verificationStatus, 'PENDING');
      assert.equal(res.body.data.bank.accountNumberMasked, 'XXXXXX9012');
    });

    it('is unavailable until the seller is active', async () => {
      const applicant = await newApplicant(app);
      await api(app, applicant.token).patch('/seller/profile', { shortBio: 'x' }).expect(403);
    });
  });
});
