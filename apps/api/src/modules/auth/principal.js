import { models, sequelize } from '../../db/models/index.js';

const SELLER_PERMISSION = /^seller_/;

/**
 * Everything the server needs to authorise a user, read fresh from the database on every request so that role
 * changes, suspensions and seller deactivation take effect immediately (nothing authoritative is trusted from the JWT).
 *
 * `permissions` are PLATFORM permissions only. Seller permissions exist only inside a seller membership, so a route
 * that forgets to scope by seller cannot be passed by a seller user holding a "seller_*" permission.
 */
export async function loadPrincipal(userId, { transaction } = {}) {
  const user = await models.User.findByPk(userId, { transaction });
  if (!user) return null;

  const [roleRows] = await sequelize.query(
    `SELECT r.code AS role, r.scope, p.code AS permission
       FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
       LEFT JOIN role_permissions rp ON rp.role_id = r.id
       LEFT JOIN permissions p ON p.id = rp.permission_id
      WHERE ur.user_id = :userId`,
    { replacements: { userId }, transaction },
  );
  const roles = new Set();
  const scopes = new Set();
  const platformPermissions = new Set();
  const sellerPermissionsByRole = new Map();
  for (const row of roleRows) {
    roles.add(row.role);
    scopes.add(row.scope);
    if (!row.permission) continue;
    if (SELLER_PERMISSION.test(row.permission)) {
      sellerPermissionsByRole.set(row.role, new Set([...(sellerPermissionsByRole.get(row.role) ?? []), row.permission]));
    } else {
      platformPermissions.add(row.permission);
    }
  }

  const [memberRows] = await sequelize.query(
    `SELECT su.seller_id, su.role, su.permissions, s.status, s.verification_status, s.display_name
       FROM seller_users su JOIN sellers s ON s.id = su.seller_id
      WHERE su.user_id = :userId AND su.is_active`,
    { replacements: { userId }, transaction },
  );
  const memberships = memberRows.map((m) => {
    const granted =
      m.role === 'OWNER'
        ? [...(sellerPermissionsByRole.get('SELLER_OWNER') ?? [])]
        : (m.permissions ?? []).filter((p) => sellerPermissionsByRole.get('SELLER_STAFF')?.has(p));
    return {
      sellerId: m.seller_id,
      role: m.role,
      sellerStatus: m.status,
      verificationStatus: m.verification_status,
      displayName: m.display_name,
      // Seller permissions switch on only when the seller is ACTIVE (approved). Until then the account can see its application.
      permissions: m.status === 'ACTIVE' ? granted : [],
    };
  });

  return {
    user,
    roles: [...roles],
    scopes: [...scopes],
    permissions: [...platformPermissions],
    memberships,
  };
}

/**
 * Can this principal use the given portal? Returns { ok: true } or { ok: false, reason }.
 * Reasons other than NOT_ELIGIBLE are only shown to someone who has already proved their credentials.
 */
export function checkAudience(principal, audience) {
  if (principal.user.status !== 'ACTIVE') return { ok: false, reason: `USER_${principal.user.status}` };
  if (audience === 'customer') {
    return principal.roles.includes('CUSTOMER') ? { ok: true } : { ok: false, reason: 'NOT_ELIGIBLE' };
  }
  if (audience === 'admin') {
    return principal.scopes.includes('PLATFORM') ? { ok: true } : { ok: false, reason: 'NOT_ELIGIBLE' };
  }
  if (audience === 'seller') {
    const sellerRole = principal.roles.some((r) => r === 'SELLER_OWNER' || r === 'SELLER_STAFF');
    if (!sellerRole || !principal.memberships.length) return { ok: false, reason: 'NOT_ELIGIBLE' };
    // Applicants and suspended sellers may sign in to see their application status. Business routes still need an ACTIVE seller.
    if (principal.memberships.some((m) => m.sellerStatus !== 'CLOSED')) return { ok: true };
    return { ok: false, reason: 'SELLER_CLOSED' };
  }
  return { ok: false, reason: 'NOT_ELIGIBLE' };
}

export function toPrincipalSummary(principal) {
  const { user } = principal;
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    phone: user.phone,
    emailVerified: Boolean(user.emailVerifiedAt),
    phoneVerified: Boolean(user.phoneVerifiedAt),
    preferredLocale: user.preferredLocale,
    hasPassword: Boolean(user.passwordHash),
    roles: principal.roles,
    permissions: principal.permissions,
    sellers: principal.memberships.map((m) => ({
      sellerId: m.sellerId,
      displayName: m.displayName,
      role: m.role,
      status: m.sellerStatus,
      permissions: m.permissions,
    })),
  };
}
