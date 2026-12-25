import { Op, QueryTypes } from 'sequelize';
import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { toLimitOffset } from '../../utils/pagination.js';
import { recordAudit } from '../audit/audit.service.js';
import { revokeAllSessions } from '../auth/sessions.service.js';
import { buildApplicationView } from './application.view.js';
import { openDocument } from './application.service.js';
import { REVIEW_TRANSITIONS, applicationStatus, completion, requiredDocuments } from './rules.js';
import { notify } from '../notifications/notify.service.js';

const escapeLike = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

const toListItem = (s) => ({
  id: s.id, displayName: s.displayName, slug: s.slug, sellerType: s.sellerType, contactPerson: s.contactPerson,
  city: s.city, district: s.district, state: s.state, applicationStatus: applicationStatus(s), status: s.status,
  verificationStatus: s.verificationStatus, submittedAt: s.submittedAt, reviewedAt: s.reviewedAt, approvedAt: s.approvedAt,
});

export async function listApplications(query) {
  const where = {};
  if (query.applicationStatus === 'SUSPENDED') where.status = 'SUSPENDED';
  else if (query.applicationStatus) Object.assign(where, { verificationStatus: query.applicationStatus, status: { [Op.ne]: 'SUSPENDED' } });
  else where.verificationStatus = { [Op.ne]: 'DRAFT' }; // drafts are private to the applicant until they submit
  if (query.sellerType) where.sellerType = query.sellerType;
  if (query.state) where.state = query.state;
  if (query.q) {
    const like = `%${escapeLike(query.q)}%`;
    where[Op.and] = [{ [Op.or]: [{ displayName: { [Op.iLike]: like } }, { contactPerson: { [Op.iLike]: like } }, { district: { [Op.iLike]: like } }] }];
  }
  // Oldest submission first: the review queue is first come, first served.
  const { rows, count } = await models.Seller.findAndCountAll({
    where, order: [['submittedAt', 'ASC NULLS LAST'], ['createdAt', 'DESC'], ['id', 'ASC']], ...toLimitOffset(query),
  });
  return { items: rows.map(toListItem), total: count };
}

/**
 * The storefront district of a seller (Phase 4): the linked district, the free text the seller typed, and the districts
 * of the seller's state an administrator may choose from. The state is the seller's region when set, otherwise the
 * state name they chose.
 */
async function districtLink(id) {
  const [seller] = await sequelize.query(
    `SELECT s.district_id, s.district_source, d.slug, d.name, d.name_hi, dr.slug AS state_slug, dr.name AS state_name,
            coalesce(s.region_id, (SELECT r.id FROM regions r WHERE lower(r.name) = lower(btrim(s.state)) LIMIT 1)) AS state_region_id
       FROM sellers s LEFT JOIN districts d ON d.id = s.district_id LEFT JOIN regions dr ON dr.id = d.region_id
      WHERE s.id = :id`,
    { replacements: { id }, type: QueryTypes.SELECT },
  );
  const options = seller?.state_region_id
    ? await sequelize.query('SELECT id, name, name_hi FROM districts WHERE region_id = :region AND is_active ORDER BY sort_order, name', { replacements: { region: seller.state_region_id }, type: QueryTypes.SELECT })
    : [];
  return {
    source: seller?.district_source ?? null, // 'AUTO' (matched from the seller's text), 'ADMIN' (set here) or null
    linked: seller?.district_id ? { id: seller.district_id, slug: seller.slug, name: seller.name, nameHi: seller.name_hi, state: { slug: seller.state_slug, name: seller.state_name } } : null,
    options: options.map((d) => ({ id: d.id, name: d.name, nameHi: d.name_hi })),
  };
}

export async function getApplicationForAdmin(id) {
  const view = await buildApplicationView(id, { admin: true });
  const district = await districtLink(id);
  const members = await models.SellerUser.findAll({
    where: { sellerId: id },
    include: [{ model: models.User, as: 'user', attributes: ['id', 'fullName', 'email', 'phone', 'status'] }],
  });
  return {
    ...view,
    district,
    members: members.map((m) => ({ userId: m.userId, role: m.role, isActive: m.isActive, fullName: m.user.fullName, email: m.user.email, phone: m.user.phone, userStatus: m.user.status })),
  };
}

async function locked(id, transaction) {
  const seller = await models.Seller.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!seller) throw ApiError.notFound('Application not found.');
  return seller;
}

const invalidState = (action, seller) =>
  new ApiError(409, 'INVALID_STATE', `This application cannot be ${action} from its current state (${applicationStatus(seller)}).`);

async function recordStatusEvent(req, seller, from, to, note, transaction, extra = {}) {
  await models.SellerVerificationEvent.create(
    { sellerId: seller.id, kind: 'STATUS', fromStatus: from, toStatus: to, note: note ?? null, actorUserId: req.auth.userId, ...extra },
    { transaction },
  );
}

/** A reviewer picks the application up. Approval is only possible from UNDER_REVIEW, so a person always opens it first. */
export async function startReview(req, id) {
  await sequelize.transaction(async (transaction) => {
    const seller = await locked(id, transaction);
    const rule = REVIEW_TRANSITIONS.startReview;
    if (seller.status !== 'PENDING' || !rule.from.includes(seller.verificationStatus)) throw invalidState('taken for review', seller);
    const from = seller.verificationStatus;
    await seller.update({ verificationStatus: rule.to, reviewStartedAt: new Date(), reviewedBy: req.auth.userId }, { transaction });
    await recordStatusEvent(req, seller, from, rule.to, 'Review started', transaction);
    await recordAudit(req, { action: 'seller_application.start_review', entityType: 'seller', entityId: id, before: { verificationStatus: from }, after: { verificationStatus: rule.to } }, { transaction });
  });
  return getApplicationForAdmin(id);
}

export async function requestInformation(req, id, note) {
  await sequelize.transaction(async (transaction) => {
    const seller = await locked(id, transaction);
    const rule = REVIEW_TRANSITIONS.requestInfo;
    if (seller.status !== 'PENDING' || !rule.from.includes(seller.verificationStatus)) throw invalidState('sent back for more information', seller);
    const from = seller.verificationStatus;
    await seller.update({ verificationStatus: rule.to, statusReason: note, reviewedBy: req.auth.userId, reviewedAt: new Date() }, { transaction });
    await recordStatusEvent(req, seller, from, rule.to, note, transaction);
    await recordAudit(req, { action: 'seller_application.request_info', entityType: 'seller', entityId: id, before: { verificationStatus: from }, after: { verificationStatus: rule.to, note } }, { transaction });
    await notify('seller.information_requested', { sellerId: id, note, key: seller.reviewedAt.toISOString() }, transaction);
  });
  return getApplicationForAdmin(id);
}

export async function rejectApplication(req, id, note) {
  await sequelize.transaction(async (transaction) => {
    const seller = await locked(id, transaction);
    const rule = REVIEW_TRANSITIONS.reject;
    if (seller.status !== 'PENDING' || !rule.from.includes(seller.verificationStatus)) throw invalidState('rejected', seller);
    const from = seller.verificationStatus;
    await seller.update({ verificationStatus: rule.to, statusReason: note, reviewedBy: req.auth.userId, reviewedAt: new Date() }, { transaction });
    await recordStatusEvent(req, seller, from, rule.to, note, transaction);
    await recordAudit(req, { action: 'seller_application.reject', entityType: 'seller', entityId: id, before: { verificationStatus: from }, after: { verificationStatus: rule.to, reason: note } }, { transaction });
    await notify('seller.rejected', { sellerId: id, reason: note, key: seller.reviewedAt.toISOString() }, transaction);
  });
  return getApplicationForAdmin(id);
}

/**
 * Approval is always an explicit human decision. It requires the application to be UNDER_REVIEW, the profile to be
 * complete, and every document the seller type needs to be uploaded AND approved. It then activates the seller, which is
 * what switches on the owner's seller-portal permissions (they are derived from an ACTIVE seller, never stored).
 */
export async function approveApplication(req, id, note) {
  let permissionsEnabled = [];
  await sequelize.transaction(async (transaction) => {
    const seller = await locked(id, transaction);
    const rule = REVIEW_TRANSITIONS.approve;
    if (seller.status !== 'PENDING' || !rule.from.includes(seller.verificationStatus)) throw invalidState('approved', seller);

    const [categoryCount, documents, bank] = await Promise.all([
      models.SellerCategory.count({ where: { sellerId: id }, transaction }),
      models.SellerDocument.findAll({ where: { sellerId: id, deletedAt: null }, transaction }),
      models.SellerBankAccount.findOne({ where: { sellerId: id, isPrimary: true }, transaction }),
    ]);
    const result = completion(seller, { categoryCount, documents, hasBank: Boolean(bank) });
    const profileGaps = result.missing.filter((k) => k !== 'documents');
    const needed = requiredDocuments(seller.sellerType, { hasBank: Boolean(bank), hasGstin: Boolean(seller.gstin) });
    const unapproved = needed.filter((type) => !documents.some((d) => d.documentType === type && d.reviewStatus === 'APPROVED'));
    if (profileGaps.length || unapproved.length) {
      throw new ApiError(422, 'APPROVAL_BLOCKED', 'This application cannot be approved yet.', { details: { incompleteSections: profileGaps, documentsNotApproved: unapproved } });
    }

    const from = seller.verificationStatus;
    const now = new Date();
    await seller.update(
      { verificationStatus: 'APPROVED', status: 'ACTIVE', approvedAt: now, approvedBy: req.auth.userId, reviewedBy: req.auth.userId, reviewedAt: now, statusReason: null },
      { transaction },
    );

    // Enable the seller portal for the owner. Their permissions come from the SELLER_OWNER role and an active membership
    // on an ACTIVE seller, so we make sure both are in place, and record exactly what was enabled.
    const owner = await models.SellerUser.findOne({ where: { sellerId: id, role: 'OWNER' }, transaction });
    if (!owner) throw new ApiError(409, 'NO_OWNER', 'This application has no owner account.');
    if (!owner.isActive) await owner.update({ isActive: true }, { transaction });
    const role = await models.Role.findOne({ where: { code: 'SELLER_OWNER' }, transaction });
    await models.UserRole.findOrCreate({ where: { userId: owner.userId, roleId: role.id }, defaults: { userId: owner.userId, roleId: role.id }, transaction });
    const [grants] = await sequelize.query(
      `SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = :roleId ORDER BY p.code`,
      { replacements: { roleId: role.id }, transaction },
    );
    permissionsEnabled = grants.map((g) => g.code);

    if (bank && documents.some((d) => d.documentType === 'BANK_PROOF' && d.reviewStatus === 'APPROVED')) {
      await bank.update({ verificationStatus: 'VERIFIED', verifiedAt: now }, { transaction });
    }
    await recordStatusEvent(req, seller, from, 'APPROVED', note ?? 'Application approved', transaction);
    await recordAudit(
      req,
      { action: 'seller_application.approve', entityType: 'seller', entityId: id, before: { verificationStatus: from, status: 'PENDING' }, after: { verificationStatus: 'APPROVED', status: 'ACTIVE', ownerUserId: owner.userId, permissionsEnabled } },
      { transaction },
    );
    await notify('seller.approved', { sellerId: id }, transaction);
  });
  return { ...(await getApplicationForAdmin(id)), permissionsEnabled };
}

export async function reviewDocument(req, sellerId, documentId, { decision, note }) {
  await sequelize.transaction(async (transaction) => {
    const seller = await locked(sellerId, transaction);
    if (seller.status !== 'PENDING' || seller.verificationStatus !== 'UNDER_REVIEW') {
      throw new ApiError(409, 'INVALID_STATE', 'Documents can be reviewed while the application is under review. Start the review first.');
    }
    const doc = await models.SellerDocument.findOne({ where: { id: documentId, sellerId, deletedAt: null }, transaction, lock: transaction.LOCK.UPDATE });
    if (!doc) throw ApiError.notFound('Document not found.');
    const before = doc.reviewStatus;
    await doc.update({ reviewStatus: decision, reviewNote: note ?? null, reviewedBy: req.auth.userId, reviewedAt: new Date() }, { transaction });
    await models.SellerVerificationEvent.create(
      { sellerId, kind: 'DOCUMENT', documentId, documentStatus: decision, note: note ?? null, actorUserId: req.auth.userId },
      { transaction },
    );
    await recordAudit(req, { action: 'seller_document.review', entityType: 'seller_document', entityId: documentId, before: { reviewStatus: before }, after: { reviewStatus: decision, documentType: doc.documentType, note } }, { transaction });
  });
  return getApplicationForAdmin(sellerId);
}

/** Internal reviewer note: kept in the history but never shown to the applicant. */
export async function addInternalNote(req, id, note) {
  await sequelize.transaction(async (transaction) => {
    await locked(id, transaction);
    await models.SellerVerificationEvent.create({ sellerId: id, kind: 'NOTE', note, visibleToSeller: false, actorUserId: req.auth.userId }, { transaction });
    await recordAudit(req, { action: 'seller_application.note', entityType: 'seller', entityId: id, after: { length: note.length } }, { transaction });
  });
  return getApplicationForAdmin(id);
}

/**
 * An administrator links a seller to a district (or removes the link) when the seller's free-text district did not
 * match automatically. The district must belong to the seller's state, so location fields never disagree. The seller's
 * own text is kept as typed. Audited.
 */
export async function setSellerDistrict(req, id, districtId) {
  await sequelize.transaction(async (transaction) => {
    const seller = await locked(id, transaction);
    if (districtId) {
      const [match] = await sequelize.query(
        `SELECT d.id FROM districts d JOIN regions r ON r.id = d.region_id
          WHERE d.id = :districtId AND d.is_active AND r.is_active
            AND (r.id = :regionId OR (CAST(:regionId AS uuid) IS NULL AND lower(r.name) = lower(btrim(CAST(:state AS text)))))`,
        { replacements: { districtId, regionId: seller.regionId ?? null, state: seller.state ?? null }, type: QueryTypes.SELECT, transaction },
      );
      if (!match) throw ApiError.validation({ districtId: "Choose a district of the seller's state." });
    }
    const before = { districtId: seller.districtId ?? null, source: seller.districtSource ?? null };
    if (before.districtId === districtId && before.source === 'ADMIN') return;
    // ADMIN also when unlinking: an explicit "no district" that automatic matching must not undo.
    await seller.update({ districtId, districtSource: 'ADMIN' }, { transaction });
    await recordAudit(req, { action: 'seller.district_link', entityType: 'seller', entityId: id, before, after: { districtId, source: 'ADMIN' } }, { transaction });
  });
  return getApplicationForAdmin(id);
}

/** Opening a verification document is itself a sensitive action, so it is audited. */
export async function openDocumentForAdmin(req, sellerId, documentId) {
  const result = await openDocument(sellerId, documentId);
  await recordAudit(req, { action: 'seller_document.view', entityType: 'seller_document', entityId: documentId, after: { sellerId, documentType: result.doc.documentType } });
  return result;
}

export async function suspendSeller(req, id, note) {
  await sequelize.transaction(async (transaction) => {
    const seller = await locked(id, transaction);
    if (seller.status !== 'ACTIVE') throw invalidState('suspended', seller);
    await seller.update({ status: 'SUSPENDED', statusReason: note ?? null }, { transaction });
    await recordStatusEvent(req, seller, 'APPROVED', 'SUSPENDED', note ?? 'Seller suspended', transaction);
    const members = await models.SellerUser.findAll({ where: { sellerId: id }, attributes: ['userId'], transaction });
    for (const m of members) await revokeAllSessions(m.userId, 'ADMIN', { audiences: ['seller'], transaction });
    await recordAudit(req, { action: 'seller.suspend', entityType: 'seller', entityId: id, before: { status: 'ACTIVE' }, after: { status: 'SUSPENDED', note } }, { transaction });
  });
  return getApplicationForAdmin(id);
}

export async function reinstateSeller(req, id, note) {
  await sequelize.transaction(async (transaction) => {
    const seller = await locked(id, transaction);
    if (seller.status !== 'SUSPENDED' || seller.verificationStatus !== 'APPROVED') throw invalidState('reinstated', seller);
    await seller.update({ status: 'ACTIVE', statusReason: null }, { transaction });
    await recordStatusEvent(req, seller, 'SUSPENDED', 'APPROVED', note ?? 'Seller reinstated', transaction);
    await recordAudit(req, { action: 'seller.reinstate', entityType: 'seller', entityId: id, before: { status: 'SUSPENDED' }, after: { status: 'ACTIVE', note } }, { transaction });
  });
  return getApplicationForAdmin(id);
}
