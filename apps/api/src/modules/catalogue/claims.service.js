import { randomUUID } from 'node:crypto';
import { DatabaseError } from 'sequelize';
import { models, sequelize } from '../../db/models/index.js';
import { objectStream, putObject, removeObject } from '../../integrations/storage.js';
import { ApiError } from '../../utils/ApiError.js';
import { recordAudit } from '../audit/audit.service.js';
import { inspectUpload } from '../onboarding/fileCheck.js';
import { CLAIM_LABELS, CLAIM_ONBOARDING_DOCUMENTS, LIMITS } from './rules.js';
import { addHistory, toClaim } from './shared.js';

/**
 * Provenance claims (GI Tag, ODOP, SHG product, Handmade). A seller STATES a claim and attaches evidence; the claim's
 * status is UNVERIFIED (no evidence yet) or PENDING (waiting for a reviewer). Only a platform user with
 * products.verify_claims can set VERIFIED or REJECTED, and the database itself refuses a verification by any member of
 * the selling business or without evidence (trigger sakhi_provenance_guard). The storefront shows VERIFIED claims only.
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
    const documentId = input.onboardingDocumentId === undefined ? undefined : await checkOnboardingDocument(sellerId, type, input.onboardingDocumentId, transaction);
    let claim = await claimOf(productId, type, transaction);
    const changes = {
      ...(input.claimText !== undefined && { claimText: input.claimText }),
      ...(input.referenceCode !== undefined && { referenceCode: input.referenceCode }),
      ...(documentId !== undefined && { evidenceDocumentId: documentId }),
    };
    if (!claim) {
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
      await applyStatus(claim, nextStatus(claim, { substantive: false }), { transaction, userId, note: 'Evidence uploaded; waiting for verification' });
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
    await evidence.update({ deletedAt: new Date() }, { transaction });
    // Removing evidence from a verified claim means it must be checked again.
    await applyStatus(claim, nextStatus(claim, { substantive: true }), { transaction, userId, note: 'Evidence removed; the claim must be verified again' });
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

/** Maps the database guard's refusals to API errors (the guard is the last line of defence; the checks above usually win). */
function guardError(error) {
  if (error instanceof DatabaseError) {
    const constraint = error.parent?.constraint;
    if (constraint === 'product_provenance_verifier_independent') return new ApiError(403, 'CONFLICT_OF_INTEREST', 'You belong to this seller, so you cannot verify its claims.');
    if (constraint === 'product_provenance_verified_has_evidence') return new ApiError(409, 'NO_EVIDENCE', 'A claim cannot be verified without evidence.');
  }
  return error;
}

export async function verifyClaim(req, productId, claimId, { note }) {
  const userId = req.auth.userId;
  try {
    return await sequelize.transaction(async (transaction) => {
      const claim = await reviewTarget(productId, claimId, transaction);
      if (claim.verificationStatus === 'VERIFIED') throw ApiError.conflict('This claim is already verified.');
      if (!hasEvidence(claim)) throw new ApiError(409, 'NO_EVIDENCE', 'There is no evidence to verify. Ask the seller to upload it.');
      const product = await models.Product.findByPk(productId, { transaction });
      if (req.auth.memberships.some((m) => m.sellerId === product.sellerId)) {
        throw new ApiError(403, 'CONFLICT_OF_INTEREST', 'You belong to this seller, so you cannot verify its claims.');
      }
      const now = new Date();
      const from = claim.verificationStatus;
      await claim.update({ verificationStatus: 'VERIFIED', verifiedBy: userId, verifiedAt: now, reviewedBy: userId, reviewedAt: now, reviewNote: note ?? null }, { transaction });
      await addHistory(productId, { kind: 'CLAIM', provenanceType: claim.provenanceType, fromStatus: from, toStatus: 'VERIFIED', note: note ?? `${CLAIM_LABELS[claim.provenanceType]} verified` }, { transaction, userId });
      await recordAudit(req, { action: 'product.claim_verify', entityType: 'product_provenance', entityId: claimId, before: { status: from }, after: { status: 'VERIFIED', type: claim.provenanceType, note } }, { transaction });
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
    const from = claim.verificationStatus;
    const now = new Date();
    await claim.update({ verificationStatus: 'REJECTED', verifiedBy: null, verifiedAt: null, reviewedBy: userId, reviewedAt: now, reviewNote: reason }, { transaction });
    await addHistory(productId, { kind: 'CLAIM', provenanceType: claim.provenanceType, fromStatus: from, toStatus: 'REJECTED', note: reason }, { transaction, userId });
    await recordAudit(req, { action: 'product.claim_reject', entityType: 'product_provenance', entityId: claimId, before: { status: from }, after: { status: 'REJECTED', type: claim.provenanceType, reason } }, { transaction });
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
