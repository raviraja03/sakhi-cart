import { randomUUID } from 'node:crypto';
import { DatabaseError } from 'sequelize';
import { models, sequelize } from '../../db/models/index.js';
import { objectStream, putObject, removeObject } from '../../integrations/storage.js';
import { ApiError } from '../../utils/ApiError.js';
import { recordAudit } from '../audit/audit.service.js';
import { notify } from '../notifications/notify.service.js';
import { inspectUpload } from '../onboarding/fileCheck.js';
import { CLAIM_IN_REVIEW, CLAIM_LABELS, CLAIM_ONBOARDING_DOCUMENTS, GI_FIELDS, LIMITS, REVIEW_FLOW_TYPES, giChecklist, todayIST } from './rules.js';
import { addHistory, toClaim } from './shared.js';

/**
 * Provenance claims (GI Tag, ODOP, SHG product, Handmade). A seller STATES a claim and attaches evidence; the claim's
 * status is UNVERIFIED (no evidence yet) or PENDING (waiting for a reviewer). Only a platform user with
 * products.verify_claims can set VERIFIED or REJECTED, and the database itself refuses a verification by any member of
 * the selling business or without evidence (trigger sakhi_provenance_guard). The storefront shows VERIFIED claims only.
 *
 * GI claims (client feedback, Phase 5) use the review flow of REVIEW_FLOW_TYPES: the seller keeps a draft (UNVERIFIED)
 * with the GI details and evidence, submits it (PENDING), and a reviewer starts the review (UNDER_REVIEW), approves
 * (VERIFIED), rejects (REJECTED) or asks for corrections (CORRECTION_REQUIRED). While it is with a reviewer the seller
 * cannot change it; they can withdraw it (WITHDRAWN, kept with its history). Changing an approved GI claim's details or
 * removing its evidence makes it a draft again, so the badge goes until it is approved again. A verified claim whose
 * valid_until date has passed shows no badge.
 */

const claimInclude = [{ model: models.ProvenanceEvidence, as: 'provenanceEvidence' }];

async function ownProduct(sellerId, productId, transaction) {
  const product = await models.Product.findOne({ where: { id: productId, sellerId }, transaction, lock: transaction.LOCK.UPDATE });
  if (!product) throw ApiError.notFound('Product not found.');
  if (product.status === 'ARCHIVED') throw new ApiError(409, 'PRODUCT_LOCKED', 'Archived products cannot be changed.');
  return product;
}

async function claimOf(productId, type, transaction) {
  return models.ProductProvenance.findOne({ where: { productId, provenanceType: type }, include: claimInclude, transaction, lock: { level: transaction.LOCK.UPDATE, of: models.ProductProvenance } });
}

const reviewFlow = (type) => REVIEW_FLOW_TYPES.includes(type);
const SUBSTANTIVE = ['referenceCode', 'evidenceDocumentId', ...GI_FIELDS];

function assertEditable(claim) {
  if (claim && reviewFlow(claim.provenanceType) && CLAIM_IN_REVIEW.includes(claim.verificationStatus)) {
    throw new ApiError(409, 'CLAIM_IN_REVIEW', 'This claim is with our team for review. Withdraw it first if you need to change it.');
  }
}

/** Review flow: where a seller-side change leaves the claim. Drafts and claims sent back for corrections stay as they are. */
function nextReviewStatus(claim, { substantive }) {
  const status = claim.verificationStatus;
  if (status === 'VERIFIED') return substantive ? 'UNVERIFIED' : 'VERIFIED';
  if (status === 'REJECTED' || status === 'WITHDRAWN') return 'UNVERIFIED';
  return status;
}

async function checkGiInput(type, input, transaction) {
  const given = GI_FIELDS.filter((k) => input[k] !== undefined);
  if (!given.length) return;
  if (!reviewFlow(type)) throw ApiError.validation(Object.fromEntries(given.map((k) => [k, 'Only a GI claim has this field.'])));
  if (input.originRegionId) {
    const region = await models.Region.findOne({ where: { id: input.originRegionId, isActive: true }, transaction });
    if (!region) throw ApiError.validation({ originRegionId: 'Choose a state from the list.' });
  }
  if (input.validUntil && input.validUntil < todayIST()) throw ApiError.validation({ validUntil: 'This date has already passed.' });
}

const liveEvidence = (claim) => (claim.provenanceEvidence ?? []).filter((e) => !e.deletedAt);
const hasEvidence = (claim) => Boolean(claim.evidenceDocumentId) || liveEvidence(claim).length > 0;

/** The status a seller-side change leads to. A verified claim stays verified unless its substance changed. */
function nextStatus(claim, { substantive }) {
  if (claim.verificationStatus === 'VERIFIED' && !substantive) return 'VERIFIED';
  return hasEvidence(claim) ? 'PENDING' : 'UNVERIFIED';
}

async function applyStatus(claim, status, { transaction, userId, note }) {
  if (claim.verificationStatus === status) return;
  const from = claim.verificationStatus;
  await claim.update(
    {
      verificationStatus: status,
      ...(status === 'PENDING' && { submittedAt: new Date(), reviewNote: null }),
      ...(status !== 'VERIFIED' && { verifiedBy: null, verifiedAt: null }),
      ...(status === 'UNVERIFIED' && { reviewNote: null }),
    },
    { transaction },
  );
  await addHistory(claim.productId, { kind: 'CLAIM', provenanceType: claim.provenanceType, fromStatus: from, toStatus: status, note }, { transaction, userId });
}

async function syncHandmadeFlag(productId, transaction) {
  const handmade = await models.ProductProvenance.count({ where: { productId, provenanceType: 'HANDMADE' }, transaction });
  await models.Product.update({ isHandmade: handmade > 0 }, { where: { id: productId }, transaction });
}

/** Onboarding documents (e.g. the SHG certificate) that the reviewer approved can serve as evidence. */
async function checkOnboardingDocument(sellerId, type, documentId, transaction) {
  if (!documentId) return null;
  const doc = await models.SellerDocument.findOne({ where: { id: documentId, sellerId, deletedAt: null }, transaction });
  if (!doc) throw ApiError.validation({ onboardingDocumentId: 'Choose one of your own documents.' });
  if (!CLAIM_ONBOARDING_DOCUMENTS[type].includes(doc.documentType)) {
    throw ApiError.validation({ onboardingDocumentId: `A ${doc.documentType.toLowerCase().replace(/_/g, ' ')} cannot support a ${CLAIM_LABELS[type]} claim.` });
  }
  if (doc.reviewStatus !== 'APPROVED') throw ApiError.validation({ onboardingDocumentId: 'Only documents approved during onboarding can be used.' });
  return doc.id;
}

// ---- Seller ------------------------------------------------------------------------------------------------------------

export async function upsertClaim(req, sellerId, productId, type, input) {
  const userId = req.auth.userId;
  return sequelize.transaction(async (transaction) => {
    await ownProduct(sellerId, productId, transaction);
    await checkGiInput(type, input, transaction);
    const documentId = input.onboardingDocumentId === undefined ? undefined : await checkOnboardingDocument(sellerId, type, input.onboardingDocumentId, transaction);
    let claim = await claimOf(productId, type, transaction);
    assertEditable(claim);
    const changes = {
      ...(input.claimText !== undefined && { claimText: input.claimText }),
      ...(input.referenceCode !== undefined && { referenceCode: input.referenceCode }),
      ...(documentId !== undefined && { evidenceDocumentId: documentId }),
      ...Object.fromEntries(GI_FIELDS.filter((k) => input[k] !== undefined).map((k) => [k, input[k]])),
    };
    if (!claim && reviewFlow(type)) {
      claim = await models.ProductProvenance.create({ productId, provenanceType: type, verificationStatus: 'UNVERIFIED', ...changes }, { transaction });
      claim.provenanceEvidence = [];
      await addHistory(productId, { kind: 'CLAIM', provenanceType: type, toStatus: 'UNVERIFIED', note: `${CLAIM_LABELS[type]} details saved as a draft` }, { transaction, userId });
    } else if (reviewFlow(type)) {
      const substantive = SUBSTANTIVE.some((k) => k in changes && (changes[k] ?? null) !== (claim[k] ?? null));
      await claim.update(changes, { transaction });
      const next = nextReviewStatus(claim, { substantive });
      await applyStatus(claim, next, { transaction, userId, note: claim.verificationStatus === 'VERIFIED' ? 'Details changed; the claim must be submitted and approved again' : 'Details changed; saved as a draft' });
    } else if (!claim) {
      claim = await models.ProductProvenance.create({ productId, provenanceType: type, verificationStatus: 'UNVERIFIED', ...changes }, { transaction });
      claim.provenanceEvidence = [];
      await addHistory(productId, { kind: 'CLAIM', provenanceType: type, toStatus: 'UNVERIFIED', note: `${CLAIM_LABELS[type]} claim added` }, { transaction, userId });
      await applyStatus(claim, nextStatus(claim, { substantive: true }), { transaction, userId, note: 'Evidence provided; waiting for verification' });
    } else {
      const substantive = ['referenceCode', 'evidenceDocumentId'].some((k) => k in changes && changes[k] !== claim[k]);
      await claim.update(changes, { transaction });
      await applyStatus(claim, nextStatus(claim, { substantive }), { transaction, userId, note: substantive ? 'Claim details changed; it must be verified again' : null });
    }
    await syncHandmadeFlag(productId, transaction);
    await recordAudit(req, { action: 'product.claim_save', entityType: 'product_provenance', entityId: claim.id, after: { productId, type, ...changes, status: claim.verificationStatus } }, { transaction });
    await claim.reload({ include: claimInclude, transaction });
    return toClaim(claim);
  });
}

export async function deleteClaim(req, sellerId, productId, type) {
  const userId = req.auth.userId;
  const keys = await sequelize.transaction(async (transaction) => {
    await ownProduct(sellerId, productId, transaction);
    const claim = await claimOf(productId, type, transaction);
    if (!claim) throw ApiError.notFound('Claim not found.');
    // A GI claim that was ever submitted keeps its record and history: withdraw it instead.
    if (reviewFlow(type) && (claim.submittedAt || claim.verificationStatus !== 'UNVERIFIED')) {
      throw new ApiError(409, 'USE_WITHDRAW', 'This claim has been submitted before, so it is kept. Withdraw it instead.');
    }
    const files = (claim.provenanceEvidence ?? []).map((e) => e.objectKey);
    await addHistory(productId, { kind: 'CLAIM', provenanceType: type, fromStatus: claim.verificationStatus, toStatus: 'UNVERIFIED', note: `${CLAIM_LABELS[type]} claim withdrawn by the seller` }, { transaction, userId });
    await claim.destroy({ transaction });
    await syncHandmadeFlag(productId, transaction);
    await recordAudit(req, { action: 'product.claim_remove', entityType: 'product_provenance', entityId: claim.id, before: { productId, type, status: claim.verificationStatus } }, { transaction });
    return files;
  });
  for (const key of keys) await removeObject(key).catch(() => {});
  return { removed: true };
}

function requireReviewFlow(type) {
  if (!reviewFlow(type)) throw new ApiError(409, 'NO_REVIEW_FLOW', `A ${CLAIM_LABELS[type]} claim is sent for verification when you upload evidence.`);
}

/** Review flow: the seller submits the draft (or the corrected claim) for review. */
export async function submitClaim(req, sellerId, productId, type) {
  requireReviewFlow(type);
  const userId = req.auth.userId;
  return sequelize.transaction(async (transaction) => {
    await ownProduct(sellerId, productId, transaction);
    const claim = await claimOf(productId, type, transaction);
    if (!claim) throw ApiError.notFound('Save the GI details before submitting them.');
    if (!['UNVERIFIED', 'CORRECTION_REQUIRED'].includes(claim.verificationStatus)) {
      throw new ApiError(409, 'CANNOT_SUBMIT', claim.verificationStatus === 'VERIFIED' ? 'This claim is already approved.' : 'This claim is already with our team.');
    }
    const missing = giChecklist(claim, liveEvidence(claim).length).filter((c) => !c.done);
    if (missing.length) throw ApiError.validation(Object.fromEntries(missing.map((c) => [c.key, `Needed before you submit: ${c.label.toLowerCase()}.`])));
    const resubmitted = claim.verificationStatus === 'CORRECTION_REQUIRED';
    await applyStatus(claim, 'PENDING', { transaction, userId, note: resubmitted ? 'Corrected and submitted again' : 'Submitted for verification' });
    await recordAudit(req, { action: 'product.claim_submit', entityType: 'product_provenance', entityId: claim.id, after: { productId, type, status: 'PENDING', resubmitted } }, { transaction });
    await notify('gi_verification.submitted', { productId, key: claim.submittedAt.toISOString() }, transaction);
    await claim.reload({ include: claimInclude, transaction });
    return toClaim(claim);
  });
}

/** Review flow: the seller withdraws a submitted, sent-back or approved claim. The record and its history stay. */
export async function withdrawClaim(req, sellerId, productId, type) {
  requireReviewFlow(type);
  const userId = req.auth.userId;
  return sequelize.transaction(async (transaction) => {
    await ownProduct(sellerId, productId, transaction);
    const claim = await claimOf(productId, type, transaction);
    if (!claim) throw ApiError.notFound('Claim not found.');
    if (!['PENDING', 'UNDER_REVIEW', 'CORRECTION_REQUIRED', 'VERIFIED'].includes(claim.verificationStatus)) {
      throw new ApiError(409, 'CANNOT_WITHDRAW', 'There is nothing to withdraw: this claim is not submitted or approved.');
    }
    const from = claim.verificationStatus;
    await claim.update({ verificationStatus: 'WITHDRAWN', verifiedBy: null, verifiedAt: null, reviewNote: null }, { transaction });
    await addHistory(productId, { kind: 'CLAIM', provenanceType: type, fromStatus: from, toStatus: 'WITHDRAWN', note: `${CLAIM_LABELS[type]} claim withdrawn by the seller` }, { transaction, userId });
    await recordAudit(req, { action: 'product.claim_withdraw', entityType: 'product_provenance', entityId: claim.id, before: { status: from }, after: { productId, type, status: 'WITHDRAWN' } }, { transaction });
    await claim.reload({ include: claimInclude, transaction });
    return toClaim(claim);
  });
}

export async function uploadEvidence(req, sellerId, productId, type, file) {
  const userId = req.auth.userId;
  const inspected = inspectUpload(file); // type from bytes, PDF active content refused; throws before anything is stored
  const objectKey = `sellers/${sellerId}/${randomUUID()}.${inspected.extension}`;
  let stored = false;
  try {
    return await sequelize.transaction(async (transaction) => {
      await ownProduct(sellerId, productId, transaction);
      const claim = await claimOf(productId, type, transaction);
      if (!claim) throw ApiError.notFound('Add the claim before uploading evidence for it.');
      assertEditable(claim);
      if (liveEvidence(claim).length >= LIMITS.evidencePerClaim) throw new ApiError(409, 'DOCUMENT_LIMIT', `You can attach up to ${LIMITS.evidencePerClaim} files to a claim.`);
      await putObject(objectKey, file.buffer);
      stored = true;
      const evidence = await models.ProvenanceEvidence.create(
        {
          provenanceId: claim.id, sellerId, objectKey, originalFilename: inspected.filename, mimeType: inspected.mimeType,
          detectedType: inspected.detectedType, sizeBytes: file.buffer.length, checksumSha256: inspected.checksum, uploadedBy: userId,
        },
        { transaction },
      );
      claim.provenanceEvidence = [...(claim.provenanceEvidence ?? []), evidence];
      if (reviewFlow(type)) await applyStatus(claim, nextReviewStatus(claim, { substantive: false }), { transaction, userId, note: 'Evidence uploaded; saved as a draft' });
      else await applyStatus(claim, nextStatus(claim, { substantive: false }), { transaction, userId, note: 'Evidence uploaded; waiting for verification' });
      await recordAudit(req, { action: 'product.claim_evidence_add', entityType: 'provenance_evidence', entityId: evidence.id, after: { productId, type, sizeBytes: file.buffer.length, mimeType: inspected.mimeType } }, { transaction });
      await claim.reload({ include: claimInclude, transaction });
      return toClaim(claim);
    });
  } catch (error) {
    if (stored) await removeObject(objectKey).catch(() => {});
    throw error;
  }
}

export async function deleteEvidence(req, sellerId, productId, type, evidenceId) {
  const userId = req.auth.userId;
  const result = await sequelize.transaction(async (transaction) => {
    await ownProduct(sellerId, productId, transaction);
    const claim = await claimOf(productId, type, transaction);
    const evidence = claim && liveEvidence(claim).find((e) => e.id === evidenceId);
    if (!evidence) throw ApiError.notFound('File not found.');
    assertEditable(claim);
    await evidence.update({ deletedAt: new Date() }, { transaction });
    // Removing evidence from a verified claim means it must be checked again.
    if (reviewFlow(type)) await applyStatus(claim, nextReviewStatus(claim, { substantive: true }), { transaction, userId, note: 'Evidence removed; saved as a draft' });
    else await applyStatus(claim, nextStatus(claim, { substantive: true }), { transaction, userId, note: 'Evidence removed; the claim must be verified again' });
    await recordAudit(req, { action: 'product.claim_evidence_remove', entityType: 'provenance_evidence', entityId: evidenceId, before: { productId, type } }, { transaction });
    await claim.reload({ include: claimInclude, transaction });
    return { key: evidence.objectKey, claim: toClaim(claim) };
  });
  await removeObject(result.key).catch(() => {});
  return result.claim;
}

async function streamEvidence(where) {
  const evidence = await models.ProvenanceEvidence.findOne({
    where: { ...where.evidence, deletedAt: null },
    include: [{ model: models.ProductProvenance, as: 'provenance', where: where.claim, required: true, include: [{ model: models.Product, as: 'product', where: where.product, required: true }] }],
  });
  if (!evidence) throw ApiError.notFound('File not found.');
  return {
    doc: { mimeType: evidence.mimeType, sizeBytes: evidence.sizeBytes, detectedType: evidence.detectedType, originalFilename: evidence.originalFilename },
    stream: await objectStream(evidence.objectKey),
    evidence,
  };
}

export const openOwnEvidence = (sellerId, productId, evidenceId) =>
  streamEvidence({ evidence: { id: evidenceId, sellerId }, claim: {}, product: { id: productId, sellerId } });

// ---- Reviewer -----------------------------------------------------------------------------------------------------------

async function reviewTarget(productId, claimId, transaction) {
  const claim = await models.ProductProvenance.findOne({ where: { id: claimId, productId }, include: claimInclude, transaction, lock: { level: transaction.LOCK.UPDATE, of: models.ProductProvenance } });
  if (!claim) throw ApiError.notFound('Claim not found.');
  return claim;
}

async function assertIndependent(req, productId, transaction) {
  const product = await models.Product.findByPk(productId, { transaction });
  if (req.auth.memberships.some((m) => m.sellerId === product.sellerId)) {
    throw new ApiError(403, 'CONFLICT_OF_INTEREST', 'You belong to this seller, so you cannot review its claims.');
  }
  return product;
}

/** Review flow: a reviewer picks up a submitted claim, so the seller and other reviewers see it is being looked at. */
export async function startReview(req, productId, claimId) {
  const userId = req.auth.userId;
  return sequelize.transaction(async (transaction) => {
    const claim = await reviewTarget(productId, claimId, transaction);
    requireReviewFlow(claim.provenanceType);
    if (claim.verificationStatus !== 'PENDING') throw ApiError.conflict('Only a submitted claim that is waiting can be picked up.');
    await assertIndependent(req, productId, transaction);
    await claim.update({ verificationStatus: 'UNDER_REVIEW', reviewedBy: userId }, { transaction });
    await addHistory(productId, { kind: 'CLAIM', provenanceType: claim.provenanceType, fromStatus: 'PENDING', toStatus: 'UNDER_REVIEW', note: 'Review started' }, { transaction, userId });
    await recordAudit(req, { action: 'product.claim_start_review', entityType: 'product_provenance', entityId: claimId, before: { status: 'PENDING' }, after: { status: 'UNDER_REVIEW', type: claim.provenanceType } }, { transaction });
    return toClaim(claim);
  });
}

/** Review flow: sends the claim back to the seller with remarks. The seller corrects it and submits it again. */
export async function requestCorrection(req, productId, claimId, { remarks }) {
  const userId = req.auth.userId;
  return sequelize.transaction(async (transaction) => {
    const claim = await reviewTarget(productId, claimId, transaction);
    requireReviewFlow(claim.provenanceType);
    if (!CLAIM_IN_REVIEW.includes(claim.verificationStatus)) throw ApiError.conflict('Corrections can only be requested on a submitted claim.');
    await assertIndependent(req, productId, transaction);
    const from = claim.verificationStatus;
    const now = new Date();
    await claim.update({ verificationStatus: 'CORRECTION_REQUIRED', reviewedBy: userId, reviewedAt: now, reviewNote: remarks }, { transaction });
    await addHistory(productId, { kind: 'CLAIM', provenanceType: claim.provenanceType, fromStatus: from, toStatus: 'CORRECTION_REQUIRED', note: remarks }, { transaction, userId });
    await recordAudit(req, { action: 'product.claim_request_correction', entityType: 'product_provenance', entityId: claimId, before: { status: from }, after: { status: 'CORRECTION_REQUIRED', type: claim.provenanceType, remarks } }, { transaction });
    await notify('gi_verification.correction_requested', { productId, remarks, key: now.toISOString() }, transaction);
    return toClaim(claim);
  });
}

/** Maps the database guard's refusals to API errors (the guard is the last line of defence; the checks above usually win). */
function guardError(error) {
  if (error instanceof DatabaseError) {
    const constraint = error.parent?.constraint;
    if (constraint === 'product_provenance_verifier_independent') return new ApiError(403, 'CONFLICT_OF_INTEREST', 'You belong to this seller, so you cannot verify its claims.');
    if (constraint === 'product_provenance_verified_has_evidence') return new ApiError(409, 'NO_EVIDENCE', 'A claim cannot be verified without evidence.');
  }
  return error;
}

export async function verifyClaim(req, productId, claimId, { note, validUntil }) {
  const userId = req.auth.userId;
  try {
    return await sequelize.transaction(async (transaction) => {
      const claim = await reviewTarget(productId, claimId, transaction);
      if (claim.verificationStatus === 'VERIFIED') throw ApiError.conflict('This claim is already verified.');
      if (!hasEvidence(claim)) throw new ApiError(409, 'NO_EVIDENCE', 'There is no evidence to verify. Ask the seller to upload it.');
      if (reviewFlow(claim.provenanceType)) {
        if (!CLAIM_IN_REVIEW.includes(claim.verificationStatus)) throw new ApiError(409, 'NOT_SUBMITTED', 'Only a submitted claim can be approved.');
        const missing = giChecklist(claim, liveEvidence(claim).length).filter((c) => c.key !== 'validity' && !c.done);
        if (missing.length) throw new ApiError(409, 'INCOMPLETE', `The claim is missing: ${missing.map((c) => c.label.toLowerCase()).join(', ')}. Ask the seller to correct it.`);
      }
      const until = validUntil !== undefined ? validUntil : claim.validUntil;
      if (until && until < todayIST()) throw ApiError.validation({ validUntil: 'The evidence is no longer valid on this date. Give a later date or ask the seller for current evidence.' });
      await assertIndependent(req, productId, transaction);
      const now = new Date();
      const from = claim.verificationStatus;
      await claim.update({ verificationStatus: 'VERIFIED', verifiedBy: userId, verifiedAt: now, reviewedBy: userId, reviewedAt: now, reviewNote: note ?? null, validUntil: until ?? null }, { transaction });
      await addHistory(productId, { kind: 'CLAIM', provenanceType: claim.provenanceType, fromStatus: from, toStatus: 'VERIFIED', note: note ?? `${CLAIM_LABELS[claim.provenanceType]} verified` }, { transaction, userId });
      await recordAudit(req, { action: 'product.claim_verify', entityType: 'product_provenance', entityId: claimId, before: { status: from }, after: { status: 'VERIFIED', type: claim.provenanceType, note, validUntil: until ?? null } }, { transaction });
      if (reviewFlow(claim.provenanceType)) await notify('gi_verification.approved', { productId, key: now.toISOString() }, transaction);
      return toClaim(claim);
    });
  } catch (error) {
    throw guardError(error);
  }
}

/** Rejects a claim, or withdraws a verification (for example an expired certificate). The reason is shown to the seller. */
export async function rejectClaim(req, productId, claimId, { reason }) {
  const userId = req.auth.userId;
  return sequelize.transaction(async (transaction) => {
    const claim = await reviewTarget(productId, claimId, transaction);
    if (claim.verificationStatus === 'REJECTED') throw ApiError.conflict('This claim is already rejected.');
    if (reviewFlow(claim.provenanceType) && !['PENDING', 'UNDER_REVIEW', 'CORRECTION_REQUIRED', 'VERIFIED'].includes(claim.verificationStatus)) {
      throw ApiError.conflict('Only a submitted or approved claim can be rejected.');
    }
    const from = claim.verificationStatus;
    const now = new Date();
    await claim.update({ verificationStatus: 'REJECTED', verifiedBy: null, verifiedAt: null, reviewedBy: userId, reviewedAt: now, reviewNote: reason }, { transaction });
    await addHistory(productId, { kind: 'CLAIM', provenanceType: claim.provenanceType, fromStatus: from, toStatus: 'REJECTED', note: reason }, { transaction, userId });
    await recordAudit(req, { action: 'product.claim_reject', entityType: 'product_provenance', entityId: claimId, before: { status: from }, after: { status: 'REJECTED', type: claim.provenanceType, reason } }, { transaction });
    if (reviewFlow(claim.provenanceType)) await notify('gi_verification.rejected', { productId, reason, key: now.toISOString() }, transaction);
    return toClaim(claim);
  });
}

export async function openEvidenceForReviewer(req, productId, evidenceId) {
  const result = await streamEvidence({ evidence: { id: evidenceId }, claim: {}, product: { id: productId } });
  await recordAudit(req, { action: 'product.claim_evidence_view', entityType: 'provenance_evidence', entityId: evidenceId, after: { productId } });
  return result;
}

/** The onboarding document linked to a claim, for reviewers who verify claims but do not review sellers. */
export async function openClaimDocumentForReviewer(req, productId, claimId) {
  const claim = await models.ProductProvenance.findOne({ where: { id: claimId, productId }, include: [{ model: models.SellerDocument, as: 'evidenceDocument' }] });
  const doc = claim?.evidenceDocument;
  if (!doc || doc.deletedAt) throw ApiError.notFound('Document not found.');
  await recordAudit(req, { action: 'product.claim_document_view', entityType: 'seller_document', entityId: doc.id, after: { productId, claimId } });
  return { doc, stream: await objectStream(doc.objectKey) };
}
