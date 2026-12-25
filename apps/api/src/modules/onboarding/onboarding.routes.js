import multer from 'multer';
import { Router } from 'express';
import { env } from '../../config/env.js';
import { authenticate } from '../../middleware/authenticate.js';
import { requireAudience, requireMfaWhenEnabled, requirePermission, requireSeller, requireSellerAccount } from '../../middleware/authorize.js';
import { createRateLimiter } from '../../middleware/security.js';
import { validate } from '../../middleware/validate.js';
import { ApiError } from '../../utils/ApiError.js';
import { ok, okPaginated } from '../../utils/response.js';
import * as applicant from './application.service.js';
import { applicationOptions } from './application.view.js';
import {
  bankBody, decisionBody, districtLinkBody, documentParams, documentUploadBody, idParams, listApplicationsQuery, noteBody, reasonBody,
  reviewDocumentBody, updateApplicationBody, updateProfileBody,
} from './onboarding.schemas.js';
import * as review from './review.service.js';

// ---- Public reference data for the application form ----------------------------------------------------------------
export const onboardingPublicRouter = Router();
onboardingPublicRouter.get('/seller-onboarding/options', async (req, res) => ok(req, res, await applicationOptions()));

// ---- Applicant (seller portal) --------------------------------------------------------------------------------------
export const applicationRouter = Router();
applicationRouter.use('/seller', authenticate, requireAudience('seller'));

const ownerOnly = requireSellerAccount({ ownerOnly: true });
const uploadLimiter = createRateLimiter({ windowMs: 60 * 60_000, limit: env.isTest ? 100_000 : 40, keyGenerator: (req) => req.auth.userId });

const receiveFile = multer({
  storage: multer.memoryStorage(), // bounded by fileSize; the buffer is inspected before anything is written to storage
  limits: { fileSize: env.storage.maxUploadBytes, files: 1, fields: 4, fieldSize: 1024, parts: 6 },
}).single('file');

function parseUpload(req, res, next) {
  receiveFile(req, res, (error) => {
    if (!error) {
      if (!req.file) return next(ApiError.validation({ file: 'Choose a file to upload.' }));
      return next();
    }
    if (error.code === 'LIMIT_FILE_SIZE') {
      return next(new ApiError(413, 'FILE_TOO_LARGE', `The file is too large. The limit is ${Math.floor(env.storage.maxUploadBytes / 1_000_000)} MB.`));
    }
    if (error instanceof multer.MulterError) return next(ApiError.badRequest('The upload could not be read. Send one file in the "file" field.'));
    return next(error);
  });
}

applicationRouter.get('/seller/application', ownerOnly, async (req, res) => ok(req, res, await applicant.getApplication(req.seller.id)));
applicationRouter.patch('/seller/application', ownerOnly, validate({ body: updateApplicationBody }), async (req, res) =>
  ok(req, res, await applicant.updateApplication(req, req.seller.id, req.valid.body)));
applicationRouter.put('/seller/application/bank', ownerOnly, validate({ body: bankBody }), async (req, res) => {
  const { confirmAccountNumber: _confirm, ...body } = req.valid.body;
  ok(req, res, await applicant.saveBank(req, req.seller.id, body, { requireEditable: true }));
});
applicationRouter.post('/seller/application/documents', ownerOnly, uploadLimiter, parseUpload, validate({ body: documentUploadBody }), async (req, res) =>
  ok(req, res, await applicant.uploadDocument(req, req.seller.id, req.valid.body.documentType, req.file), {}, 201));
applicationRouter.get('/seller/application/documents/:id/file', ownerOnly, validate({ params: idParams }), async (req, res) =>
  sendDocument(res, await applicant.openDocument(req.seller.id, req.valid.params.id)));
applicationRouter.delete('/seller/application/documents/:id', ownerOnly, validate({ params: idParams }), async (req, res) =>
  ok(req, res, await applicant.deleteDocument(req, req.seller.id, req.valid.params.id)));
applicationRouter.post('/seller/application/submit', ownerOnly, async (req, res) => ok(req, res, await applicant.submitApplication(req, req.seller.id)));

// Approved seller: edit the unlocked profile fields (needs seller_profile.manage on an ACTIVE seller).
applicationRouter.get('/seller/profile', requireSeller({ permission: 'seller_profile.manage' }), async (req, res) =>
  ok(req, res, await applicant.getApplication(req.seller.id)));
applicationRouter.patch('/seller/profile', requireSeller({ permission: 'seller_profile.manage' }), validate({ body: updateProfileBody }), async (req, res) =>
  ok(req, res, await applicant.updateApprovedProfile(req, req.seller.id, req.valid.body)));
applicationRouter.put('/seller/profile/bank', requireSeller({ permission: 'seller_profile.manage' }), validate({ body: bankBody }), async (req, res) => {
  if (req.seller.role !== 'OWNER') throw ApiError.forbidden('Only the owner can change bank details.');
  const { confirmAccountNumber: _confirm, ...body } = req.valid.body;
  ok(req, res, await applicant.saveBank(req, req.seller.id, body, { requireEditable: false }));
});

/** Streams a private file. Never inline: the browser downloads it, and sniffing is switched off. */
function sendDocument(res, { doc, stream }) {
  res.setHeader('Content-Type', doc.mimeType);
  res.setHeader('Content-Length', doc.sizeBytes);
  res.setHeader('Content-Disposition', `attachment; filename="document.${doc.detectedType}"; filename*=UTF-8''${encodeURIComponent(doc.originalFilename)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

// ---- Administrator verification -------------------------------------------------------------------------------------
export const adminOnboardingRouter = Router();
adminOnboardingRouter.use('/admin/sellers', authenticate, requireAudience('admin'), requireMfaWhenEnabled);

const page = (req, res, { items, total }) =>
  okPaginated(req, res, items, { page: req.valid.query.page, pageSize: req.valid.query.pageSize, total });

adminOnboardingRouter.get('/admin/sellers', requirePermission('sellers.view'), validate({ query: listApplicationsQuery }), async (req, res) =>
  page(req, res, await review.listApplications(req.valid.query)));
adminOnboardingRouter.get('/admin/sellers/:id', requirePermission('sellers.view'), validate({ params: idParams }), async (req, res) =>
  ok(req, res, await review.getApplicationForAdmin(req.valid.params.id)));

adminOnboardingRouter.post('/admin/sellers/:id/start-review', requirePermission('sellers.review'), validate({ params: idParams }), async (req, res) =>
  ok(req, res, await review.startReview(req, req.valid.params.id)));
adminOnboardingRouter.post('/admin/sellers/:id/request-info', requirePermission('sellers.review'), validate({ params: idParams, body: reasonBody }), async (req, res) =>
  ok(req, res, await review.requestInformation(req, req.valid.params.id, req.valid.body.note)));
adminOnboardingRouter.post('/admin/sellers/:id/notes', requirePermission('sellers.review'), validate({ params: idParams, body: noteBody }), async (req, res) =>
  ok(req, res, await review.addInternalNote(req, req.valid.params.id, req.valid.body.note)));
adminOnboardingRouter.put('/admin/sellers/:id/district', requirePermission('sellers.review'), validate({ params: idParams, body: districtLinkBody }), async (req, res) =>
  ok(req, res, await review.setSellerDistrict(req, req.valid.params.id, req.valid.body.districtId)));
adminOnboardingRouter.post('/admin/sellers/:id/documents/:documentId/review', requirePermission('sellers.review'), validate({ params: documentParams, body: reviewDocumentBody }), async (req, res) =>
  ok(req, res, await review.reviewDocument(req, req.valid.params.id, req.valid.params.documentId, req.valid.body)));
adminOnboardingRouter.get('/admin/sellers/:id/documents/:documentId/file', requirePermission('sellers.review'), validate({ params: documentParams }), async (req, res) =>
  sendDocument(res, await review.openDocumentForAdmin(req, req.valid.params.id, req.valid.params.documentId)));

adminOnboardingRouter.post('/admin/sellers/:id/approve', requirePermission('sellers.approve'), validate({ params: idParams, body: decisionBody }), async (req, res) =>
  ok(req, res, await review.approveApplication(req, req.valid.params.id, req.valid.body.note)));
adminOnboardingRouter.post('/admin/sellers/:id/reject', requirePermission('sellers.approve'), validate({ params: idParams, body: reasonBody }), async (req, res) =>
  ok(req, res, await review.rejectApplication(req, req.valid.params.id, req.valid.body.note)));
adminOnboardingRouter.post('/admin/sellers/:id/suspend', requirePermission('sellers.suspend'), validate({ params: idParams, body: decisionBody }), async (req, res) =>
  ok(req, res, await review.suspendSeller(req, req.valid.params.id, req.valid.body.note)));
adminOnboardingRouter.post('/admin/sellers/:id/reinstate', requirePermission('sellers.suspend'), validate({ params: idParams, body: decisionBody }), async (req, res) =>
  ok(req, res, await review.reinstateSeller(req, req.valid.params.id, req.valid.body.note)));
