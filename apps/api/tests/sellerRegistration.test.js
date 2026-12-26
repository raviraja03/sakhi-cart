import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { models } from '../src/db/models/index.js';
import { lastOtpFor } from '../src/integrations/notifier.js';
import { clearTransactionalData, prepareDatabase, sequelize } from './helpers/db.js';
import { PASSWORD, bearer, makeSellerWithOwner, resetRoleCache, uniqueEmail, uniquePhone } from './helpers/auth.js';
import { api, completeApplication, masterLocation, verifierToken } from './helpers/onboarding.js';

// Client feedback, Phase 6: simplified seller registration (auth.schemas.js sellerRegisterBody, auth.service.js
// registerSeller, onboarding/location.js, migration 0024). Sign-up needs only the seller name, a mobile number, the state
// and the district; everything else is completed on the application page, and approval rules are unchanged.

const app = createApp();
const post = (path, body) => request(app).post(`/api/v1${path}`).send(body);
const sql = async (query, replacements) => (await sequelize.query(query, { replacements }))[0];
/** Moves past the resend cooldown for this number (an existing limit, tested in auth.flows.test.js). */
const pastCooldown = (phone) => sql("UPDATE otp_codes SET created_at = now() - interval '2 minutes' WHERE destination = :phone", { phone });

let jaipur;
let udaipur;
const minimal = (extra = {}) => ({ fullName: 'Kamla Devi', phone: uniquePhone(), regionId: jaipur.regionId, districtId: jaipur.districtId, ...extra });

async function sellerOf(phone) {
  const user = await models.User.findOne({ where: { phone } });
  if (!user) return { user: null, seller: null };
  const membership = await models.SellerUser.findOne({ where: { userId: user.id }, include: [{ model: models.Seller, as: 'seller' }] });
  return { user, seller: membership?.seller ?? null };
}

async function verify(phone) {
  const res = await post('/auth/otp/verify', { purpose: 'REGISTER', destination: phone, code: lastOtpFor(phone).code, audience: 'seller' }).expect(200);
  return { token: res.body.data.accessToken, sellerId: res.body.data.user.sellers[0].sellerId, body: res.body.data };
}

describe('Simplified seller registration (Phase 6)', () => {
  before(async () => {
    await prepareDatabase();
    jaipur = await masterLocation('jaipur');
    udaipur = await masterLocation('udaipur');
  });
  beforeEach(async () => {
    await clearTransactionalData();
    resetRoleCache();
  });
  after(() => sequelize.close());

  describe('sign-up', () => {
    it('needs only the seller name, mobile number, state and district', async () => {
      const body = minimal();
      const res = await post('/auth/seller/register', body).expect(202);
      assert.equal(res.body.data.channel, 'SMS', 'the code goes to the mobile number');
      const { user, seller } = await sellerOf(body.phone);
      assert.equal(user.fullName, 'Kamla Devi');
      assert.equal(user.passwordHash, null, 'no password was given');
      assert.equal(user.passwordChangedAt, null);
      assert.equal(user.email, null);
      assert.equal(seller.displayName, 'Kamla Devi', 'the group or enterprise name starts as the seller name');
      assert.equal(seller.sellerType, null);
      assert.equal(seller.contactPhone, body.phone);
      assert.equal(seller.contactPerson, 'Kamla Devi');
      assert.equal(seller.regionId, jaipur.regionId);
      assert.equal(seller.districtId, jaipur.districtId);
      assert.equal(seller.districtSource, 'SELLER');
      assert.equal(seller.state, 'Rajasthan');
      assert.equal(seller.district, 'Jaipur');
      assert.match(seller.slug, /^kamla-devi-[0-9a-f]{6}$/);
      // Nothing about sign-up makes a seller approved or active.
      assert.equal(seller.verificationStatus, 'DRAFT');
      assert.equal(seller.status, 'PENDING');
      assert.equal(seller.submittedAt, null);
    });

    it('stores the optional details when they are given', async () => {
      const body = minimal({ email: uniqueEmail('kamla'), password: PASSWORD, displayName: 'Kamla Block Printers', sellerType: 'SHG' });
      await post('/auth/seller/register', body).expect(202);
      const { user, seller } = await sellerOf(body.phone);
      assert.equal(user.email, null, 'an e-mail typed at sign-up is never proven, so it is not a sign-in e-mail');
      assert.ok(user.passwordHash);
      assert.ok(user.passwordChangedAt);
      assert.equal(seller.displayName, 'Kamla Block Printers');
      assert.equal(seller.sellerType, 'SHG');
      assert.equal(seller.contactEmail, body.email, 'it is kept as the application contact e-mail');
    });

    it('treats blank optional fields as not given, and a Hindi name still gets a valid address', async () => {
      const body = minimal({ fullName: 'कमला देवी', email: '', password: '', displayName: '  ', sellerType: '' });
      await post('/auth/seller/register', body).expect(202);
      const { user, seller } = await sellerOf(body.phone);
      assert.equal(user.email, null);
      assert.equal(user.passwordHash, null);
      assert.equal(seller.displayName, 'कमला देवी');
      assert.equal(seller.sellerType, null);
      assert.match(seller.slug, /^seller-[0-9a-f]{6}$/);
    });

    it('refuses a missing required field, with the field named', async () => {
      for (const field of ['fullName', 'phone', 'regionId', 'districtId']) {
        const body = minimal();
        delete body[field];
        const res = await post('/auth/seller/register', body).expect(400);
        assert.ok(res.body.error.fields[field], `${field} is required`);
      }
      assert.equal(await models.Seller.count(), 0);
    });

    it('refuses an e-mail address in place of the mobile number, and an invalid mobile number', async () => {
      for (const phone of ['12345', 'abcdefghij', '+1', 'meena@example.test']) {
        const res = await post('/auth/seller/register', minimal({ phone })).expect(400);
        assert.ok(res.body.error.fields.phone);
      }
      assert.equal(await models.User.count(), 0);
    });

    it('validates the optional fields when given', async () => {
      assert.ok((await post('/auth/seller/register', minimal({ email: 'not-an-email' })).expect(400)).body.error.fields.email);
      assert.ok((await post('/auth/seller/register', minimal({ sellerType: 'MEGACORP' })).expect(400)).body.error.fields.sellerType);
      assert.ok((await post('/auth/seller/register', minimal({ displayName: 'K' })).expect(400)).body.error.fields.displayName);
      await post('/auth/seller/register', minimal({ password: 'short' })).expect(400);
      await post('/auth/seller/register', minimal({ isApproved: true })).expect(400); // unknown fields are refused
      assert.equal(await models.User.count(), 0);
    });

    it('refuses an unknown or inactive state or district, and a district of another state', async () => {
      const unknown = '00000000-0000-4000-8000-000000000000';
      assert.ok((await post('/auth/seller/register', minimal({ regionId: unknown })).expect(400)).body.error.fields.regionId);
      assert.ok((await post('/auth/seller/register', minimal({ districtId: unknown })).expect(400)).body.error.fields.districtId);
      assert.ok((await post('/auth/seller/register', minimal({ regionId: 'jaipur' })).expect(400)).body.error.fields.regionId);

      // A district that belongs to another state (a temporary Gujarat district; reference tables are not cleared).
      const [gujarat] = await sql("SELECT id FROM regions WHERE slug = 'gujarat'");
      const other = await models.District.create({ regionId: gujarat.id, slug: 'kutch-test', name: 'Kutch', nameHi: 'कच्छ' });
      try {
        const mismatch = await post('/auth/seller/register', minimal({ districtId: other.id })).expect(400);
        assert.match(mismatch.body.error.fields.districtId, /not in the state/);
        const swapped = await post('/auth/seller/register', minimal({ regionId: gujarat.id })).expect(400);
        assert.match(swapped.body.error.fields.districtId, /not in the state/);
        await other.update({ isActive: false });
        await post('/auth/seller/register', minimal({ regionId: gujarat.id, districtId: other.id })).expect(400);
      } finally {
        await other.destroy();
      }
      assert.equal(await models.User.count(), 0);
    });

    it('never creates a second account for a registered mobile number, and does not say it exists', async () => {
      const body = minimal();
      await post('/auth/seller/register', body).expect(202);
      await verify(body.phone);
      const firstCode = lastOtpFor(body.phone);
      await pastCooldown(body.phone);
      const again = await post('/auth/seller/register', minimal({ phone: body.phone, fullName: 'Someone Else' })).expect(202);
      assert.equal(again.body.data.channel, 'SMS', 'the same answer as a new sign-up');
      assert.equal(await models.User.count({ where: { phone: body.phone } }), 1);
      assert.equal(await models.Seller.count(), 1);
      assert.deepEqual(lastOtpFor(body.phone), firstCode, 'no code is sent for an account that is already verified');
      assert.equal((await sellerOf(body.phone)).user.fullName, 'Kamla Devi', 'nothing about the existing account changes');
    });

    it('signing up again before verifying refreshes the unverified draft instead of adding one', async () => {
      const body = minimal();
      await post('/auth/seller/register', body).expect(202);
      await pastCooldown(body.phone);
      await post('/auth/seller/register', { ...body, fullName: 'Kamla Bai', regionId: udaipur.regionId, districtId: udaipur.districtId, sellerType: 'ARTISAN' }).expect(202);
      assert.equal(await models.Seller.count(), 1);
      const { user, seller } = await sellerOf(body.phone);
      assert.equal(user.fullName, 'Kamla Bai');
      assert.equal(seller.district, 'Udaipur');
      assert.equal(seller.districtId, udaipur.districtId);
      assert.equal(seller.sellerType, 'ARTISAN');
      assert.equal(seller.verificationStatus, 'DRAFT');
    });
  });

  describe('e-mail at sign-up and older unverified accounts (Phase 6 review fix)', () => {
    /** An account from before Phase 6: e-mail only, never verified, no mobile number, with its draft application. */
    async function legacyApplicant(email) {
      const user = await models.User.create({ fullName: 'Old Applicant', email, phone: null, status: 'PENDING', passwordHash: null });
      const ownerRole = await models.Role.findOne({ where: { code: 'SELLER_OWNER' } });
      await models.UserRole.create({ userId: user.id, roleId: ownerRole.id });
      const seller = await models.Seller.create({ displayName: 'Old Weavers', slug: `old-weavers-${Date.now()}`, sellerType: 'SHG', contactEmail: email, verificationStatus: 'DRAFT', status: 'PENDING' });
      await models.SellerUser.create({ sellerId: seller.id, userId: user.id, role: 'OWNER' });
      return { user, seller };
    }
    const snapshot = async (id) => (await models.User.findByPk(id)).toJSON();

    it('a legacy unverified e-mail account is left alone; the same e-mail with a new mobile number signs up and verifies', async () => {
      const email = uniqueEmail('legacy');
      const legacy = await legacyApplicant(email);
      const before = await snapshot(legacy.user.id);
      const legacySeller = (await models.Seller.findByPk(legacy.seller.id)).toJSON();

      const body = minimal({ email, password: PASSWORD, fullName: 'New Applicant' });
      const res = await post('/auth/seller/register', body).expect(202);
      assert.equal(res.body.data.channel, 'SMS');
      assert.deepEqual(await snapshot(legacy.user.id), before, 'the old account is not refreshed or changed');
      assert.deepEqual((await models.Seller.findByPk(legacy.seller.id)).toJSON(), legacySeller, 'nor its draft application');

      const { body: signedIn } = await verify(body.phone);
      assert.equal(signedIn.user.phone, body.phone);
      assert.equal(signedIn.user.email, null, 'the new account does not take the e-mail');
      const { user, seller } = await sellerOf(body.phone);
      assert.notEqual(user.id, legacy.user.id);
      assert.equal(user.status, 'ACTIVE');
      assert.ok(user.phoneVerifiedAt);
      assert.equal(user.emailVerifiedAt, null);
      assert.equal(seller.contactEmail, email, 'kept only as the application contact e-mail');
      assert.equal((await models.User.findOne({ where: { email } })).id, legacy.user.id, 'the e-mail still belongs only to the old record');
      assert.equal(await models.User.count({ where: { email } }), 1);
    });

    it("never attaches another person's e-mail: a verified seller's e-mail stays theirs and keeps signing them in", async () => {
      const { owner, seller: theirs } = await makeSellerWithOwner();
      const before = await snapshot(owner.id);
      const body = minimal({ email: owner.email, password: PASSWORD });
      await post('/auth/seller/register', body).expect(202);
      await verify(body.phone);
      assert.deepEqual(await snapshot(owner.id), before);
      const { user } = await sellerOf(body.phone);
      assert.equal(user.email, null);
      const login = await post('/auth/seller/login', { identifier: owner.email, password: PASSWORD }).expect(200);
      assert.equal(login.body.data.user.id, owner.id, 'the e-mail signs in its real owner, not the new applicant');
      assert.equal(login.body.data.user.sellers[0].sellerId, theirs.id);
      await post('/auth/seller/login', { identifier: body.phone, password: PASSWORD }).expect(200);
    });

    it('a code sent for the new mobile number cannot verify or activate the legacy e-mail account', async () => {
      const email = uniqueEmail('legacy');
      const legacy = await legacyApplicant(email);
      const body = minimal({ email });
      await post('/auth/seller/register', body).expect(202);
      const code = lastOtpFor(body.phone).code;
      await post('/auth/otp/verify', { purpose: 'REGISTER', destination: email, code, audience: 'seller' }).expect(422);
      assert.equal((await models.User.findByPk(legacy.user.id)).status, 'PENDING');
      assert.equal(lastOtpFor(email), undefined, 'nothing is ever sent to the e-mail address');
    });

    it('answers the same whether the e-mail is unused, held by a legacy account or by a verified seller', async () => {
      const legacyEmail = uniqueEmail('legacy');
      await legacyApplicant(legacyEmail);
      const { owner } = await makeSellerWithOwner();
      const answers = [];
      for (const email of [uniqueEmail('fresh'), legacyEmail, owner.email]) {
        const res = await post('/auth/seller/register', minimal({ email })).expect(202);
        answers.push({ ...res.body.data, destination: res.body.data.destination.replace(/\d/g, '#') });
      }
      assert.deepEqual(answers[1], answers[0]);
      assert.deepEqual(answers[2], answers[0]);
      assert.equal(await models.User.count({ where: { email: legacyEmail } }), 1);
    });
  });

  describe('verification and sign-in', () => {
    it('verifies the mobile number with the code, then signs in with a code; no seller permissions before approval', async () => {
      const body = minimal();
      await post('/auth/seller/register', body).expect(202);
      await post('/auth/otp/verify', { purpose: 'REGISTER', destination: body.phone, code: '000000', audience: 'seller' }).expect(422);
      const { token, body: signedIn } = await verify(body.phone);
      assert.equal(signedIn.signedIn, true);
      assert.deepEqual(signedIn.user.sellers[0].permissions, []);
      const { user } = await sellerOf(body.phone);
      assert.equal(user.status, 'ACTIVE');
      assert.ok(user.phoneVerifiedAt);
      assert.equal((await request(app).get('/api/v1/seller/products').set(bearer(token)).expect(403)).body.error.code, 'SELLER_NOT_ACTIVE');

      // Without a password, sign-in is by a one-time code to the mobile number; a password sign-in fails.
      await post('/auth/otp/send', { destination: body.phone, audience: 'seller' }).expect(202);
      await post('/auth/otp/verify', { purpose: 'LOGIN', destination: body.phone, code: lastOtpFor(body.phone).code, audience: 'seller' }).expect(200);
      await post('/auth/seller/login', { identifier: body.phone, password: PASSWORD }).expect(401);
    });

    it('existing sellers still sign in with their password', async () => {
      const { owner } = await makeSellerWithOwner();
      const res = await post('/auth/seller/login', { identifier: owner.email, password: PASSWORD }).expect(200);
      assert.ok(res.body.data.user.sellers[0].permissions.includes('seller_products.manage'));
    });
  });

  describe('profile completion', () => {
    async function applicant(extra) {
      const body = minimal(extra);
      await post('/auth/seller/register', body).expect(202);
      const { token, sellerId } = await verify(body.phone);
      return { app, token, sellerId, phone: body.phone, a: api(app, token) };
    }

    it('shows what is still missing, and saves partial changes', async () => {
      const { a } = await applicant();
      const view = (await a.get('/seller/application').expect(200)).body.data;
      assert.equal(view.profile.regionId, jaipur.regionId);
      assert.equal(view.profile.districtId, jaipur.districtId);
      assert.equal(view.profile.district, 'Jaipur');
      assert.equal(view.completion.canSubmit, false);
      const done = Object.fromEntries(view.completion.items.map((i) => [i.key, i.done]));
      assert.equal(done.details, false, 'the seller type is still missing');
      assert.equal(done.contact, false, 'the e-mail address is still missing');
      assert.equal(done.address, false, 'the address and PIN code are still missing');
      assert.ok(view.completion.percent < 50);

      // One field at a time; each save is kept.
      const typed = (await a.patch('/seller/application', { sellerType: 'ARTISAN' }).expect(200)).body.data;
      assert.equal(typed.profile.sellerType, 'ARTISAN');
      assert.equal(typed.completion.items.find((i) => i.key === 'details').done, true);
      const mailed = (await a.patch('/seller/application', { contactEmail: uniqueEmail('kamla') }).expect(200)).body.data;
      assert.equal(mailed.completion.items.find((i) => i.key === 'contact').done, true);
      assert.equal(mailed.profile.sellerType, 'ARTISAN', 'earlier saves are kept');
      await a.patch('/seller/application', { contactEmail: 'nope' }).expect(400);
      assert.equal((await a.post('/seller/application/submit').expect(422)).body.error.code, 'APPLICATION_INCOMPLETE');
    });

    it('changes the state and district only together, from the master, checked on the server', async () => {
      const { a } = await applicant();
      const moved = (await a.patch('/seller/application', { regionId: udaipur.regionId, districtId: udaipur.districtId }).expect(200)).body.data;
      assert.equal(moved.profile.district, 'Udaipur');
      assert.equal(moved.profile.districtId, udaipur.districtId);
      assert.equal(moved.profile.state, 'Rajasthan');
      await a.patch('/seller/application', { districtId: jaipur.districtId }).expect(400);
      await a.patch('/seller/application', { regionId: jaipur.regionId }).expect(400);
      const [gujarat] = await sql("SELECT id FROM regions WHERE slug = 'gujarat'");
      await a.patch('/seller/application', { regionId: gujarat.id, districtId: jaipur.districtId }).expect(400);
      // A state the master does not cover yet can still be typed (existing sellers); the district link is cleared.
      const typed = (await a.patch('/seller/application', { state: 'Kerala', district: 'Wayanad' }).expect(200)).body.data;
      assert.equal(typed.profile.state, 'Kerala');
      assert.equal(typed.profile.districtId, null);
    });
  });

  describe('approval and marketplace eligibility are unchanged', () => {
    it('a four-field registration cannot be submitted, approved or sell until the full application is done and approved', async () => {
      const body = minimal();
      await post('/auth/seller/register', body).expect(202);
      const { token, sellerId } = await verify(body.phone);
      const admin = api(app, await verifierToken(app));
      const seller = api(app, token);

      // Draft: not in the public catalogue, cannot be approved, cannot sell.
      assert.equal((await admin.post(`/admin/sellers/${sellerId}/approve`, {}).expect(409)).body.error.code, 'INVALID_STATE');
      await admin.post(`/admin/sellers/${sellerId}/start-review`).expect(409);
      assert.equal((await seller.post('/seller/application/submit').expect(422)).body.error.code, 'APPLICATION_INCOMPLETE');
      const publicSellers = (await request(app).get('/api/v1/sellers').expect(200)).body.data;
      assert.ok(!publicSellers.some((s) => s.id === sellerId));

      // The existing workflow then applies unchanged: complete, submit, review, approve.
      await completeApplication({ app, token });
      await seller.post('/seller/application/submit').expect(200);
      await admin.post(`/admin/sellers/${sellerId}/start-review`).expect(200);
      assert.equal((await admin.post(`/admin/sellers/${sellerId}/approve`, {}).expect(422)).body.error.code, 'APPROVAL_BLOCKED', 'documents not approved yet');
      for (const d of (await admin.get(`/admin/sellers/${sellerId}`).expect(200)).body.data.documents) {
        await admin.post(`/admin/sellers/${sellerId}/documents/${d.id}/review`, { decision: 'APPROVED' }).expect(200);
      }
      await admin.post(`/admin/sellers/${sellerId}/approve`, {}).expect(200);
      const approved = await models.Seller.findByPk(sellerId);
      assert.equal(approved.verificationStatus, 'APPROVED');
      assert.equal(approved.status, 'ACTIVE');
      assert.equal(approved.sellerType, 'ARTISAN');
    });

    it('the database keeps a seller type on every application past the draft stage', async () => {
      const body = minimal();
      await post('/auth/seller/register', body).expect(202);
      const { seller } = await sellerOf(body.phone);
      await assert.rejects(seller.update({ verificationStatus: 'SUBMITTED', submittedAt: new Date() }), /sellers_type_required_after_draft/);
      await assert.rejects(models.Seller.update({ status: 'ACTIVE' }, { where: { id: seller.id } }), /sellers_active_requires_approval/);
    });

    it('the admin review page shows the four registration fields and what is still missing', async () => {
      const body = minimal();
      await post('/auth/seller/register', body).expect(202);
      const { sellerId } = await verify(body.phone);
      const admin = api(app, await verifierToken(app));
      const detail = (await admin.get(`/admin/sellers/${sellerId}`).expect(200)).body.data;
      assert.equal(detail.profile.contactPerson, 'Kamla Devi');
      assert.equal(detail.profile.contactPhone, body.phone);
      assert.equal(detail.profile.state, 'Rajasthan');
      assert.equal(detail.profile.district, 'Jaipur');
      assert.equal(detail.profile.districtId, jaipur.districtId);
      assert.equal(detail.profile.sellerType, null);
      assert.ok(detail.completion.items.some((i) => i.required && !i.done));
    });
  });

  describe('reference data', () => {
    it('offers only states with districts in the master, each with its districts in both languages', async () => {
      const { locations } = (await request(app).get('/api/v1/seller-onboarding/options').expect(200)).body.data;
      assert.deepEqual(locations.map((s) => s.slug), ['rajasthan']);
      const [rajasthan] = locations;
      assert.equal(rajasthan.id, jaipur.regionId);
      assert.equal(rajasthan.districts.length, 41);
      const jp = rajasthan.districts.find((d) => d.slug === 'jaipur');
      assert.deepEqual(jp, { id: jaipur.districtId, slug: 'jaipur', name: 'Jaipur', nameHi: 'जयपुर' });
    });
  });
});
