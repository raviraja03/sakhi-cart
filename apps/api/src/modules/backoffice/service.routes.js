import { Router } from 'express';
import multer from 'multer';
import { authenticate } from '../../middleware/authenticate.js';
import { env } from '../../config/env.js';
import { requirePermission } from '../../middleware/authorize.js';
import { createRateLimiter } from '../../middleware/security.js';
import { validate } from '../../middleware/validate.js';
import { ApiError } from '../../utils/ApiError.js';
import { created, ok, okPaginated } from '../../utils/response.js';
import * as svc from './service.service.js';
import * as quotes from './quotations.service.js';
import * as tickets from './tickets.service.js';
import { dateParam, idParams, paginationQuery, q, uuid, z } from './shared.js';

const listed = (req, res, { items, total }) => okPaginated(req, res, items, { page: req.valid.query.page, pageSize: req.valid.query.pageSize, total });
const text = (min, max) => z.string().trim().min(min).max(max);
const email = z.email('Enter a valid e-mail address.').max(254);
const mobile = z.string().trim().regex(/^([6-9]\d{9})?$/, 'Enter a valid 10-digit mobile number.');
const consent = z.literal(true, { message: 'Please agree so we can contact you about this.' });
// Multipart forms send every field as text.
const flag = z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]);

/**
 * Up to three attachments in the "files" field, with the message's other fields; plain JSON (no files) works too.
 * Files are held in memory (bounded) and checked from their bytes before anything is stored.
 */
const receiveFiles = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.storage.maxUploadBytes, files: tickets.MAX_FILES, fields: 8, fieldSize: 12_000, parts: 12 },
}).array('files', tickets.MAX_FILES);
function attachments(req, res, next) {
  if (!req.is('multipart/form-data')) {
    req.files = [];
    return next();
  }
  receiveFiles(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') return next(new ApiError(413, 'FILE_TOO_LARGE', `Each file can be at most ${Math.floor(env.storage.maxUploadBytes / 1_000_000)} MB.`));
    if (error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE') return next(ApiError.validation({ files: `Attach at most ${tickets.MAX_FILES} files.` }));
    if (error instanceof multer.MulterError) return next(ApiError.badRequest('The upload could not be read. Send the files in the "files" field.'));
    return next(error);
  });
}
const uploadLimiter = createRateLimiter({ windowMs: 60 * 60_000, limit: env.isTest ? 100_000 : 30, keyGenerator: (req) => req.auth.userId });

/** Streams a private file as a download, never inline. */
function sendFile(res, { doc, stream }) {
  res.setHeader('Content-Type', doc.mimeType);
  res.setHeader('Content-Length', doc.sizeBytes);
  res.setHeader('Content-Disposition', `attachment; filename="attachment.${doc.detectedType}"; filename*=UTF-8''${encodeURIComponent(doc.originalFilename)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

// ---- Public: storefront forms (no sign-in; rate limited per address) -------------------------------------------------
export const publicServiceRouter = Router();
const formLimiter = createRateLimiter({ windowMs: 60 * 60_000, limit: env.isTest ? 100_000 : 10 });

publicServiceRouter.post('/enquiries', formLimiter, validate({
  body: z.object({
    type: z.enum(['CORPORATE', 'BULK']).default('CORPORATE'), companyName: text(2, 100), contactPerson: text(2, 80), email, phone: mobile.refine((v) => v.length === 10, 'Enter a valid 10-digit mobile number.'),
    productInterest: text(2, 80), quantity: z.coerce.number().int().min(1).max(9_999_999), budgetRange: text(2, 40), deliveryDate: dateParam, deliveryLocation: text(2, 100),
    customisation: z.string().trim().max(1000).optional(), consent,
  }).strict(),
}), async (req, res) => created(req, res, await svc.submitEnquiry(req.valid.body)));

publicServiceRouter.post('/support/messages', formLimiter, validate({
  body: z.object({
    fullName: text(2, 80), email, phone: mobile.optional(), topic: z.enum(svc.CONTACT_TOPICS), orderNumber: z.string().trim().max(40).optional(),
    message: text(10, 1000), consent,
  }).strict(),
}), async (req, res) => created(req, res, await svc.submitContact(req.valid.body)));

// ---- Staff -----------------------------------------------------------------------------------------------------------
export const serviceRouter = Router();
const enquiries = requirePermission('enquiries.manage');
const support = requirePermission('support.handle');
const assigned = z.enum(['me', 'unassigned']).optional();

serviceRouter.get('/admin/assignees', validate({ query: z.object({ for: z.enum(['enquiries', 'support']) }).strict() }), async (req, res) => {
  const permission = req.valid.query.for === 'enquiries' ? 'enquiries.manage' : 'support.handle';
  if (!req.auth.permissions.includes(permission)) throw ApiError.forbidden();
  ok(req, res, await svc.assignees(permission));
});

serviceRouter.get('/admin/enquiries', enquiries, validate({
  query: z.object({
    ...paginationQuery(25), q, status: z.enum(['OPEN', 'NEW', 'IN_PROGRESS', 'QUOTED', 'WON', 'LOST', 'CLOSED', 'SPAM']).optional(),
    type: z.enum(['CORPORATE', 'BULK', 'CONTACT', 'SELLER_INTEREST']).optional(), assigned, followUp: z.enum(['due']).optional(),
    quotation: z.enum(['NONE', 'DRAFT', 'SENT', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'WITHDRAWN']).optional(),
  }).strict(),
}), async (req, res) => listed(req, res, await svc.listEnquiries(req.auth, req.valid.query)));
serviceRouter.get('/admin/enquiries/:id', enquiries, validate({ params: idParams }), async (req, res) => ok(req, res, await svc.getEnquiry(req.valid.params.id)));
serviceRouter.patch('/admin/enquiries/:id', enquiries, validate({
  params: idParams,
  body: z.object({
    status: z.enum(['NEW', 'IN_PROGRESS', 'QUOTED', 'WON', 'LOST', 'CLOSED', 'SPAM']).optional(), assignedTo: uuid.nullable().optional(), followUpAt: z.coerce.date().nullable().optional(),
  }).strict().refine((v) => Object.keys(v).length > 0, 'Provide at least one field to change.'),
}), async (req, res) => ok(req, res, await svc.updateEnquiry(req, req.valid.params.id, req.valid.body)));
serviceRouter.post('/admin/enquiries/:id/notes', enquiries, validate({
  params: idParams, body: z.object({ body: text(2, 4000), kind: z.enum(['NOTE', 'CONTACT']).default('NOTE') }).strict(),
}), async (req, res) => created(req, res, await svc.addEnquiryNote(req, req.valid.params.id, req.valid.body)));

// Quotations: amounts in paise; validity is a calendar date (India).
const quotation = z.object({
  amountMinor: z.number().int().min(100, 'Enter the quoted amount.').max(100_000_000_000), validUntil: dateParam, summary: text(5, 2000), terms: z.string().trim().max(4000).nullable().optional(),
}).strict();
serviceRouter.post('/admin/enquiries/:id/quotations', enquiries, validate({ params: idParams, body: quotation }), async (req, res) => created(req, res, await quotes.createQuotation(req, req.valid.params.id, req.valid.body)));
serviceRouter.patch('/admin/quotations/:id', enquiries, validate({ params: idParams, body: quotation.partial().strict().refine((v) => Object.keys(v).length > 0, 'Provide at least one field to change.') }), async (req, res) =>
  ok(req, res, await quotes.updateQuotation(req, req.valid.params.id, req.valid.body)));
for (const action of ['send', 'accept', 'decline', 'withdraw']) {
  serviceRouter.post(`/admin/quotations/:id/${action}`, enquiries, validate({
    params: idParams, body: z.object({ note: action === 'decline' ? text(3, 1000) : z.string().trim().max(1000).optional() }).strict(),
  }), async (req, res) => ok(req, res, await quotes.quotationAction(req, req.valid.params.id, action, req.valid.body)));
}

serviceRouter.get('/admin/support/tickets', support, validate({
  query: z.object({
    ...paginationQuery(25), q, status: z.enum(['OPEN', 'PENDING_CUSTOMER', 'PENDING_INTERNAL', 'RESOLVED', 'CLOSED']).optional(),
    priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).optional(), category: z.enum(['GENERAL', 'ORDER', 'PAYMENT', 'SHIPPING', 'RETURN_REFUND', 'PRODUCT', 'SELLER', 'ACCOUNT']).optional(), assigned,
  }).strict(),
}), async (req, res) => listed(req, res, await svc.listTickets(req.auth, req.valid.query)));
serviceRouter.get('/admin/support/tickets/:id', support, validate({ params: idParams }), async (req, res) => ok(req, res, await svc.getTicket(req.valid.params.id)));
serviceRouter.patch('/admin/support/tickets/:id', support, validate({
  params: idParams,
  body: z.object({
    status: z.enum(['OPEN', 'PENDING_CUSTOMER', 'PENDING_INTERNAL', 'RESOLVED', 'CLOSED']).optional(), priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).optional(),
    category: z.enum(['GENERAL', 'ORDER', 'PAYMENT', 'SHIPPING', 'RETURN_REFUND', 'PRODUCT', 'SELLER', 'ACCOUNT']).optional(), assignedTo: uuid.nullable().optional(),
  }).strict().refine((v) => Object.keys(v).length > 0, 'Provide at least one field to change.'),
}), async (req, res) => ok(req, res, await svc.updateTicket(req, req.valid.params.id, req.valid.body)));
serviceRouter.post('/admin/support/tickets/:id/messages', support, uploadLimiter, attachments, validate({
  params: idParams, body: z.object({ body: text(2, 5000), internal: flag.default(false), resolve: flag.default(false) }).strict(),
}), async (req, res) => created(req, res, await svc.addTicketMessage(req, req.valid.params.id, req.valid.body, req.files)));
serviceRouter.get('/admin/support/attachments/:id', support, validate({ params: idParams }), async (req, res) => sendFile(res, await tickets.openAttachment(req.valid.params.id, { staff: true })));

// ---- The signed-in customer's own requests (My account > Help) --------------------------------------------------------
export const meSupportRouter = Router();
meSupportRouter.use('/me/support', authenticate);
meSupportRouter.get('/me/support/tickets', async (req, res) => ok(req, res, await tickets.listMyTickets(req.auth.userId)));
meSupportRouter.get('/me/support/orders', async (req, res) => ok(req, res, await tickets.myOrdersForSupport(req.auth.userId)));
meSupportRouter.post('/me/support/tickets', uploadLimiter, attachments, validate({
  body: z.object({ subject: text(4, 150), category: z.enum(tickets.TICKET_CATEGORIES).default('GENERAL'), orderId: uuid.optional(), message: text(10, 5000) }).strict(),
}), async (req, res) => created(req, res, await tickets.createMyTicket(req, req.valid.body, req.files)));
meSupportRouter.get('/me/support/tickets/:id', validate({ params: idParams }), async (req, res) => ok(req, res, await tickets.getMyTicket(req.auth.userId, req.valid.params.id)));
meSupportRouter.post('/me/support/tickets/:id/messages', uploadLimiter, attachments, validate({ params: idParams, body: z.object({ message: text(2, 5000) }).strict() }), async (req, res) =>
  created(req, res, await tickets.replyToMyTicket(req, req.valid.params.id, req.valid.body, req.files)));
meSupportRouter.post('/me/support/tickets/:id/resolve', validate({ params: idParams }), async (req, res) => ok(req, res, await tickets.resolveMyTicket(req, req.valid.params.id)));
meSupportRouter.get('/me/support/attachments/:id', validate({ params: idParams }), async (req, res) => sendFile(res, await tickets.openAttachment(req.valid.params.id, { userId: req.auth.userId })));
