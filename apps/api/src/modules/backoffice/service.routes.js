import { Router } from 'express';
import { env } from '../../config/env.js';
import { requirePermission } from '../../middleware/authorize.js';
import { createRateLimiter } from '../../middleware/security.js';
import { validate } from '../../middleware/validate.js';
import { ApiError } from '../../utils/ApiError.js';
import { created, ok, okPaginated } from '../../utils/response.js';
import * as svc from './service.service.js';
import { dateParam, idParams, paginationQuery, q, uuid, z } from './shared.js';

const listed = (req, res, { items, total }) => okPaginated(req, res, items, { page: req.valid.query.page, pageSize: req.valid.query.pageSize, total });
const text = (min, max) => z.string().trim().min(min).max(max);
const email = z.email('Enter a valid e-mail address.').max(254);
const mobile = z.string().trim().regex(/^([6-9]\d{9})?$/, 'Enter a valid 10-digit mobile number.');
const consent = z.literal(true, { message: 'Please agree so we can contact you about this.' });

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
serviceRouter.post('/admin/support/tickets/:id/messages', support, validate({
  params: idParams, body: z.object({ body: text(2, 5000), internal: z.boolean().default(false), resolve: z.boolean().default(false) }).strict(),
}), async (req, res) => created(req, res, await svc.addTicketMessage(req, req.valid.params.id, req.valid.body)));
