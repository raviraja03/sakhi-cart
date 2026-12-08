import { Op } from 'sequelize';
import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { toLimitOffset } from '../../utils/pagination.js';
import { recordAudit } from '../audit/audit.service.js';
import { assertPassword, hashPassword } from '../auth/passwords.js';
import { revokeAllSessions } from '../auth/sessions.service.js';

const escapeLike = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

// ---- Users ----------------------------------------------------------------------------------------------------------
async function rolesOf(userIds) {
  if (!userIds.length) return new Map();
  const rows = await models.UserRole.findAll({ where: { userId: userIds }, include: [{ model: models.Role, as: 'role', attributes: ['code'] }] });
  const map = new Map();
  for (const r of rows) map.set(r.userId, [...(map.get(r.userId) ?? []), r.role.code]);
  return map;
}

const toUser = (u, roles = []) => ({
  id: u.id, fullName: u.fullName, email: u.email, phone: u.phone, status: u.status, roles,
  emailVerified: Boolean(u.emailVerifiedAt), phoneVerified: Boolean(u.phoneVerifiedAt), mfaEnabled: u.mfaEnabled,
  lastLoginAt: u.lastLoginAt, createdAt: u.createdAt,
});

export async function listUsers(query) {
  const where = {};
  if (query.status) where.status = query.status;
  if (query.q) {
    const like = `%${escapeLike(query.q)}%`;
    where[Op.or] = [{ fullName: { [Op.iLike]: like } }, { email: { [Op.iLike]: like } }, { phone: { [Op.like]: like } }];
  }
  const include = query.role ? [{ model: models.Role, as: 'roles', where: { code: query.role }, attributes: [], through: { attributes: [] } }] : [];
  const { rows, count } = await models.User.findAndCountAll({ where, include, distinct: true, order: [['createdAt', 'DESC'], ['id', 'ASC']], ...toLimitOffset(query) });
  const roles = await rolesOf(rows.map((u) => u.id));
  return { items: rows.map((u) => toUser(u, roles.get(u.id))), total: count };
}

async function getUserOr404(id, options = {}) {
  const user = await models.User.findByPk(id, options);
  if (!user) throw ApiError.notFound('User not found.');
  return user;
}

export async function getUser(id) {
  const user = await getUserOr404(id);
  return toUser(user, (await rolesOf([id])).get(id));
}

/** Roles an administrator may assign here: platform roles only. Customer and seller roles come from sign-up flows. */
async function resolvePlatformRoles(req, codes, transaction) {
  const unique = [...new Set(codes)];
  const roles = await models.Role.findAll({ where: { code: unique }, transaction });
  if (roles.length !== unique.length) throw ApiError.validation({ roles: 'One or more roles do not exist.' });
  if (roles.some((r) => r.scope !== 'PLATFORM')) throw ApiError.validation({ roles: 'Only platform roles can be assigned here.' });
  if (unique.includes('SUPER_ADMIN') && !req.auth.roles.includes('SUPER_ADMIN')) {
    throw ApiError.forbidden('Only a super admin can grant the super admin role.');
  }
  return roles;
}

async function superAdminCount(transaction, excludingUserId) {
  const role = await models.Role.findOne({ where: { code: 'SUPER_ADMIN' }, transaction });
  return models.UserRole.count({
    where: { roleId: role.id, ...(excludingUserId && { userId: { [Op.ne]: excludingUserId } }) },
    include: [{ model: models.User, as: 'user', where: { status: 'ACTIVE' }, attributes: [] }],
    transaction,
  });
}

export async function createUser(req, input) {
  assertPassword(input.password, { kind: 'staff', identifiers: [input.fullName, input.email, input.phone] });
  const passwordHash = await hashPassword(input.password);
  return sequelize.transaction(async (transaction) => {
    const roles = await resolvePlatformRoles(req, input.roles, transaction);
    const user = await models.User.create(
      { fullName: input.fullName, email: input.email, phone: input.phone ?? null, passwordHash, passwordChangedAt: new Date(), status: 'ACTIVE', emailVerifiedAt: new Date() },
      { transaction },
    );
    await models.UserRole.bulkCreate(roles.map((r) => ({ userId: user.id, roleId: r.id, grantedBy: req.auth.userId })), { transaction });
    await recordAudit(req, { action: 'admin.user_create', entityType: 'user', entityId: user.id, after: { email: user.email, roles: input.roles } }, { transaction });
    return toUser(user, input.roles);
  });
}

export async function updateUser(req, id, changes) {
  if (id === req.auth.userId) throw ApiError.forbidden('You cannot change your own account here.');
  return sequelize.transaction(async (transaction) => {
    const user = await getUserOr404(id, { transaction, lock: transaction.LOCK.UPDATE });
    const targetRoles = (await rolesOf([id])).get(id) ?? [];
    if (targetRoles.includes('SUPER_ADMIN') && !req.auth.roles.includes('SUPER_ADMIN')) throw ApiError.forbidden();
    if (changes.status === 'SUSPENDED' && targetRoles.includes('SUPER_ADMIN') && (await superAdminCount(transaction, id)) === 0) {
      throw ApiError.conflict('The last active super admin cannot be suspended.');
    }
    const before = { fullName: user.fullName, status: user.status };
    await user.update(changes, { transaction });
    if (changes.status === 'SUSPENDED') await revokeAllSessions(id, 'USER_SUSPENDED', { transaction });
    await recordAudit(req, { action: changes.status ? `admin.user_${changes.status.toLowerCase()}` : 'admin.user_update', entityType: 'user', entityId: id, before, after: changes }, { transaction });
    return toUser(user, targetRoles);
  });
}

export async function setUserRoles(req, id, codes) {
  if (id === req.auth.userId) throw ApiError.forbidden('You cannot change your own roles.');
  return sequelize.transaction(async (transaction) => {
    const user = await getUserOr404(id, { transaction, lock: transaction.LOCK.UPDATE });
    const wanted = await resolvePlatformRoles(req, codes, transaction);
    const current = await models.UserRole.findAll({ where: { userId: id }, include: [{ model: models.Role, as: 'role' }], transaction });
    const currentPlatform = current.filter((c) => c.role.scope === 'PLATFORM');
    const hadSuper = currentPlatform.some((c) => c.role.code === 'SUPER_ADMIN');
    if (hadSuper && !req.auth.roles.includes('SUPER_ADMIN')) throw ApiError.forbidden();
    if (hadSuper && !codes.includes('SUPER_ADMIN') && (await superAdminCount(transaction, id)) === 0) {
      throw ApiError.conflict('The last super admin cannot lose that role.');
    }
    const before = currentPlatform.map((c) => c.role.code);
    // Replace the platform roles; the user's customer / seller roles are untouched.
    await models.UserRole.destroy({ where: { userId: id, roleId: currentPlatform.map((c) => c.roleId) }, transaction });
    await models.UserRole.bulkCreate(wanted.map((r) => ({ userId: id, roleId: r.id, grantedBy: req.auth.userId })), { transaction });
    // Force a fresh sign-in on the admin portal so no session outlives the permissions it was issued under.
    await revokeAllSessions(id, 'ADMIN', { audiences: ['admin'], transaction });
    await recordAudit(req, { action: 'admin.user_roles_set', entityType: 'user', entityId: id, before: { roles: before }, after: { roles: codes } }, { transaction });
    return toUser(user, [...current.filter((c) => c.role.scope !== 'PLATFORM').map((c) => c.role.code), ...codes]);
  });
}

export async function revokeUserSessions(req, id) {
  await getUserOr404(id);
  const count = await revokeAllSessions(id, 'ADMIN');
  await recordAudit(req, { action: 'admin.user_sessions_revoked', entityType: 'user', entityId: id, after: { sessionsRevoked: count } });
  return { sessionsRevoked: count };
}

export async function listRoles() {
  const roles = await models.Role.findAll({ include: [{ model: models.Permission, as: 'permissions', attributes: ['code'], through: { attributes: [] } }], order: [['code', 'ASC']] });
  return roles.map((r) => ({ code: r.code, name: r.name, scope: r.scope, description: r.description, permissions: r.permissions.map((p) => p.code).sort() }));
}

// ---- Sellers --------------------------------------------------------------------------------------------------------
const toSeller = (s) => ({
  id: s.id, displayName: s.displayName, slug: s.slug, sellerType: s.sellerType, status: s.status,
  verificationStatus: s.verificationStatus, city: s.city, state: s.state, submittedAt: s.submittedAt, approvedAt: s.approvedAt,
});

export async function listSellers(query) {
  const where = {};
  if (query.status) where.status = query.status;
  if (query.verificationStatus) where.verificationStatus = query.verificationStatus;
  if (query.q) where.displayName = { [Op.iLike]: `%${escapeLike(query.q)}%` };
  const { rows, count } = await models.Seller.findAndCountAll({ where, order: [['createdAt', 'DESC'], ['id', 'ASC']], ...toLimitOffset(query) });
  return { items: rows.map(toSeller), total: count };
}

export async function getSeller(id) {
  const seller = await models.Seller.findByPk(id, {
    include: [{ model: models.SellerUser, as: 'sellerUsers', include: [{ model: models.User, as: 'user', attributes: ['id', 'fullName', 'email', 'phone', 'status'] }] }],
  });
  if (!seller) throw ApiError.notFound('Seller not found.');
  const events = await models.SellerVerificationEvent.findAll({ where: { sellerId: id }, order: [['createdAt', 'ASC']] });
  return {
    ...toSeller(seller),
    members: seller.sellerUsers.map((m) => ({ userId: m.userId, role: m.role, isActive: m.isActive, fullName: m.user.fullName, email: m.user.email, phone: m.user.phone })),
    verificationHistory: events.map((e) => ({ from: e.fromStatus, to: e.toStatus, note: e.note, at: e.createdAt })),
  };
}

async function transition(req, id, { action, allowedFrom, apply, note, event, revokeSellerSessions }) {
  return sequelize.transaction(async (transaction) => {
    const seller = await models.Seller.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!seller) throw ApiError.notFound('Seller not found.');
    if (!allowedFrom(seller)) throw ApiError.conflict(`This seller cannot be ${action} from its current state (${seller.status} / ${seller.verificationStatus}).`);
    const before = { status: seller.status, verificationStatus: seller.verificationStatus };
    await seller.update(apply(seller), { transaction });
    if (event) {
      await models.SellerVerificationEvent.create(
        { sellerId: id, fromStatus: before.verificationStatus, toStatus: seller.verificationStatus, note: note ?? null, actorUserId: req.auth.userId },
        { transaction },
      );
    }
    if (revokeSellerSessions) {
      const members = await models.SellerUser.findAll({ where: { sellerId: id }, attributes: ['userId'], transaction });
      for (const m of members) await revokeAllSessions(m.userId, 'ADMIN', { audiences: ['seller'], transaction });
    }
    await recordAudit(req, { action: `seller.${action}`, entityType: 'seller', entityId: id, before, after: { status: seller.status, verificationStatus: seller.verificationStatus, note } }, { transaction });
    return toSeller(seller);
  });
}

export const approveSeller = (req, id, note) =>
  transition(req, id, {
    action: 'approve', note, event: true,
    allowedFrom: (s) => ['SUBMITTED', 'MORE_INFO_REQUIRED', 'REJECTED'].includes(s.verificationStatus),
    // Activation after approval: the seller can now sign in to the seller portal and list products.
    apply: () => ({ verificationStatus: 'APPROVED', status: 'ACTIVE', approvedAt: new Date(), approvedBy: req.auth.userId }),
  });

export const rejectSeller = (req, id, note) =>
  transition(req, id, {
    action: 'reject', note, event: true,
    allowedFrom: (s) => ['SUBMITTED', 'MORE_INFO_REQUIRED'].includes(s.verificationStatus),
    apply: () => ({ verificationStatus: 'REJECTED', status: 'PENDING' }),
  });

export const suspendSeller = (req, id, note) =>
  transition(req, id, {
    action: 'suspend', note, revokeSellerSessions: true,
    allowedFrom: (s) => s.status === 'ACTIVE',
    apply: () => ({ status: 'SUSPENDED' }),
  });

export const reinstateSeller = (req, id, note) =>
  transition(req, id, {
    action: 'reinstate', note,
    allowedFrom: (s) => s.status === 'SUSPENDED' && s.verificationStatus === 'APPROVED',
    apply: () => ({ status: 'ACTIVE' }),
  });

// ---- Audit log ------------------------------------------------------------------------------------------------------
export async function listAuditLogs(query) {
  const where = {
    ...(query.action && { action: query.action }),
    ...(query.entityType && { entityType: query.entityType }),
    ...(query.entityId && { entityId: query.entityId }),
    ...(query.actorUserId && { actorUserId: query.actorUserId }),
  };
  const { rows, count } = await models.AuditLog.findAndCountAll({ where, order: [['createdAt', 'DESC'], ['id', 'ASC']], ...toLimitOffset(query) });
  return {
    items: rows.map((a) => ({
      id: a.id, at: a.createdAt, actorUserId: a.actorUserId, actorRoles: a.actorRoles, action: a.action, entityType: a.entityType,
      entityId: a.entityId, before: a.beforeData, after: a.afterData, requestId: a.requestId, ipAddress: a.ipAddress,
    })),
    total: count,
  };
}

