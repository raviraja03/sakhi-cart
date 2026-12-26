import { randomUUID } from 'node:crypto';
import { models, sequelize } from '../../db/models/index.js';
import { objectStream, putObject, removeObject } from '../../integrations/storage.js';
import { ApiError } from '../../utils/ApiError.js';
import { encryptField } from '../../utils/fieldCrypto.js';
import { recordAudit } from '../audit/audit.service.js';
import { buildApplicationView } from './application.view.js';
import { inspectUpload } from './fileCheck.js';
import { regionIdForState, sellerLocation } from './location.js';
import { MAX_LIVE_DOCUMENTS, MAX_OTHER_DOCUMENTS, completion, isEditableByApplicant } from './rules.js';
import { notify } from '../notifications/notify.service.js';

const lockedSeller = async (sellerId, transaction) => {
  const seller = await models.Seller.findByPk(sellerId, { transaction, lock: transaction.LOCK.UPDATE });
  if (!seller) throw ApiError.notFound('Application not found.');
  return seller;
};

function assertEditable(seller) {
  if (!isEditableByApplicant(seller)) {
    throw new ApiError(409, 'APPLICATION_LOCKED', 'This application cannot be changed right now. You can edit it while it is a draft or after we ask for more information.');
  }
}

/** Replaces the seller's categories after checking each one exists and is active. */
async function setCategories(sellerId, categoryIds, transaction) {
  const unique = [...new Set(categoryIds)];
  const found = await models.Category.count({ where: { id: unique, isActive: true }, transaction });
  if (found !== unique.length) throw ApiError.validation({ categoryIds: 'One or more categories are not available.' });
  await models.SellerCategory.destroy({ where: { sellerId }, transaction });
  await models.SellerCategory.bulkCreate(unique.map((categoryId) => ({ sellerId, categoryId })), { transaction });
}

/** Applies validated field changes to a seller row (and its categories). Slug and identity ids are never touched. */
async function applyChanges(seller, changes, transaction) {
  const { categoryIds, ...fields } = changes;
  if (Object.keys(fields).length) await seller.update(fields, { transaction });
  if (categoryIds) await setCategories(seller.id, categoryIds, transaction);
}

export const getApplication = (sellerId) => buildApplicationView(sellerId);

/**
 * Phase 6: a state and district chosen from the masters replace the state and district text (checked to belong
 * together). A state typed without them (a state the district master does not cover yet) keeps the region id in step
 * with the text, so the district link trigger never matches against the previous state.
 */
async function withLocation(changes, transaction) {
  const { regionId, districtId, ...rest } = changes;
  if (districtId !== undefined) return { ...rest, ...(await sellerLocation({ regionId, districtId }, transaction)) };
  if (rest.state !== undefined) return { ...rest, regionId: await regionIdForState(rest.state, transaction) };
  return rest;
}

export async function updateApplication(req, sellerId, changes) {
  await sequelize.transaction(async (transaction) => {
    const seller = await lockedSeller(sellerId, transaction);
    assertEditable(seller);
    const before = { fields: Object.keys(changes) };
    await applyChanges(seller, await withLocation(changes, transaction), transaction);
    await recordAudit(req, { action: 'seller_application.update', entityType: 'seller', entityId: sellerId, before, after: { fieldsChanged: Object.keys(changes) } }, { transaction });
  });
  return buildApplicationView(sellerId);
}

/** Approved sellers change only the unlocked profile fields; the route has already checked the seller_profile.manage permission. */
export async function updateApprovedProfile(req, sellerId, changes) {
  await sequelize.transaction(async (transaction) => {
    const seller = await lockedSeller(sellerId, transaction);
    if (seller.status !== 'ACTIVE') throw new ApiError(409, 'APPLICATION_LOCKED', 'Your profile can be edited once your seller account is active.');
    await applyChanges(seller, changes, transaction);
    await recordAudit(req, { action: 'seller_profile.update', entityType: 'seller', entityId: sellerId, after: { fieldsChanged: Object.keys(changes) } }, { transaction });
  });
  return buildApplicationView(sellerId);
}

/**
 * Saves the primary payout account. The number is encrypted (AES-256-GCM, bound to this seller) and only the last four
 * digits are readable afterwards. Changing it always puts the account back to PENDING verification.
 */
export async function saveBank(req, sellerId, body, { requireEditable }) {
  await sequelize.transaction(async (transaction) => {
    const seller = await lockedSeller(sellerId, transaction);
    if (requireEditable) assertEditable(seller);
    else if (seller.status !== 'ACTIVE') throw new ApiError(409, 'APPLICATION_LOCKED', 'Bank details can be changed once your seller account is active.');
    const values = {
      accountHolderName: body.accountHolderName,
      bankName: body.bankName,
      ifsc: body.ifsc,
      accountNumberEncrypted: encryptField(body.accountNumber, sellerId),
      accountLast4: body.accountNumber.slice(-4),
      verificationStatus: 'PENDING',
      verifiedAt: null,
    };
    const existing = await models.SellerBankAccount.findOne({ where: { sellerId, isPrimary: true }, transaction });
    if (existing) await existing.update(values, { transaction });
    else await models.SellerBankAccount.create({ sellerId, isPrimary: true, ...values }, { transaction });
    await recordAudit(req, { action: 'seller_bank.save', entityType: 'seller', entityId: sellerId, after: { bankName: body.bankName, accountLast4: values.accountLast4, replaced: Boolean(existing) } }, { transaction });
  });
  return buildApplicationView(sellerId);
}

export async function uploadDocument(req, sellerId, documentType, file) {
  const inspected = inspectUpload(file); // throws 415 / 422 before anything is stored
  const objectKey = `sellers/${sellerId}/${randomUUID()}.${inspected.extension}`;
  let stored = false;
  let replacedKey = null;
  try {
    await sequelize.transaction(async (transaction) => {
      const seller = await lockedSeller(sellerId, transaction);
      assertEditable(seller);
      const live = await models.SellerDocument.findAll({ where: { sellerId, deletedAt: null }, transaction });
      const sameType = live.filter((d) => d.documentType === documentType);
      if (documentType === 'OTHER') {
        if (sameType.length >= MAX_OTHER_DOCUMENTS) throw new ApiError(409, 'DOCUMENT_LIMIT', `You can add up to ${MAX_OTHER_DOCUMENTS} other documents.`);
      } else if (sameType.length) {
        const [current] = sameType;
        if (current.reviewStatus === 'APPROVED') throw new ApiError(409, 'DOCUMENT_APPROVED', 'This document has already been approved and cannot be replaced.');
        await current.update({ deletedAt: new Date() }, { transaction }); // replacing: keep the row for history, drop the file
        replacedKey = current.objectKey;
      }
      if (live.length - (replacedKey ? 1 : 0) >= MAX_LIVE_DOCUMENTS) throw new ApiError(409, 'DOCUMENT_LIMIT', 'You have reached the maximum number of documents.');

      await putObject(objectKey, file.buffer);
      stored = true;
      const doc = await models.SellerDocument.create(
        {
          sellerId, documentType, objectKey, originalFilename: inspected.filename, mimeType: inspected.mimeType, detectedType: inspected.detectedType,
          sizeBytes: file.buffer.length, checksumSha256: inspected.checksum, uploadedBy: req.auth.userId,
        },
        { transaction },
      );
      await models.SellerVerificationEvent.create(
        { sellerId, kind: 'DOCUMENT', documentId: doc.id, documentStatus: 'PENDING', note: `Uploaded ${documentType}`, actorUserId: req.auth.userId },
        { transaction },
      );
      await recordAudit(req, { action: 'seller_document.upload', entityType: 'seller_document', entityId: doc.id, after: { sellerId, documentType, sizeBytes: file.buffer.length, mimeType: inspected.mimeType } }, { transaction });
    });
  } catch (error) {
    if (stored) await removeObject(objectKey).catch(() => {}); // the database rolled back, so remove the orphan file
    throw error;
  }
  if (replacedKey) await removeObject(replacedKey).catch(() => {});
  return buildApplicationView(sellerId);
}

export async function deleteDocument(req, sellerId, documentId) {
  let key;
  await sequelize.transaction(async (transaction) => {
    const seller = await lockedSeller(sellerId, transaction);
    assertEditable(seller);
    const doc = await models.SellerDocument.findOne({ where: { id: documentId, sellerId, deletedAt: null }, transaction });
    if (!doc) throw ApiError.notFound('Document not found.');
    if (doc.reviewStatus === 'APPROVED') throw new ApiError(409, 'DOCUMENT_APPROVED', 'An approved document cannot be removed.');
    await doc.update({ deletedAt: new Date() }, { transaction });
    key = doc.objectKey;
    await recordAudit(req, { action: 'seller_document.delete', entityType: 'seller_document', entityId: doc.id, after: { sellerId, documentType: doc.documentType } }, { transaction });
  });
  await removeObject(key).catch(() => {});
  return buildApplicationView(sellerId);
}

/** Opens a document for download. The seller id is part of the lookup, so another seller's document id is simply a 404. */
export async function openDocument(sellerId, documentId) {
  const doc = await models.SellerDocument.findOne({ where: { id: documentId, sellerId, deletedAt: null } });
  if (!doc) throw ApiError.notFound('Document not found.');
  let stream;
  try {
    stream = await objectStream(doc.objectKey);
  } catch {
    throw ApiError.notFound('The file is no longer available. Please upload it again.');
  }
  return { doc, stream };
}

export async function submitApplication(req, sellerId) {
  const missing = await sequelize.transaction(async (transaction) => {
    const seller = await lockedSeller(sellerId, transaction);
    assertEditable(seller);
    const [categoryCount, documents, bank] = await Promise.all([
      models.SellerCategory.count({ where: { sellerId }, transaction }),
      models.SellerDocument.findAll({ where: { sellerId, deletedAt: null }, transaction }),
      models.SellerBankAccount.findOne({ where: { sellerId, isPrimary: true }, transaction }),
    ]);
    const result = completion(seller, { categoryCount, documents, hasBank: Boolean(bank) });
    if (!result.canSubmit) return result.missing;
    const from = seller.verificationStatus;
    await seller.update({ verificationStatus: 'SUBMITTED', submittedAt: new Date(), statusReason: null }, { transaction });
    await models.SellerVerificationEvent.create(
      { sellerId, fromStatus: from, toStatus: 'SUBMITTED', note: from === 'DRAFT' ? 'Application submitted' : 'Application resubmitted with the requested information', actorUserId: req.auth.userId },
      { transaction },
    );
    await recordAudit(req, { action: 'seller_application.submit', entityType: 'seller', entityId: sellerId, before: { verificationStatus: from }, after: { verificationStatus: 'SUBMITTED' } }, { transaction });
    await notify('seller.application_received', { sellerId }, transaction);
    return null;
  });
  if (missing) {
    throw new ApiError(422, 'APPLICATION_INCOMPLETE', 'Please complete the remaining sections before submitting.', { details: { missing } });
  }
  return buildApplicationView(sellerId);
}
