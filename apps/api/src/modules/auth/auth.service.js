import { randomBytes } from 'node:crypto';
import { UniqueConstraintError } from 'sequelize';
import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { recordAudit } from '../audit/audit.service.js';
import { assertNotThrottled, recordLoginAttempt } from './loginThrottle.js';
import { maskDestination, slugify } from './normalize.js';
import { issueOtp, verifyOtp } from './otp.service.js';
import { assertPassword, hashPassword, verifyPassword } from './passwords.js';
import { checkAudience, loadPrincipal, toPrincipalSummary } from './principal.js';
import { createSession } from './sessions.service.js';

const GENERIC_CREDENTIALS = () => new ApiError(401, 'INVALID_CREDENTIALS', 'The details you entered are not correct.');

/** Errors that may be shown once credentials (or a one-time code) have been proven. */
function eligibilityError(reason) {
  switch (reason) {
    case 'USER_PENDING':
      return new ApiError(403, 'ACCOUNT_NOT_VERIFIED', 'Please verify your mobile number or e-mail first.');
    case 'USER_SUSPENDED':
      return new ApiError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended. Please contact support.');
    case 'SELLER_PENDING_APPROVAL':
      return new ApiError(403, 'SELLER_PENDING_APPROVAL', 'Your seller application is still being reviewed. You can sign in once it is approved.');
    case 'SELLER_SUSPENDED':
      return new ApiError(403, 'SELLER_SUSPENDED', 'This seller account is suspended. Please contact support.');
    default:
      return GENERIC_CREDENTIALS();
  }
}

const findUserByIdentifier = (identifier) =>
  models.User.findOne({ where: identifier.type === 'email' ? { email: identifier.value } : { phone: identifier.value } });

async function finishLogin({ principal, audience, ctx, method }) {
  const tokens = await createSession({ userId: principal.user.id, audience, ip: ctx.ip, userAgent: ctx.userAgent });
  await models.User.update({ lastLoginAt: new Date() }, { where: { id: principal.user.id } });
  if (audience !== 'customer') {
    await recordAudit(ctx.req, {
      action: 'auth.login',
      entityType: 'user',
      entityId: principal.user.id,
      actor: { userId: principal.user.id, roles: principal.roles },
      after: { audience, method, sessionId: tokens.session.id },
    });
  }
  return { tokens, user: toPrincipalSummary(principal) };
}

/** Password sign-in for one portal (customer, seller or admin). */
export async function loginWithPassword({ identifier, password, audience }, ctx) {
  await assertNotThrottled({ identifier: identifier.value, ip: ctx.ip });

  const user = await findUserByIdentifier(identifier);
  const passwordOk = await verifyPassword(password, user?.passwordHash); // constant work even when the user is unknown
  if (!user || !passwordOk) {
    await recordLoginAttempt({ identifier: identifier.value, ip: ctx.ip, succeeded: false });
    if (audience === 'admin') {
      await recordAudit(ctx.req, {
        action: 'auth.login_failed',
        entityType: 'user',
        entityId: user?.id ?? null,
        actor: { userId: null, roles: [] },
        after: { audience, known: Boolean(user) },
      });
    }
    throw GENERIC_CREDENTIALS();
  }

  const principal = await loadPrincipal(user.id);
  const eligibility = checkAudience(principal, audience);
  if (!eligibility.ok) {
    // Credentials were right but this portal is not for them: count it like a failure so it cannot be probed.
    if (eligibility.reason === 'NOT_ELIGIBLE') await recordLoginAttempt({ identifier: identifier.value, ip: ctx.ip, succeeded: false });
    throw eligibilityError(eligibility.reason);
  }
  await recordLoginAttempt({ identifier: identifier.value, ip: ctx.ip, succeeded: true });
  return finishLogin({ principal, audience, ctx, method: 'password' });
}

/** Requests a one-time sign-in code. Always answers the same way, whether or not the account exists. */
export async function requestLoginOtp({ destination, audience }, ctx) {
  const user = await findUserByIdentifier(destination);
  let deliver = false;
  if (user) {
    const principal = await loadPrincipal(user.id);
    deliver = checkAudience(principal, audience).ok;
  }
  await issueOtp({ purpose: 'LOGIN', destination, ip: ctx.ip, deliver });
}

/** Verifies a registration or sign-in code and, where allowed, signs the user in. */
export async function verifyOtpAndSignIn({ purpose, destination, code, audience }, ctx) {
  await verifyOtp({ purpose, destination, code });
  const user = await findUserByIdentifier(destination);
  if (!user) throw ApiError.unprocessable('That code is invalid or has expired.');

  if (purpose === 'REGISTER') {
    if (user.status !== 'PENDING') throw ApiError.unprocessable('That code is invalid or has expired.');
    await user.update({ status: 'ACTIVE' });
  }
  const verifiedAtField = destination.type === 'email' ? 'emailVerifiedAt' : 'phoneVerifiedAt';
  if (!user[verifiedAtField]) await user.update({ [verifiedAtField]: new Date() });

  const principal = await loadPrincipal(user.id);
  const eligibility = checkAudience(principal, audience);
  if (!eligibility.ok) {
    if (purpose === 'REGISTER' && eligibility.reason === 'SELLER_PENDING_APPROVAL') {
      return { verified: true, signedIn: false, reason: eligibility.reason };
    }
    throw eligibilityError(eligibility.reason);
  }
  const result = await finishLogin({ principal, audience, ctx, method: 'otp' });
  return { verified: true, signedIn: true, ...result };
}

function pickVerification({ email, phone, verifyVia }) {
  const choice = verifyVia ?? (phone ? 'phone' : 'email');
  const destination = choice === 'phone' ? phone : email;
  if (!destination) {
    throw ApiError.validation({ verifyVia: `Provide a ${choice === 'phone' ? 'mobile number' : 'e-mail address'} to verify.` });
  }
  return { type: choice === 'phone' ? 'phone' : 'email', value: destination };
}

async function findExisting({ email, phone }) {
  const found = new Map();
  if (email) (await models.User.findAll({ where: { email } })).forEach((u) => found.set(u.id, u));
  if (phone) (await models.User.findAll({ where: { phone } })).forEach((u) => found.set(u.id, u));
  return [...found.values()];
}

/**
 * Creates (or refreshes) an unverified account and sends the verification code. The response never says whether the
 * contact was already registered: for an existing verified account nothing changes and nothing is sent.
 */
async function registerAccount({ fullName, email, phone, password, verifyVia, kind, create, canRefresh }, ctx) {
  if (!email && !phone) throw ApiError.validation({ email: 'Provide an e-mail address or a mobile number.' });
  if (password) assertPassword(password, { kind, identifiers: [fullName, email, phone] });
  const destination = pickVerification({ email, phone, verifyVia });

  const existing = await findExisting({ email, phone });
  let proceed = false;
  try {
    await sequelize.transaction(async (transaction) => {
      if (existing.length === 0) {
        await create({ transaction, passwordHash: password ? await hashPassword(password) : null });
        proceed = true;
      } else if (existing.length === 1 && existing[0].status === 'PENDING' && (await canRefresh(existing[0], transaction))) {
        await existing[0].update(
          { fullName, ...(password ? { passwordHash: await hashPassword(password), passwordChangedAt: new Date() } : {}) },
          { transaction },
        );
        proceed = true;
      }
    });
  } catch (error) {
    if (!(error instanceof UniqueConstraintError)) throw error; // lost a race with a parallel registration: same as "exists"
  }
  await issueOtp({ purpose: 'REGISTER', destination, ip: ctx.ip, deliver: proceed });
  return { channel: destination.type === 'email' ? 'EMAIL' : 'SMS', destination: maskDestination(destination) };
}

async function roleId(code, transaction) {
  return (await models.Role.findOne({ where: { code }, transaction, attributes: ['id'] })).id;
}

export function registerCustomer(input, ctx) {
  return registerAccount(
    {
      ...input,
      kind: 'customer',
      create: async ({ transaction, passwordHash }) => {
        const user = await models.User.create(
          { fullName: input.fullName, email: input.email ?? null, phone: input.phone ?? null, passwordHash, passwordChangedAt: passwordHash ? new Date() : null, status: 'PENDING' },
          { transaction },
        );
        await models.CustomerProfile.create({ userId: user.id }, { transaction });
        await models.UserRole.create({ userId: user.id, roleId: await roleId('CUSTOMER', transaction) }, { transaction });
      },
      canRefresh: async (user, transaction) =>
        Boolean(await models.UserRole.findOne({ where: { userId: user.id, roleId: await roleId('CUSTOMER', transaction) }, transaction })),
    },
    ctx,
  );
}

export function registerSeller(input, ctx) {
  return registerAccount(
    {
      ...input,
      kind: 'customer',
      create: async ({ transaction, passwordHash }) => {
        const now = new Date();
        const user = await models.User.create(
          { fullName: input.fullName, email: input.email ?? null, phone: input.phone ?? null, passwordHash, passwordChangedAt: now, status: 'PENDING' },
          { transaction },
        );
        const seller = await models.Seller.create(
          {
            displayName: input.displayName,
            slug: `${slugify(input.displayName)}-${randomBytes(3).toString('hex')}`,
            sellerType: input.sellerType,
            contactEmail: input.email ?? null,
            contactPhone: input.phone ?? null,
            verificationStatus: 'SUBMITTED',
            status: 'PENDING',
            submittedAt: now,
          },
          { transaction },
        );
        await models.SellerUser.create({ sellerId: seller.id, userId: user.id, role: 'OWNER' }, { transaction });
        await models.UserRole.create({ userId: user.id, roleId: await roleId('SELLER_OWNER', transaction) }, { transaction });
        await models.SellerVerificationEvent.create(
          { sellerId: seller.id, fromStatus: null, toStatus: 'SUBMITTED', note: 'Application submitted', actorUserId: user.id },
          { transaction },
        );
      },
      canRefresh: async (user, transaction) =>
        Boolean(await models.UserRole.findOne({ where: { userId: user.id, roleId: await roleId('SELLER_OWNER', transaction) }, transaction })),
    },
    ctx,
  );
}
