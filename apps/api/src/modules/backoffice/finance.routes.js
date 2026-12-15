import { Router } from 'express';
import { requirePermission } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { created, ok, okPaginated } from '../../utils/response.js';
import * as svc from './finance.service.js';
import { dateParam, idParams, paginationQuery, q, uuid, z } from './shared.js';

export const financeRouter = Router();
const listed = (req, res, { items, total }) => okPaginated(req, res, items, { page: req.valid.query.page, pageSize: req.valid.query.pageSize, total });
const period = z.object({ from: dateParam, to: dateParam }).strict().refine((v) => v.from <= v.to, { message: 'The start must not be after the end.', path: ['from'] });

financeRouter.get('/admin/finance/payments', requirePermission('payments.view'), validate({
  query: z.object({
    ...paginationQuery(25), q, status: z.enum(['CREATED', 'PENDING', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'CANCELLED', 'EXPIRED']).optional(),
    method: z.enum(['ONLINE', 'COD']).optional(), from: dateParam.optional(), to: dateParam.optional(),
  }).strict(),
}), async (req, res) => listed(req, res, await svc.listPayments(req.valid.query)));

const rule = z.object({
  name: z.string().trim().min(3).max(120),
  scope: z.enum(['GLOBAL', 'CATEGORY', 'SELLER']),
  categoryId: uuid.nullable().optional(),
  sellerId: uuid.nullable().optional(),
  rateBps: z.number().int().min(0).max(10_000),
  fixedFeeMinor: z.number().int().min(0).max(1_000_000).default(0),
  basis: z.enum(['ITEM_PRICE', 'ITEM_PRICE_AFTER_DISCOUNT']).default('ITEM_PRICE_AFTER_DISCOUNT'),
  priority: z.number().int().min(0).max(1000).default(0),
  effectiveFrom: z.coerce.date(),
  effectiveTo: z.coerce.date().nullable().optional(),
  isActive: z.boolean().default(true),
}).strict();
const windowOk = (v) => !v.effectiveTo || !v.effectiveFrom || v.effectiveTo > v.effectiveFrom;
financeRouter.get('/admin/finance/commission-rules', requirePermission('commissions.view'), async (req, res) => ok(req, res, await svc.listRules()));
financeRouter.post('/admin/finance/commission-rules', requirePermission('commissions.manage'), validate({ body: rule.refine(windowOk, { message: 'The end must be after the start.', path: ['effectiveTo'] }) }), async (req, res) =>
  created(req, res, await svc.saveRule(req, null, req.valid.body)));
financeRouter.patch('/admin/finance/commission-rules/:id', requirePermission('commissions.manage'), validate({
  params: idParams, body: rule.partial().strict().refine((v) => Object.keys(v).length > 0, 'Provide at least one field to change.').refine(windowOk, { message: 'The end must be after the start.', path: ['effectiveTo'] }),
}), async (req, res) => ok(req, res, await svc.saveRule(req, req.valid.params.id, req.valid.body)));

financeRouter.get('/admin/finance/commissions', requirePermission('commissions.view'), validate({
  query: z.object({ ...paginationQuery(25), sellerId: uuid.optional(), status: z.enum(['PENDING', 'ELIGIBLE', 'SETTLED', 'VOID']).optional() }).strict(),
}), async (req, res) => listed(req, res, await svc.listCommissions(req.valid.query)));
financeRouter.post('/admin/finance/commissions/compute', requirePermission('commissions.manage'), async (req, res) => ok(req, res, await svc.computeCommissions(req)));

financeRouter.get('/admin/finance/settlements', requirePermission('settlements.view'), validate({
  query: z.object({ ...paginationQuery(25), sellerId: uuid.optional(), status: z.enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'PAID', 'FAILED', 'CANCELLED']).optional() }).strict(),
}), async (req, res) => listed(req, res, await svc.listSettlements(req.valid.query)));
financeRouter.post('/admin/finance/settlements/generate', requirePermission('settlements.approve'), validate({
  body: z.object({ periodStart: dateParam, periodEnd: dateParam }).strict().refine((v) => v.periodStart <= v.periodEnd, { message: 'The start must not be after the end.', path: ['periodStart'] }),
}), async (req, res) => created(req, res, await svc.generateSettlements(req, req.valid.body)));
financeRouter.get('/admin/finance/settlements/:id', requirePermission('settlements.view'), validate({ params: idParams }), async (req, res) => ok(req, res, await svc.getSettlement(req.valid.params.id)));
financeRouter.post('/admin/finance/settlements/:id/approve', requirePermission('settlements.approve'), validate({ params: idParams, body: z.object({ note: z.string().trim().max(500).optional() }).strict() }), async (req, res) =>
  ok(req, res, await svc.settlementAction(req, req.valid.params.id, 'approve', req.valid.body)));
financeRouter.post('/admin/finance/settlements/:id/pay', requirePermission('settlements.mark_paid'), validate({
  params: idParams, body: z.object({ utr: z.string().trim().min(6, 'Enter the bank transfer reference (UTR).').max(40) }).strict(),
}), async (req, res) => ok(req, res, await svc.settlementAction(req, req.valid.params.id, 'pay', req.valid.body)));
financeRouter.post('/admin/finance/settlements/:id/cancel', requirePermission('settlements.approve'), validate({ params: idParams, body: z.object({ note: z.string().trim().min(5).max(500) }).strict() }), async (req, res) =>
  ok(req, res, await svc.settlementAction(req, req.valid.params.id, 'cancel', req.valid.body)));

financeRouter.get('/admin/finance/payouts', requirePermission('settlements.view'), validate({
  query: z.object({ ...paginationQuery(25), sellerId: uuid.optional(), status: z.enum(['INITIATED', 'PROCESSING', 'COMPLETED', 'FAILED', 'REVERSED']).optional() }).strict(),
}), async (req, res) => listed(req, res, await svc.listPayouts(req.valid.query)));
financeRouter.get('/admin/finance/reconciliation', requirePermission('payments.reconcile'), validate({ query: period }), async (req, res) => ok(req, res, await svc.reconciliation(req.valid.query)));
