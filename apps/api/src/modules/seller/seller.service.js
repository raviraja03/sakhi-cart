import { UniqueConstraintError } from 'sequelize';
import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { recordAudit } from '../audit/audit.service.js';
import { revokeAllSessions } from '../auth/sessions.service.js';

// Every function below takes `sellerId` from req.seller (derived from the token by requireSeller) and puts it in the
// WHERE clause of every query. Lookups by id therefore return "not found" for another seller's records.

export async function getSellerProfile(sellerId, membership) {
  const seller = await models.Seller.findByPk(sellerId);
  return {
    id: seller.id, displayName: seller.displayName, slug: seller.slug, sellerType: seller.sellerType,
    status: seller.status, verificationStatus: seller.verificationStatus, city: seller.city, state: seller.state,
    myRole: membership.role, myPermissions: membership.permissions,
  };
}

// ---- Staff ----------------------------------------------------------------------------------------------------------
const toStaff = (m) => ({
  userId: m.userId, fullName: m.user?.fullName, email: m.user?.email, phone: m.user?.phone,
  role: m.role, permissions: m.permissions, isActive: m.isActive, createdAt: m.createdAt,
});

export async function listStaff(sellerId) {
  const rows = await models.SellerUser.findAll({ where: { sellerId }, include: [{ model: models.User, as: 'user' }], order: [['createdAt', 'ASC']] });
  return rows.map(toStaff);
}

export async function createStaff(req, input) {
  const sellerId = req.seller.id;
  try {
    return await sequelize.transaction(async (transaction) => {
      const role = await models.Role.findOne({ where: { code: 'SELLER_STAFF' }, transaction });
      const user = await models.User.create(
        { fullName: input.fullName, email: input.email ?? null, phone: input.phone ?? null, status: 'ACTIVE' },
        { transaction },
      );
      await models.UserRole.create({ userId: user.id, roleId: role.id, grantedBy: req.auth.userId }, { transaction });
      const membership = await models.SellerUser.create(
        { sellerId, userId: user.id, role: 'STAFF', permissions: input.permissions }, { transaction },
      );
      await recordAudit(req, { action: 'seller.staff_create', entityType: 'seller_user', entityId: membership.id, after: { sellerId, userId: user.id, permissions: input.permissions } }, { transaction });
      membership.user = user;
      return toStaff(membership);
    });
  } catch (error) {
    if (error instanceof UniqueConstraintError) throw ApiError.conflict('That e-mail address or mobile number is already registered.');
    throw error;
  }
}

export async function updateStaff(req, userId, changes) {
  const sellerId = req.seller.id;
  return sequelize.transaction(async (transaction) => {
    // Scoped by seller AND restricted to STAFF: a seller can never edit another seller's people, or its own owner.
    const membership = await models.SellerUser.findOne({
      where: { sellerId, userId, role: 'STAFF' }, include: [{ model: models.User, as: 'user' }], transaction, lock: { level: transaction.LOCK.UPDATE, of: models.SellerUser },
    });
    if (!membership) throw ApiError.notFound('Staff member not found.');
    const before = { permissions: membership.permissions, isActive: membership.isActive };
    await membership.update(changes, { transaction });
    if (changes.isActive === false) await revokeAllSessions(userId, 'ADMIN', { audiences: ['seller'], transaction });
    await recordAudit(req, { action: 'seller.staff_update', entityType: 'seller_user', entityId: membership.id, before, after: changes }, { transaction });
    return toStaff(membership);
  });
}

// Orders, shipping, returns, earnings, reports and store images: fulfilment, returns, earnings, reports and store services.
