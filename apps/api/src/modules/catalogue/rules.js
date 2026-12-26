/**
 * Catalogue rules in one place: product statuses and who may move a product between them, which edits send a live
 * product back to review, limits, and provenance (GI / ODOP / SHG / Handmade) claim types. docs/CATALOGUE.md explains them.
 */

export const PRODUCT_STATUSES = ['DRAFT', 'PENDING_REVIEW', 'APPROVED', 'ACTIVE', 'REJECTED', 'OUT_OF_STOCK', 'INACTIVE', 'ARCHIVED'];

/** Shown on the storefront. OUT_OF_STOCK stays visible (marked sold out) so links and searches keep working. */
export const PUBLIC_STATUSES = ['ACTIVE', 'OUT_OF_STOCK'];

/** Approved at some point and not taken down: the seller decides whether it is on sale. */
export const LIVE_STATUSES = ['APPROVED', 'ACTIVE', 'OUT_OF_STOCK', 'INACTIVE'];

/** Statuses in which a seller may edit the listing's content. PENDING_REVIEW is locked (withdraw first); ARCHIVED is final. */
export const SELLER_EDITABLE_STATUSES = ['DRAFT', 'REJECTED', ...LIVE_STATUSES];

/**
 * Seller-initiated transitions. ACTIVE and OUT_OF_STOCK are the same "on sale" state: the database picks one from stock.
 * Approval, rejection and take-down are moderator actions (moderation.service.js) and never appear here.
 */
export const SELLER_TRANSITIONS = {
  submit: { from: ['DRAFT', 'REJECTED'], to: 'PENDING_REVIEW' },
  withdraw: { from: ['PENDING_REVIEW'], to: 'DRAFT' },
  publish: { from: ['APPROVED', 'INACTIVE'], to: 'ACTIVE' },
  unpublish: { from: ['ACTIVE', 'OUT_OF_STOCK'], to: 'INACTIVE' },
};

/** Moderator decisions. Rejecting a live product is a take-down: it leaves the storefront until fixed and reviewed again. */
export const MODERATOR_TRANSITIONS = {
  approve: { from: ['PENDING_REVIEW'], to: 'APPROVED' },
  reject: { from: ['PENDING_REVIEW', ...LIVE_STATUSES], to: 'REJECTED' },
};

/**
 * Edits that change what a customer is told about the product. On a live product they send it back to PENDING_REVIEW,
 * off sale, until a moderator approves the change. Price, discount, stock, low-stock threshold, lead time and
 * switching a variant on or off are commercial decisions and never need review.
 */
export const REVIEWED_FIELDS = [
  'title', 'shortDescription', 'description', 'categoryId', 'craftId', 'regionId', 'materials', 'colour', 'careInstructions',
  'dimensions', 'weightGrams', 'tags', 'hsnCode', 'madeToOrder',
];
export const UNREVIEWED_FIELDS = ['leadTimeDays'];

export const LIMITS = {
  images: 8,
  variants: 30,
  optionNames: 3,
  evidencePerClaim: 5,
  materials: 10,
  tags: 15,
  maxPriceMinor: 100_000_000, // Rs 10,00,000 per item
  maxStock: 100_000,
};

/** Claim types. SHG claims can use the seller's approved onboarding SHG certificate as evidence. */
export const CLAIM_TYPES = ['GI', 'ODOP', 'SHG', 'HANDMADE'];
export const CLAIM_LABELS = { GI: 'GI Tag', ODOP: 'ODOP', SHG: 'SHG product', HANDMADE: 'Handmade' };
/** Onboarding documents that may stand as evidence for a claim (only when the reviewer approved them). */
export const CLAIM_ONBOARDING_DOCUMENTS = { GI: ['GI_CERTIFICATE'], ODOP: ['ODOP_CERTIFICATE'], SHG: ['SHG_CERTIFICATE', 'GROUP_REGISTRATION'], HANDMADE: [] };

/**
 * Claim statuses (migration 0023 added UNDER_REVIEW, CORRECTION_REQUIRED and WITHDRAWN). UNVERIFIED is a claim that was
 * never submitted (shown as "Not submitted"); VERIFIED is an approved claim. Only a platform reviewer sets VERIFIED.
 */
export const CLAIM_STATUSES = ['UNVERIFIED', 'PENDING', 'UNDER_REVIEW', 'CORRECTION_REQUIRED', 'VERIFIED', 'REJECTED', 'WITHDRAWN'];
/** Waiting for, or with, a reviewer: the seller cannot change the claim (withdraw it first). */
export const CLAIM_IN_REVIEW = ['PENDING', 'UNDER_REVIEW'];
/**
 * Claim types with an explicit submission and review (client feedback, Phase 5: GI tag verification). The seller fills in
 * the details and evidence as a draft, submits it, and a reviewer approves, rejects or asks for corrections. The other
 * types keep the earlier flow: evidence makes a claim PENDING at once.
 */
export const REVIEW_FLOW_TYPES = ['GI'];
export const GI_FIELDS = ['giName', 'giProprietor', 'giAuthorisedUser', 'giAuthorisedUserNumber', 'originPlace', 'originRegionId', 'validUntil'];

/** Today in India (YYYY-MM-DD): validity dates are calendar dates in IST. */
export const todayIST = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/**
 * What a GI submission needs. A registration number is NOT required: a seller may rely on an authorised-user certificate,
 * a letter from the registered proprietor or other evidence, and the reviewer decides.
 */
export function giChecklist(claim, liveEvidenceCount) {
  return [
    { key: 'giName', label: 'GI product name', done: Boolean(claim.giName?.trim()) },
    { key: 'origin', label: 'Place or state of origin', done: Boolean(claim.originPlace?.trim() || claim.originRegionId) },
    { key: 'evidence', label: 'At least one supporting document', done: liveEvidenceCount > 0 || Boolean(claim.evidenceDocumentId) },
    { key: 'validity', label: 'Validity date not in the past', done: !claim.validUntil || claim.validUntil >= todayIST() },
  ];
}

/** What a submission needs. Returned to the seller as a checklist; the same function gates submit(). */
export function submissionChecklist(product, { variants, media }) {
  const activeVariants = variants.filter((v) => v.isActive);
  return [
    { key: 'title', label: 'Title', done: Boolean(product.title?.trim()) },
    { key: 'description', label: 'Description (at least 40 characters)', done: (product.description?.trim().length ?? 0) >= 40 },
    { key: 'category', label: 'Category', done: Boolean(product.categoryId) },
    { key: 'region', label: 'Region or state of origin', done: Boolean(product.regionId) },
    { key: 'materials', label: 'At least one material', done: (product.materials?.length ?? 0) > 0 },
    { key: 'variant', label: 'At least one active variant with a SKU and price', done: activeVariants.some((v) => v.priceMinor > 0) },
    { key: 'images', label: 'At least one photograph with a description (alt text)', done: media.some((m) => m.altText?.trim()) },
    { key: 'leadTime', label: 'Lead time for a made-to-order product', done: !product.madeToOrder || Boolean(product.leadTimeDays) },
  ];
}
