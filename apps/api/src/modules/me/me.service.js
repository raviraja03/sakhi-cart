import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { toLimitOffset } from '../../utils/pagination.js';
import { recordAudit } from '../audit/audit.service.js';
import { assertNotThrottled, recordLoginAttempt } from '../auth/loginThrottle.js';
import { MAX_ADDRESSES } from '../auth/policy.js';
import { assertPassword, hashPassword, verifyPassword } from '../auth/passwords.js';
import { loadPrincipal, toPrincipalSummary } from '../auth/principal.js';
import { revokeAllSessions } from '../auth/sessions.service.js';

// ---- Profile --------------------------------------------------------------------------------------------------------
const toProfile = (profile) => ({
  dateOfBirth: profile?.dateOfBirth ?? null,
  gender: profile?.gender ?? null,
  marketingConsent: profile?.marketingConsent ?? false,
  whatsappConsent: profile?.whatsappConsent ?? false,
});

export async function getMe(userId) {
  const principal = await loadPrincipal(userId);
  const profile = await models.CustomerProfile.findByPk(userId);
  return { ...toPrincipalSummary(principal), profile: toProfile(profile) };
}

export async function updateMe(req, changes) {
  const { fullName, preferredLocale, ...profileChanges } = changes;
  const userId = req.auth.userId;
  await sequelize.transaction(async (transaction) => {
    if (fullName !== undefined || preferredLocale !== undefined) {
      await models.User.update({ ...(fullName !== undefined && { fullName }), ...(preferredLocale !== undefined && { preferredLocale }) }, { where: { id: userId }, transaction });
    }
    if (Object.keys(profileChanges).length) {
      if ('marketingConsent' in profileChanges || 'whatsappConsent' in profileChanges) profileChanges.consentUpdatedAt = new Date();
      const [profile] = await models.CustomerProfile.findOrCreate({ where: { userId }, defaults: { userId }, transaction });
      await profile.update(profileChanges, { transaction });
    }
  });
  return getMe(userId);
}

export async function changePassword(req, { currentPassword, newPassword }) {
  const { user } = req.auth;
  if (!user.passwordHash) {
    throw new ApiError(409, 'PASSWORD_NOT_SET', 'This account signs in with one-time codes and has no password to change.');
  }
  // Re-prove knowledge of the current password, with the same brute-force protection as sign-in.
  const throttleKey = `password-change:${user.id}`;
  await assertNotThrottled({ identifier: throttleKey, ip: req.ip });
  if (!(await verifyPassword(currentPassword, user.passwordHash))) {
    await recordLoginAttempt({ identifier: throttleKey, ip: req.ip, succeeded: false });
    throw ApiError.validation({ currentPassword: 'That is not your current password.' });
  }
  const staff = req.auth.audience !== 'customer';
  assertPassword(newPassword, { kind: staff ? 'staff' : 'customer', identifiers: [user.fullName, user.email, user.phone] });
  if (newPassword === currentPassword) throw ApiError.validation({ newPassword: 'Choose a password you have not used just now.' });

  const passwordHash = await hashPassword(newPassword);
  await sequelize.transaction(async (transaction) => {
    await models.User.update({ passwordHash, passwordChangedAt: new Date() }, { where: { id: user.id }, transaction });
    const revoked = await revokeAllSessions(user.id, 'PASSWORD_CHANGED', { exceptSessionId: req.auth.sessionId, transaction });
    await recordAudit(req, { action: 'user.password_change', entityType: 'user', entityId: user.id, after: { otherSessionsRevoked: revoked } }, { transaction });
  });
}

// ---- Sessions -------------------------------------------------------------------------------------------------------
export async function listMySessions(req) {
  const rows = await models.UserSession.findAll({
    where: { userId: req.auth.userId, revokedAt: null },
    order: [['lastUsedAt', 'DESC']],
  });
  const now = new Date();
  return rows
    .filter((s) => s.expiresAt > now && s.absoluteExpiresAt > now)
    .map((s) => ({
      id: s.id,
      audience: s.audience,
      userAgent: s.userAgent,
      ipAddress: s.ipAddress,
      createdAt: s.createdAt,
      lastUsedAt: s.lastUsedAt,
      current: s.id === req.auth.sessionId,
    }));
}

export async function revokeMySession(req, sessionId) {
  // Scoped by userId: another user's session id behaves exactly like one that does not exist.
  const [count] = await models.UserSession.update(
    { revokedAt: new Date(), revokedReason: 'LOGOUT' },
    { where: { id: sessionId, userId: req.auth.userId, revokedAt: null } },
  );
  if (!count) throw ApiError.notFound('Session not found.');
}

// ---- Addresses (always scoped to the authenticated user) ------------------------------------------------------------
const toAddress = (a) => ({
  id: a.id, label: a.label, fullName: a.fullName, phone: a.phone, line1: a.line1, line2: a.line2, landmark: a.landmark,
  city: a.city, state: a.state, pincode: a.pincode, countryCode: a.countryCode, isDefault: a.isDefault,
});

export async function listAddresses(userId) {
  const rows = await models.Address.findAll({ where: { userId }, order: [['isDefault', 'DESC'], ['createdAt', 'DESC']] });
  return rows.map(toAddress);
}

export async function createAddress(userId, input) {
  return sequelize.transaction(async (transaction) => {
    // Lock the user row so two parallel requests cannot both pass the limit or both become the default.
    await models.User.findByPk(userId, { lock: transaction.LOCK.UPDATE, transaction });
    const count = await models.Address.count({ where: { userId }, transaction });
    if (count >= MAX_ADDRESSES) throw ApiError.unprocessable(`You can save up to ${MAX_ADDRESSES} addresses.`);
    const makeDefault = input.isDefault === true || count === 0;
    if (makeDefault) await models.Address.update({ isDefault: false }, { where: { userId, isDefault: true }, transaction });
    const address = await models.Address.create({ ...input, userId, isDefault: makeDefault }, { transaction });
    return toAddress(address);
  });
}

async function ownAddress(userId, id, transaction) {
  const address = await models.Address.findOne({ where: { id, userId }, transaction, lock: transaction?.LOCK.UPDATE });
  if (!address) throw ApiError.notFound('Address not found.');
  return address;
}

export async function updateAddress(userId, id, changes) {
  return sequelize.transaction(async (transaction) => {
    const address = await ownAddress(userId, id, transaction);
    if (changes.isDefault === true) await models.Address.update({ isDefault: false }, { where: { userId, isDefault: true }, transaction });
    if (changes.isDefault === false && address.isDefault) {
      throw ApiError.unprocessable('Choose another address as the default instead.');
    }
    await address.update(changes, { transaction });
    return toAddress(address);
  });
}

export async function deleteAddress(userId, id) {
  await sequelize.transaction(async (transaction) => {
    const address = await ownAddress(userId, id, transaction);
    const wasDefault = address.isDefault;
    await address.destroy({ transaction });
    if (wasDefault) {
      const next = await models.Address.findOne({ where: { userId }, order: [['createdAt', 'DESC']], transaction });
      if (next) await next.update({ isDefault: true }, { transaction });
    }
  });
}

// ---- Orders (read-only; a customer sees only their own) -------------------------------------------------------------
const toOrderSummary = (o) => ({
  id: o.id, orderNumber: o.orderNumber, status: o.status, paymentStatus: o.paymentStatus, paymentMethod: o.paymentMethod,
  currency: o.currency, subtotalMinor: o.subtotalMinor, discountMinor: o.discountMinor, shippingMinor: o.shippingMinor,
  taxMinor: o.taxMinor, totalMinor: o.totalMinor, placedAt: o.placedAt, createdAt: o.createdAt,
});

export async function listMyOrders(userId, query) {
  const { rows, count } = await models.Order.findAndCountAll({
    where: { customerId: userId },
    order: [['createdAt', 'DESC'], ['id', 'ASC']],
    ...toLimitOffset(query),
  });
  return { items: rows.map(toOrderSummary), total: count };
}

export async function getMyOrder(userId, id) {
  // The owner is part of the lookup, so someone else's order id is indistinguishable from a missing one (404, never 403).
  const order = await models.Order.findOne({
    where: { id, customerId: userId },
    include: [
      { model: models.OrderItem, as: 'orderItems' },
      { model: models.OrderAddress, as: 'orderAddresses' },
      { model: models.Shipment, as: 'shipments' },
    ],
  });
  if (!order) throw ApiError.notFound('Order not found.');
  return {
    ...toOrderSummary(order),
    items: order.orderItems.map((i) => ({
      id: i.id, title: i.titleSnapshot, variant: i.variantTitleSnapshot, sku: i.skuSnapshot, unitPriceMinor: i.unitPriceMinor,
      quantity: i.quantity, discountMinor: i.discountMinor, lineTotalMinor: i.lineTotalMinor, status: i.status, sellerId: i.sellerId,
    })),
    addresses: order.orderAddresses.map((a) => ({
      type: a.addressType, fullName: a.fullName, phone: a.phone, line1: a.line1, line2: a.line2, city: a.city, state: a.state, pincode: a.pincode,
    })),
    shipments: order.shipments.map((s) => ({ id: s.id, status: s.status, carrier: s.carrier, trackingNumber: s.trackingNumber, trackingUrl: s.trackingUrl })),
  };
}
