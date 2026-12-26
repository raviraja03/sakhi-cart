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
import { notify } from '../notifications/notify.service.js';
import { sellerLocation } from '../onboarding/location.js';

const GENERIC_CREDENTIALS = () => new ApiError(401, 'INVALID_CREDENTIALS', 'The details you entered are not correct.');

/** Errors that may be shown once credentials (or a one-time code) have been proven. */
function eligibilityError(reason) {
  switch (reason) {
    case 'USER_PENDING':
      return new ApiError(403, 'ACCOUNT_NOT_VERIFIED', 'Please verify your mobile number or e-mail first.');
    case 'USER_SUSPENDED':
      return new ApiError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended. Please contact support.');
    case 'SELLER_CLOSED':
      return new ApiError(403, 'SELLER_CLOSED', 'This seller account has been closed. Please contact support.');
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

  const activated = purpose === 'REGISTER';
  if (activated) {
    if (user.status !== 'PENDING') throw ApiError.unprocessable('That code is invalid or has expired.');
    await user.update({ status: 'ACTIVE' });
  }
  const verifiedAtField = destination.type === 'email' ? 'emailVerifiedAt' : 'phoneVerifiedAt';
  if (!user[verifiedAtField]) await user.update({ [verifiedAtField]: new Date() });

  const principal = await loadPrincipal(user.id);
  // A customer's welcome message. Sellers hear about their application instead.
  if (activated && principal.roles.includes('CUSTOMER')) await notify('account.registered', { userId: user.id });
  const eligibility = checkAudience(principal, audience);
  if (!eligibility.ok) {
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
async function registerAccount({ fullName, email, phone, password, verifyVia, kind, create, canRefresh, onRefresh, identifiers = [] }, ctx) {
  if (!email && !phone) throw ApiError.validation({ email: 'Provide an e-mail address or a mobile number.' });
  if (password) assertPassword(password, { kind, identifiers: [fullName, email, phone, ...identifiers].filter(Boolean) });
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
        if (onRefresh) await onRefresh(existing[0], transaction);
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

/**
 * Seller sign-up (client feedback, Phase 6): the seller name, a mobile number, the state and the district are required;
 * the code goes to the mobile number. The group or enterprise name starts as the seller name and the seller type may be
 * empty: both, and everything else the application needs, are completed on the application page before it can be
 * submitted. Nothing here makes a seller approved or active (DRAFT / PENDING, no seller permissions).
 */
export async function registerSeller(input, ctx) {
  const location = await sellerLocation(input); // checked first: a wrong state or district is a plain validation error
  const displayName = input.displayName ?? input.fullName;
  // The account is identified and verified by the mobile number only. An e-mail typed at sign-up is never proven (no
  // code goes to it), so it is NOT made the account's sign-in e-mail: it is kept only as the application's contact
  // e-mail (free text the seller can also type on the application page). This way nobody can occupy someone else's
  // e-mail address, an old unverified account holding that e-mail is never matched, refreshed or merged, and the answer
  // is the same whether or not the e-mail is already in use (client feedback, Phase 6 review fix).
  const contactEmail = input.email ?? null;
  return registerAccount(
    {
      fullName: input.fullName,
      phone: input.phone,
      password: input.password,
      identifiers: [contactEmail],
      verifyVia: 'phone',
      kind: 'customer',
      create: async ({ transaction, passwordHash }) => {
        const now = new Date();
        const user = await models.User.create(
          { fullName: input.fullName, email: null, phone: input.phone, passwordHash, passwordChangedAt: passwordHash ? now : null, status: 'PENDING' },
          { transaction },
        );
        const seller = await models.Seller.create(
          {
            displayName,
            slug: `${slugify(displayName)}-${randomBytes(3).toString('hex')}`,
            sellerType: input.sellerType ?? null,
            contactEmail,
            contactPhone: input.phone,
            contactPerson: input.fullName,
            ...location,
            verificationStatus: 'DRAFT',
            status: 'PENDING',
          },
          { transaction },
        );
        await models.SellerUser.create({ sellerId: seller.id, userId: user.id, role: 'OWNER' }, { transaction });
        await models.UserRole.create({ userId: user.id, roleId: await roleId('SELLER_OWNER', transaction) }, { transaction });
        await models.SellerVerificationEvent.create(
          { sellerId: seller.id, fromStatus: null, toStatus: 'DRAFT', note: 'Application started', actorUserId: user.id },
          { transaction },
        );
      },
      canRefresh: async (user, transaction) =>
        Boolean(await models.UserRole.findOne({ where: { userId: user.id, roleId: await roleId('SELLER_OWNER', transaction) }, transaction })),
      // Signing up again with the same mobile number before verifying it: the latest details replace the unverified
      // draft's (still DRAFT / PENDING). Only an account found by that mobile number is ever refreshed.
      onRefresh: async (user, transaction) => {
        const membership = await models.SellerUser.findOne({ where: { userId: user.id, role: 'OWNER' }, transaction });
        const seller = membership && await models.Seller.findOne({ where: { id: membership.sellerId, verificationStatus: 'DRAFT', status: 'PENDING' }, transaction });
        if (!seller) return;
        await seller.update({
          displayName, contactPerson: input.fullName, ...location,
          ...(input.sellerType && { sellerType: input.sellerType }),
          ...(input.email && { contactEmail: input.email }),
        }, { transaction });
      },
    },
    ctx,
  );
}
