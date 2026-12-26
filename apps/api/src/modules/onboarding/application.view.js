import { models } from '../../db/models/index.js';
import { mediaUrl } from '../../integrations/mediaStore.js';
import { ApiError } from '../../utils/ApiError.js';
import { INDIAN_STATES } from '../../utils/india.js';
import { DOCUMENT_TYPES, applicationStatus, completion, isEditableByApplicant, requiredDocuments, SELLER_TYPES } from './rules.js';

export const toDocument = (d, { admin = false } = {}) => ({
  id: d.id,
  documentType: d.documentType,
  filename: d.originalFilename,
  mimeType: d.mimeType,
  sizeBytes: d.sizeBytes,
  reviewStatus: d.reviewStatus,
  reviewNote: d.reviewNote,
  uploadedAt: d.createdAt,
  reviewedAt: d.reviewedAt,
  ...(admin && { checksumSha256: d.checksumSha256, uploadedBy: d.uploadedBy, reviewedBy: d.reviewedBy }),
});

/** Never includes the account number, encrypted or not. The number is only ever decrypted server-side for payouts. */
export const toBank = (b) =>
  b && {
    accountHolderName: b.accountHolderName,
    bankName: b.bankName,
    ifsc: b.ifsc,
    accountNumberMasked: `XXXXXX${b.accountLast4}`,
    verificationStatus: b.verificationStatus,
    verifiedAt: b.verifiedAt,
  };

const toProfile = (s, categories) => ({
  displayName: s.displayName,
  legalName: s.legalName,
  sellerType: s.sellerType,
  contactPerson: s.contactPerson,
  contactPhone: s.contactPhone,
  contactEmail: s.contactEmail,
  addressLine1: s.addressLine1,
  addressLine2: s.addressLine2,
  city: s.city,
  district: s.district,
  state: s.state,
  // Phase 6: the state and district chosen from the masters (null for a typed district that is not linked yet).
  regionId: s.regionId ?? null,
  districtId: s.districtId ?? null,
  pincode: s.pincode,
  shortBio: s.shortBio,
  businessDescription: s.businessDescription,
  story: s.story,
  memberCount: s.memberCount,
  gstin: s.gstin,
  categoryIds: categories.map((c) => c.id),
  categories,
  slug: s.slug,
  logoUrl: mediaUrl(s.logoKey),
  coverUrl: mediaUrl(s.coverKey),
});

/** Loads everything the application screens need. `admin` adds internal notes, reviewers and uploader details. */
export async function buildApplicationView(sellerId, { admin = false, transaction } = {}) {
  const seller = await models.Seller.findByPk(sellerId, { transaction });
  if (!seller) throw ApiError.notFound('Application not found.');

  const [categoryRows, documents, bank, events] = await Promise.all([
    models.SellerCategory.findAll({ where: { sellerId }, include: [{ model: models.Category, as: 'category', attributes: ['id', 'name', 'slug'] }], transaction }),
    models.SellerDocument.findAll({ where: { sellerId }, order: [['createdAt', 'ASC']], transaction }),
    models.SellerBankAccount.findOne({ where: { sellerId, isPrimary: true }, transaction }),
    models.SellerVerificationEvent.findAll({ where: { sellerId, ...(admin ? {} : { visibleToSeller: true }) }, order: [['createdAt', 'ASC'], ['id', 'ASC']], transaction }),
  ]);
  const categories = categoryRows.map((r) => ({ id: r.category.id, name: r.category.name, slug: r.category.slug }));
  const live = documents.filter((d) => !d.deletedAt);
  const needed = requiredDocuments(seller.sellerType, { hasBank: Boolean(bank), hasGstin: Boolean(seller.gstin) });

  const actorIds = [...new Set(events.map((e) => e.actorUserId).filter(Boolean))];
  const actors = admin && actorIds.length ? await models.User.findAll({ where: { id: actorIds }, attributes: ['id', 'fullName'], transaction }) : [];
  const actorName = new Map(actors.map((a) => [a.id, a.fullName]));
  const docById = new Map(documents.map((d) => [d.id, d]));

  return {
    id: seller.id,
    applicationStatus: applicationStatus(seller),
    verificationStatus: seller.verificationStatus,
    accountStatus: seller.status,
    statusReason: seller.statusReason,
    submittedAt: seller.submittedAt,
    reviewStartedAt: seller.reviewStartedAt,
    reviewedAt: seller.reviewedAt,
    approvedAt: seller.approvedAt,
    editable: isEditableByApplicant(seller),
    profile: toProfile(seller, categories),
    documents: live.map((d) => toDocument(d, { admin })),
    requirements: Object.entries(DOCUMENT_TYPES).map(([type, meta]) => {
      const doc = live.filter((d) => d.documentType === type).at(-1);
      return { type, label: meta.label, help: meta.help, required: needed.includes(type), uploaded: Boolean(doc), reviewStatus: doc?.reviewStatus ?? null };
    }),
    bank: toBank(bank),
    completion: completion(seller, { categoryCount: categories.length, documents: live, hasBank: Boolean(bank) }),
    history: events.map((e) => ({
      id: e.id,
      kind: e.kind,
      at: e.createdAt,
      from: e.fromStatus,
      to: e.toStatus,
      note: e.note,
      documentId: e.documentId,
      documentType: e.documentId ? docById.get(e.documentId)?.documentType ?? null : null,
      documentStatus: e.documentStatus,
      ...(admin && { visibleToSeller: e.visibleToSeller, actor: actorName.get(e.actorUserId) ?? null }),
    })),
  };
}

/**
 * States that have districts in the district master (migration 0022), each with its active districts in master order.
 * Seller sign-up offers only these (client feedback, Phase 6: Rajasthan for now); more states appear automatically when
 * their districts are added. Names in both languages; the storefront shows the visitor's language.
 */
export async function registrationLocations() {
  const districts = await models.District.findAll({
    where: { isActive: true },
    include: [{ model: models.Region, as: 'region', where: { isActive: true }, attributes: ['id', 'slug', 'name', 'sortOrder'] }],
    attributes: ['id', 'slug', 'name', 'nameHi', 'sortOrder', 'regionId'],
    order: [['sortOrder', 'ASC'], ['name', 'ASC']],
  });
  const states = new Map();
  for (const d of districts) {
    if (!states.has(d.region.id)) states.set(d.region.id, { id: d.region.id, slug: d.region.slug, name: d.region.name, sortOrder: d.region.sortOrder, districts: [] });
    states.get(d.region.id).districts.push({ id: d.id, slug: d.slug, name: d.name, nameHi: d.nameHi });
  }
  return [...states.values()].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)).map(({ sortOrder: _s, ...state }) => state);
}

/** Reference data for the public sign-up and application forms. */
export async function applicationOptions() {
  const [categories, locations] = await Promise.all([
    models.Category.findAll({ where: { parentId: null, isActive: true }, attributes: ['id', 'name', 'slug'], order: [['sortOrder', 'ASC'], ['name', 'ASC']] }),
    registrationLocations(),
  ]);
  return {
    locations,
    sellerTypes: SELLER_TYPES,
    states: INDIAN_STATES,
    categories: categories.map((c) => ({ id: c.id, name: c.name, slug: c.slug })),
    documentTypes: Object.entries(DOCUMENT_TYPES).map(([type, meta]) => ({ type, ...meta })),
    requiredBySellerType: Object.fromEntries(SELLER_TYPES.map((t) => [t, requiredDocuments(t)])),
  };
}
