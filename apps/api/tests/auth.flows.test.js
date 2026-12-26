import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { lastOtpFor } from '../src/integrations/notifier.js';
import { models } from '../src/db/models/index.js';
import { OTP_POLICY } from '../src/modules/auth/policy.js';
import { clearTransactionalData, prepareDatabase, sequelize } from './helpers/db.js';
import { PASSWORD, bearer, clearOutbox, makeAccount, makeSellerWithOwner, resetRoleCache, uniqueEmail, uniquePhone } from './helpers/auth.js';
import { masterLocation } from './helpers/onboarding.js';

const app = createApp();
const post = (path, body) => request(app).post(`/api/v1${path}`).send(body);

describe('registration, one-time codes and sign-in', () => {
  before(prepareDatabase);
  beforeEach(async () => {
    await clearTransactionalData();
    resetRoleCache();
    clearOutbox();
  });
  after(async () => {
    await clearTransactionalData();
    await sequelize.close();
  });

  describe('customer registration by mobile OTP', () => {
    it('creates a pending account, sends a code, and signs in once the code is verified', async () => {
      const phone = uniquePhone();
      const reg = await post('/auth/register', { fullName: 'Asha Verma', phone }).expect(202);
      assert.equal(reg.body.data.channel, 'SMS');
      assert.match(reg.body.data.destination, /^\+91\*+\d\d$/);

      const user = await models.User.findOne({ where: { phone } });
      assert.equal(user.status, 'PENDING');
      assert.equal(user.passwordHash, null);
      await post('/auth/login', { identifier: phone, password: PASSWORD }).expect(401);

      const sent = lastOtpFor(phone);
      assert.match(sent.code, /^\d{6}$/);
      const stored = await models.OtpCode.findOne({ where: { destination: phone } });
      assert.ok(!JSON.stringify(stored.toJSON()).includes(sent.code), 'the code itself is never stored');
      assert.equal(stored.codeHmac.length, 64);

      const verified = await post('/auth/otp/verify', { purpose: 'REGISTER', destination: phone, code: sent.code }).expect(200);
      assert.equal(verified.body.data.signedIn, true);
      assert.ok(verified.body.data.accessToken);
      assert.deepEqual(verified.body.data.user.roles, ['CUSTOMER']);
      assert.equal(verified.body.data.user.phoneVerified, true);
      assert.equal((await user.reload()).status, 'ACTIVE');
      assert.equal(await models.CustomerProfile.count({ where: { userId: user.id } }), 1);
    });

    it('sets the refresh token only in a Secure-ready, HttpOnly, SameSite=Strict cookie scoped to /api/v1/auth', async () => {
      const phone = uniquePhone();
      await post('/auth/register', { fullName: 'Asha Verma', phone });
      const res = await post('/auth/otp/verify', { purpose: 'REGISTER', destination: phone, code: lastOtpFor(phone).code }).expect(200);
      const cookie = res.headers['set-cookie'].find((c) => c.startsWith('sc_rt_customer='));
      assert.ok(cookie, 'a per-portal refresh cookie is set');
      assert.match(cookie, /HttpOnly/i);
      assert.match(cookie, /SameSite=Strict/i);
      assert.match(cookie, /Path=\/api\/v1\/auth/);
      assert.ok(!JSON.stringify(res.body).includes(cookie.split(';')[0].split('=')[1]), 'refresh token is never in the JSON body');
    });

    it('does not reveal whether a contact is already registered', async () => {
      const existing = await makeAccount({ phone: uniquePhone() });
      clearOutbox();
      const dup = await post('/auth/register', { fullName: 'Someone Else', phone: existing.phone }).expect(202);
      const fresh = await post('/auth/register', { fullName: 'New Person', phone: uniquePhone() }).expect(202);
      assert.deepEqual(Object.keys(dup.body.data), Object.keys(fresh.body.data));
      assert.equal(lastOtpFor(existing.phone), undefined, 'nothing is sent to the existing account');
      assert.equal((await existing.reload()).fullName, 'Test Person', 'the existing account is untouched');
    });

    it('registers with e-mail and a password, and rejects weak or personal passwords', async () => {
      const email = uniqueEmail('asha');
      const weak = await post('/auth/register', { fullName: 'Asha Verma', email, password: 'short' }).expect(400);
      assert.ok(weak.body.error.fields.password);
      await post('/auth/register', { fullName: 'Asha Verma', email, password: `${email.split('@')[0]}-1234` }).expect(400);
      const ok = await post('/auth/register', { fullName: 'Asha Verma', email, password: PASSWORD }).expect(202);
      assert.equal(ok.body.data.channel, 'EMAIL');
      const user = await models.User.findOne({ where: { email } });
      assert.match(user.passwordHash, /^\$2/);
    });

    it('needs a contact, rejects unknown fields (no mass assignment of roles or status)', async () => {
      await post('/auth/register', { fullName: 'No Contact' }).expect(400);
      const res = await post('/auth/register', { fullName: 'Sneaky', phone: uniquePhone(), roles: ['SUPER_ADMIN'], status: 'ACTIVE' }).expect(400);
      assert.match(JSON.stringify(res.body.error.fields), /Unknown field/);
    });

    it('lets a not-yet-verified registration be retried', async () => {
      const phone = uniquePhone();
      await post('/auth/register', { fullName: 'First Try', phone }).expect(202);
      await sequelize.query("UPDATE otp_codes SET created_at = now() - interval '2 minutes' WHERE destination = :phone", { replacements: { phone } });
      await post('/auth/register', { fullName: 'Second Try', phone }).expect(202);
      assert.equal((await models.User.findOne({ where: { phone } })).fullName, 'Second Try');
      assert.equal(await models.User.count({ where: { phone } }), 1);
    });
  });

  describe('one-time code security', () => {
    async function pendingCode() {
      const phone = uniquePhone();
      await post('/auth/register', { fullName: 'Asha Verma', phone });
      return { phone, code: lastOtpFor(phone).code };
    }
    const wrong = (code) => (code === '000000' ? '111111' : '000000');

    it('rejects a wrong code with a generic message, and a correct code only once', async () => {
      const { phone, code } = await pendingCode();
      const bad = await post('/auth/otp/verify', { purpose: 'REGISTER', destination: phone, code: wrong(code) }).expect(422);
      assert.match(bad.body.error.message, /invalid or has expired/);
      await post('/auth/otp/verify', { purpose: 'REGISTER', destination: phone, code }).expect(200);
      await post('/auth/otp/verify', { purpose: 'REGISTER', destination: phone, code }).expect(422); // single use
    });

    it('expires codes', async () => {
      const { phone, code } = await pendingCode();
      await sequelize.query("UPDATE otp_codes SET expires_at = now() - interval '1 second' WHERE destination = :phone", { replacements: { phone } });
      await post('/auth/otp/verify', { purpose: 'REGISTER', destination: phone, code }).expect(422);
      assert.equal((await models.User.findOne({ where: { phone } })).status, 'PENDING');
    });

    it('burns the code after too many wrong guesses, even if the right code is then supplied', async () => {
      const { phone, code } = await pendingCode();
      for (let i = 0; i < OTP_POLICY.maxAttempts; i += 1) {
        await post('/auth/otp/verify', { purpose: 'REGISTER', destination: phone, code: wrong(code) }).expect(422);
      }
      await post('/auth/otp/verify', { purpose: 'REGISTER', destination: phone, code }).expect(422);
      assert.equal((await models.User.findOne({ where: { phone } })).status, 'PENDING');
    });

    it('holds under parallel guessing: at most maxAttempts guesses are evaluated', async () => {
      const { phone, code } = await pendingCode();
      const results = await Promise.all(Array.from({ length: 20 }, () => post('/auth/otp/verify', { purpose: 'REGISTER', destination: phone, code: wrong(code) })));
      assert.ok(results.every((r) => r.status === 422));
      const row = await models.OtpCode.findOne({ where: { destination: phone } });
      assert.ok(row.attempts <= OTP_POLICY.maxAttempts, `attempts=${row.attempts}`);
    });

    it('treats parallel submissions of the right code as single use', async () => {
      const { phone, code } = await pendingCode();
      const results = await Promise.all(Array.from({ length: 5 }, () => post('/auth/otp/verify', { purpose: 'REGISTER', destination: phone, code })));
      assert.equal(results.filter((r) => r.status === 200).length, 1);
    });

    it('does not accept a code for a different purpose or destination', async () => {
      const { phone, code } = await pendingCode();
      await post('/auth/otp/verify', { purpose: 'LOGIN', destination: phone, code }).expect(422);
      await post('/auth/otp/verify', { purpose: 'REGISTER', destination: uniquePhone(), code }).expect(422);
    });

    it('applies a resend cooldown, an hourly cap per destination and an hourly cap per IP', async () => {
      const phone = uniquePhone();
      await post('/auth/register', { fullName: 'Asha Verma', phone }).expect(202);
      const cooldown = await post('/auth/register', { fullName: 'Asha Verma', phone }).expect(429);
      assert.equal(cooldown.body.error.code, 'RATE_LIMITED');

      for (let i = 1; i < OTP_POLICY.maxPerDestinationPerHour; i += 1) {
        await sequelize.query("UPDATE otp_codes SET created_at = created_at - interval '5 minutes' WHERE destination = :phone", { replacements: { phone } });
        await post('/auth/register', { fullName: 'Asha Verma', phone }).expect(202);
      }
      await sequelize.query("UPDATE otp_codes SET created_at = created_at - interval '5 minutes' WHERE destination = :phone", { replacements: { phone } });
      await post('/auth/register', { fullName: 'Asha Verma', phone }).expect(429);

      // Per-IP cap: many different destinations from one address.
      await sequelize.query('DELETE FROM otp_codes');
      for (let i = 0; i < OTP_POLICY.maxPerIpPerHour; i += 1) await post('/auth/register', { fullName: 'Bot Person', phone: uniquePhone() }).expect(202);
      await post('/auth/register', { fullName: 'Bot Person', phone: uniquePhone() }).expect(429);
    });

    it('returns 503 and keeps no quota when delivery is disabled', async () => {
      const { env } = await import('../src/config/env.js');
      env.auth.otpDelivery = 'disabled';
      try {
        const phone = uniquePhone();
        const res = await post('/auth/register', { fullName: 'Asha Verma', phone }).expect(503);
        assert.equal(res.body.error.code, 'OTP_DELIVERY_UNAVAILABLE');
        assert.equal(await models.OtpCode.count({ where: { destination: phone } }), 0);
      } finally {
        env.auth.otpDelivery = 'log';
      }
    });
  });

  describe('password sign-in', () => {
    it('signs a customer in and returns the profile summary, never the hash', async () => {
      const user = await makeAccount({ phone: uniquePhone() });
      const byEmail = await post('/auth/login', { identifier: user.email.toUpperCase(), password: PASSWORD }).expect(200);
      assert.equal(byEmail.body.data.tokenType, 'Bearer');
      assert.equal(byEmail.body.data.user.id, user.id);
      assert.ok(!JSON.stringify(byEmail.body).includes('$2'), 'no password hash in the response');
      await post('/auth/login', { identifier: user.phone.slice(3), password: PASSWORD }).expect(200);
    });

    it('gives the same answer for a wrong password and an unknown user', async () => {
      const user = await makeAccount();
      const wrong = await post('/auth/login', { identifier: user.email, password: 'Wrong-Password-1' }).expect(401);
      const unknown = await post('/auth/login', { identifier: uniqueEmail('ghost'), password: 'Wrong-Password-1' }).expect(401);
      assert.deepEqual(wrong.body.error, unknown.body.error);
      assert.equal(wrong.body.error.code, 'INVALID_CREDENTIALS');
    });

    it('locks after repeated failures, for real and unknown accounts alike, and counts per identifier', async () => {
      const user = await makeAccount();
      for (let i = 0; i < 5; i += 1) await post('/auth/login', { identifier: user.email, password: 'Wrong-Password-1' }).expect(401);
      const locked = await post('/auth/login', { identifier: user.email, password: PASSWORD }).expect(429);
      assert.equal(locked.body.error.code, 'TOO_MANY_ATTEMPTS');

      const ghost = uniqueEmail('ghost');
      for (let i = 0; i < 5; i += 1) await post('/auth/login', { identifier: ghost, password: 'x'.repeat(12) }).expect(401);
      await post('/auth/login', { identifier: ghost, password: 'x'.repeat(12) }).expect(429);

      const other = await makeAccount();
      await post('/auth/login', { identifier: other.email, password: PASSWORD }).expect(200); // other accounts are not affected
    });

    it('lets the lock expire after the window', async () => {
      const user = await makeAccount();
      for (let i = 0; i < 5; i += 1) await post('/auth/login', { identifier: user.email, password: 'Wrong-Password-1' }).expect(401);
      await sequelize.query("UPDATE login_attempts SET created_at = created_at - interval '16 minutes'");
      await post('/auth/login', { identifier: user.email, password: PASSWORD }).expect(200);
    });

    it('reports unverified and suspended accounts only to someone who proved the password', async () => {
      const pending = await makeAccount({ status: 'PENDING' });
      const suspended = await makeAccount({ status: 'SUSPENDED' });
      assert.equal((await post('/auth/login', { identifier: pending.email, password: PASSWORD }).expect(403)).body.error.code, 'ACCOUNT_NOT_VERIFIED');
      assert.equal((await post('/auth/login', { identifier: suspended.email, password: PASSWORD }).expect(403)).body.error.code, 'ACCOUNT_SUSPENDED');
      assert.equal((await post('/auth/login', { identifier: suspended.email, password: 'Wrong-Password-1' }).expect(401)).body.error.code, 'INVALID_CREDENTIALS');
    });

    it('keeps portals separate: right password, wrong portal is refused like bad credentials', async () => {
      const customer = await makeAccount();
      const admin = await makeAccount({ roles: ['SUPER_ADMIN'] });
      assert.equal((await post('/auth/admin/login', { identifier: customer.email, password: PASSWORD }).expect(401)).body.error.code, 'INVALID_CREDENTIALS');
      assert.equal((await post('/auth/seller/login', { identifier: customer.email, password: PASSWORD }).expect(401)).body.error.code, 'INVALID_CREDENTIALS');
      assert.equal((await post('/auth/login', { identifier: admin.email, password: PASSWORD }).expect(401)).body.error.code, 'INVALID_CREDENTIALS');
      await post('/auth/admin/login', { identifier: admin.email, password: PASSWORD }).expect(200);
    });

    it('validates the body', async () => {
      await post('/auth/login', { identifier: 'nope', password: 'x' }).expect(400);
      await post('/auth/login', { identifier: 'a@b.co' }).expect(400);
    });
  });

  describe('one-time-code sign-in', () => {
    it('signs in with a mobile OTP and marks the number verified', async () => {
      const user = await makeAccount({ phone: uniquePhone() });
      await post('/auth/otp/send', { destination: user.phone }).expect(202);
      const res = await post('/auth/otp/verify', { purpose: 'LOGIN', destination: user.phone, code: lastOtpFor(user.phone).code }).expect(200);
      assert.equal(res.body.data.user.id, user.id);
      assert.ok((await user.reload()).phoneVerifiedAt);
    });

    it('answers identically for unknown, pending and suspended accounts and sends nothing to them', async () => {
      const pending = await makeAccount({ status: 'PENDING', phone: uniquePhone() });
      const suspended = await makeAccount({ status: 'SUSPENDED', phone: uniquePhone() });
      const real = await makeAccount({ phone: uniquePhone() });
      const answers = [];
      for (const phone of [uniquePhone(), pending.phone, suspended.phone, real.phone]) {
        const res = await post('/auth/otp/send', { destination: phone }).expect(202);
        answers.push(JSON.stringify(res.body.data));
      }
      assert.equal(new Set(answers).size, 1, 'the response is identical for every case');
      assert.equal(lastOtpFor(pending.phone), undefined);
      assert.equal(lastOtpFor(suspended.phone), undefined);
      assert.ok(lastOtpFor(real.phone));
    });

    it('does not let a code be used for another portal', async () => {
      const admin = await makeAccount({ roles: ['SUPER_ADMIN'], phone: uniquePhone() });
      await post('/auth/otp/send', { destination: admin.phone }).expect(202);
      assert.equal(lastOtpFor(admin.phone), undefined, 'staff accounts have no customer OTP sign-in');
      await post('/auth/otp/send', { destination: admin.phone, audience: 'admin' }).expect(400);
    });
  });

  describe('seller sign-up and activation after approval', () => {
    // Phase 6: sign-up needs the seller name, a mobile number, the state and the district; the rest is optional.
    let where;
    before(async () => { where = await masterLocation(); });
    const sellerBody = (extra = {}) => ({ fullName: 'Meena Devi', phone: uniquePhone(), regionId: where.regionId, districtId: where.districtId, email: uniqueEmail('meena'), password: PASSWORD, displayName: 'Meena Weavers', sellerType: 'SHG', ...extra });

    it('creates a draft application with its owner, and lets the applicant sign in to finish it (but not sell)', async () => {
      const body = sellerBody();
      await post('/auth/seller/register', body).expect(202);
      const user = await models.User.findOne({ where: { phone: body.phone } });
      const membership = await models.SellerUser.findOne({ where: { userId: user.id }, include: [{ model: models.Seller, as: 'seller' }] });
      assert.equal(membership.role, 'OWNER');
      assert.equal(membership.seller.status, 'PENDING');
      assert.equal(membership.seller.verificationStatus, 'DRAFT');
      assert.equal(membership.seller.submittedAt, null, 'nothing is submitted until the applicant says so');
      assert.equal(await models.SellerVerificationEvent.count({ where: { sellerId: membership.sellerId } }), 1);

      assert.equal(lastOtpFor(body.email), undefined, 'the code goes to the mobile number');
      const verified = await post('/auth/otp/verify', { purpose: 'REGISTER', destination: body.phone, code: lastOtpFor(body.phone).code, audience: 'seller' }).expect(200);
      assert.equal(verified.body.data.signedIn, true);
      assert.deepEqual(verified.body.data.user.sellers[0].permissions, [], 'no seller permissions before approval');
      const token = verified.body.data.accessToken;
      await request(app).get('/api/v1/seller/application').set(bearer(token)).expect(200);
      assert.equal((await request(app).get('/api/v1/seller/products').set(bearer(token)).expect(403)).body.error.code, 'SELLER_NOT_ACTIVE');
      await post('/auth/seller/login', { identifier: body.phone, password: PASSWORD }).expect(200);
      await post('/auth/login', { identifier: body.phone, password: PASSWORD }).expect(401); // not a customer
      // The unproven sign-up e-mail is only the application contact e-mail (Phase 6 review fix), never a sign-in name.
      assert.equal((await post('/auth/seller/login', { identifier: body.email, password: PASSWORD }).expect(401)).body.error.code, 'INVALID_CREDENTIALS');
    });

    it('rejects another seller-type and a weak password when they are given (both are optional since Phase 6)', async () => {
      await post('/auth/seller/register', sellerBody({ sellerType: 'MEGACORP' })).expect(400);
      await post('/auth/seller/register', sellerBody({ password: 'short' })).expect(400);
      await post('/auth/seller/register', { ...sellerBody(), password: undefined, sellerType: undefined, email: undefined, displayName: undefined }).expect(202);
    });

    it('signs in once the seller is active', async () => {
      const { owner } = await makeSellerWithOwner();
      const res = await post('/auth/seller/login', { identifier: owner.email, password: PASSWORD }).expect(200);
      assert.equal(res.body.data.user.sellers.length, 1);
      assert.equal(res.body.data.user.sellers[0].role, 'OWNER');
      assert.ok(res.body.data.user.sellers[0].permissions.includes('seller_products.manage'));
      await request(app).get('/api/v1/seller/me').set(bearer(res.body.data.accessToken)).expect(200);
    });
  });
});
