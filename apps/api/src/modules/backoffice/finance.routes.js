import { Router } from 'express';
import { requirePermission } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { payoutProvider } from '../../integrations/payouts.js';
import { created, ok, okPaginated } from '../../utils/response.js';
import { recordAudit } from '../audit/audit.service.js';
import { BASES } from '../finance/calculations.js';
import * as ledger from '../finance/ledger.service.js';
import * as payouts from '../finance/payouts.service.js';
import { financePolicy } from '../finance/policy.js';
import * as rules from '../finance/rules.service.js';
import * as settlements from '../finance/settlements.service.js';
import * as svc from './finance.service.js';
import { dateParam, idParams, paginationQuery, q, uuid, z } from './shared.js';

/**
 * Admin finance. Permissions (TRD 7.2): payments.view | payments.reconcile; commissions.view | manage (propose rules, post
 * the ledger) | approve (decide rules, never your own); settlements.view | approve (generate, approve, reject, cancel;
 * never approve your own) | mark_paid (payouts) | adjust (manual ledger adjustments).
 */
export const financeRouter = Router();
const listed = (req, res, { items, total }) => okPaginated(req, res, items, { page: req.valid.query.page, pageSize: req.valid.query.pageSize, total });
const period = z.object({ from: dateParam, to: dateParam }).strict().refine((v) => v.from <= v.to, { message: 'The start must not be after the end.', path: ['from'] });
const note = z.string().trim().max(500);
const reason = z.string().trim().min(5, 'Give a reason of at least 5 characters.').max(500);
// Bank transfer references (UTR/IMPS/NEFT/RTGS): letters and digits, stored in capitals so the same UTR cannot be typed twice.
const utr = z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9/-]{5,39}$/, 'Enter the bank transfer reference (UTR): 6 to 40 letters and digits.').transform((v) => v.toUpperCase());
const idempotencyKey = (req) => {
  const key = req.get('Idempotency-Key');
  return key && /^[A-Za-z0-9_-]{8,100}$/.test(key) ? key : null;
};

// ---- Payments and overview ----------------------------------------------------------------------------------------------

financeRouter.get('/admin/finance/payments', requirePermission('payments.view'), validate({
  query: z.object({
    ...paginationQuery(25), q, status: z.enum(['CREATED', 'PENDING', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'CANCELLED', 'EXPIRED']).optional(),
    method: z.enum(['ONLINE', 'COD']).optional(), from: dateParam.optional(), to: dateParam.optional(),
  }).strict(),
}), async (req, res) => listed(req, res, await svc.listPayments(req.valid.query)));

/** The finance terms in force, the settlement calendar, what each stage holds, and what needs attention. */
financeRouter.get('/admin/finance/overview', requirePermission('settlements.view'), async (req, res) => {
  const [policy, periods, balances, pending, notCharged, exceptions] = await Promise.all([
    financePolicy(), settlements.settlementPeriods(), ledger.sellerBalances(), rules.listRules({ status: 'PENDING_APPROVAL' }), ledger.unallocatedRefunds(), payouts.payoutExceptions(),
  ]);
  const sum = (k) => balances.reduce((n, b) => n + b[k], 0);
  const provider = payoutProvider();
  ok(req, res, {
    policy, periods,
    balances: { inHoldMinor: sum('inHoldMinor'), readyMinor: sum('readyMinor'), inSettlementMinor: sum('inSettlementMinor'), settledMinor: sum('settledMinor'), platformEarningMinor: sum('platformEarningMinor') },
    rulesAwaitingApproval: pending.length,
    refundsNotCharged: notCharged.length,
    payoutExceptions: exceptions.length,
    payoutProvider: { name: provider.name, automatic: provider.automatic, label: provider.label },
  });
});

// ---- Commission rules -------------------------------------------------------------------------------------------------

const ruleBody = z.object({
  name: z.string().trim().min(3).max(120),
  scope: z.enum(['GLOBAL', 'CATEGORY', 'SELLER']),
  categoryId: uuid.nullable().optional(),
  sellerId: uuid.nullable().optional(),
  rateBps: z.number().int().min(0).max(10_000),
  fixedFeeMinor: z.number().int().min(0).max(1_000_000).default(0),
  basis: z.enum(BASES).default('ITEM_PRICE_AFTER_DISCOUNT'),
  priority: z.number().int().min(0).max(1000).default(0),
  effectiveFrom: z.coerce.date(),
  effectiveTo: z.coerce.date().nullable().optional(),
}).strict();
const windowOk = (v) => !v.effectiveTo || !v.effectiveFrom || v.effectiveTo > v.effectiveFrom;
const ruleChange = z.object({
  name: z.string().trim().min(3).max(120).optional(), scope: z.enum(['GLOBAL', 'CATEGORY', 'SELLER']).optional(), categoryId: uuid.nullable().optional(), sellerId: uuid.nullable().optional(),
  rateBps: z.number().int().min(0).max(10_000).optional(), fixedFeeMinor: z.number().int().min(0).max(1_000_000).optional(), basis: z.enum(BASES).optional(),
  priority: z.number().int().min(0).max(1000).optional(), effectiveFrom: z.coerce.date().optional(), effectiveTo: z.coerce.date().nullable().optional(),
}).strict().refine((v) => Object.keys(v).length > 0, 'Provide at least one field to change.').refine(windowOk, { message: 'The end must be after the start.', path: ['effectiveTo'] });

financeRouter.get('/admin/finance/commission-rules', requirePermission('commissions.view'), validate({
  query: z.object({ status: z.enum(['PENDING_APPROVAL', 'ACTIVE', 'REJECTED', 'RETIRED']).optional() }).strict(),
}), async (req, res) => ok(req, res, await rules.listRules(req.valid.query)));
financeRouter.post('/admin/finance/commission-rules', requirePermission('commissions.manage'), validate({ body: ruleBody.refine(windowOk, { message: 'The end must be after the start.', path: ['effectiveTo'] }) }), async (req, res) =>
  created(req, res, await rules.proposeRule(req, req.valid.body)));
financeRouter.post('/admin/finance/commission-rules/preview', requirePermission('commissions.view'), validate({
  body: z.object({
    sellerId: uuid.nullable().optional(), categoryId: uuid.nullable().optional(), unitPriceMinor: z.number().int().min(0).max(100_000_000), quantity: z.number().int().min(1).max(10_000),
    discountMinor: z.number().int().min(0).default(0), sellerCoupon: z.boolean().default(false), taxIncludedMinor: z.number().int().min(0).default(0),
    at: z.coerce.date().optional(), includePending: z.boolean().default(false),
  }).strict(),
}), async (req, res) => ok(req, res, await rules.previewCommission(req.valid.body)));
financeRouter.patch('/admin/finance/commission-rules/:id', requirePermission('commissions.manage'), validate({ params: idParams, body: ruleChange }), async (req, res) =>
  ok(req, res, await rules.changeRule(req, req.valid.params.id, req.valid.body)));
financeRouter.get('/admin/finance/commission-rules/:id/history', requirePermission('commissions.view'), validate({ params: idParams }), async (req, res) =>
  ok(req, res, await rules.ruleHistory(req.valid.params.id)));
financeRouter.post('/admin/finance/commission-rules/:id/approve', requirePermission('commissions.approve'), validate({ params: idParams, body: z.object({ note: note.optional() }).strict() }), async (req, res) =>
  ok(req, res, await rules.decideRule(req, req.valid.params.id, 'approve', req.valid.body)));
financeRouter.post('/admin/finance/commission-rules/:id/reject', requirePermission('commissions.approve'), validate({ params: idParams, body: z.object({ note: reason }).strict() }), async (req, res) =>
  ok(req, res, await rules.decideRule(req, req.valid.params.id, 'reject', req.valid.body)));
financeRouter.post('/admin/finance/commission-rules/:id/end', requirePermission('commissions.manage'), validate({
  params: idParams, body: z.object({ effectiveTo: z.coerce.date().optional(), note: note.optional() }).strict(),
}), async (req, res) => ok(req, res, await rules.endRule(req, req.valid.params.id, req.valid.body)));

// ---- Ledger -------------------------------------------------------------------------------------------------------------

const ledgerQuery = z.object({
  ...paginationQuery(25), sellerId: uuid.optional(), q,
  status: z.enum(['PENDING', 'ELIGIBLE', 'SETTLED', 'VOID']).optional(),
  type: z.enum(['EARNING', 'SHIPPING', 'REFUND', 'ADJUSTMENT', 'REVERSAL']).optional(),
  from: dateParam.optional(), to: dateParam.optional(),
}).strict();
financeRouter.get('/admin/finance/ledger', requirePermission('commissions.view'), validate({ query: ledgerQuery }), async (req, res) => listed(req, res, await ledger.listEntries(req.valid.query)));
financeRouter.get('/admin/finance/commissions', requirePermission('commissions.view'), validate({ query: ledgerQuery }), async (req, res) => listed(req, res, await ledger.listEntries(req.valid.query)));
const post = async (req, res) => ok(req, res, await ledger.postLedger(req));
financeRouter.post('/admin/finance/ledger/post', requirePermission('commissions.manage'), post);
financeRouter.post('/admin/finance/commissions/compute', requirePermission('commissions.manage'), post);
financeRouter.get('/admin/finance/balances', requirePermission('settlements.view'), validate({ query: z.object({ sellerId: uuid.optional() }).strict() }), async (req, res) =>
  ok(req, res, await ledger.sellerBalances(req.valid.query)));
financeRouter.get('/admin/finance/refunds-not-charged', requirePermission('settlements.view'), async (req, res) => ok(req, res, await ledger.unallocatedRefunds()));

financeRouter.post('/admin/finance/adjustments', requirePermission('settlements.adjust'), validate({
  body: z.object({
    sellerId: uuid,
    amountMinor: z.number().int().min(-10_000_000).max(10_000_000).refine((v) => v !== 0, 'Enter an amount: positive to pay the seller more, negative to deduct.'),
    kind: z.enum(['CORRECTION', 'REFUND_RECOVERY', 'SHIPPING', 'PENALTY', 'GOODWILL', 'OTHER']),
    reason: z.string().trim().min(10, 'Explain the adjustment in at least 10 characters: it is shown to the seller and kept for audit.').max(500),
    orderId: uuid.nullable().optional(), refundId: uuid.nullable().optional(),
  }).strict(),
}), async (req, res) => created(req, res, await ledger.recordAdjustment(req, req.valid.body)));
financeRouter.post('/admin/finance/adjustments/:id/reverse', requirePermission('settlements.adjust'), validate({ params: idParams, body: z.object({ reason: reason }).strict() }), async (req, res) =>
  created(req, res, await ledger.reverseAdjustment(req, req.valid.params.id, req.valid.body)));

// ---- Settlements --------------------------------------------------------------------------------------------------------

const SETTLEMENT_STATUS = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'PROCESSING', 'PAID', 'FAILED', 'CANCELLED'];
financeRouter.get('/admin/finance/settlement-periods', requirePermission('settlements.view'), async (req, res) => ok(req, res, await settlements.settlementPeriods()));
financeRouter.get('/admin/finance/settlements', requirePermission('settlements.view'), validate({
  query: z.object({ ...paginationQuery(25), sellerId: uuid.optional(), status: z.enum([...SETTLEMENT_STATUS, 'OPEN']).optional(), periodStart: dateParam.optional(), periodEnd: dateParam.optional() }).strict(),
}), async (req, res) => listed(req, res, await settlements.listSettlements(req.valid.query)));
financeRouter.post('/admin/finance/settlements/generate', requirePermission('settlements.approve'), validate({
  body: z.object({ periodStart: dateParam.optional(), periodEnd: dateParam.optional() }).strict()
    .refine((v) => Boolean(v.periodStart) === Boolean(v.periodEnd), { message: 'Give both dates, or neither for the period that is due.', path: ['periodEnd'] })
    .refine((v) => !v.periodStart || v.periodStart <= v.periodEnd, { message: 'The start must not be after the end.', path: ['periodStart'] }),
}), async (req, res) => created(req, res, await settlements.generateSettlements(req, req.valid.body)));
financeRouter.get('/admin/finance/settlements/:id', requirePermission('settlements.view'), validate({ params: idParams }), async (req, res) => ok(req, res, await settlements.getSettlement(req.valid.params.id)));
financeRouter.get('/admin/finance/settlements/:id/statement', requirePermission('settlements.view'), validate({ params: idParams }), async (req, res) => {
  const st = await settlements.getSettlement(req.valid.params.id);
  await recordAudit(req, { action: 'settlement.statement_export', entityType: 'seller_settlement', entityId: st.id });
  res.setHeader('Content-Disposition', `attachment; filename="sakhi-cart-statement-${st.settlementNumber}.csv"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  return res.send(settlements.statementCsv(st));
});
financeRouter.post('/admin/finance/settlements/:id/approve', requirePermission('settlements.approve'), validate({ params: idParams, body: z.object({ note: note.optional() }).strict() }), async (req, res) =>
  ok(req, res, await settlements.settlementAction(req, req.valid.params.id, 'approve', req.valid.body)));
financeRouter.post('/admin/finance/settlements/:id/reject', requirePermission('settlements.approve'), validate({ params: idParams, body: z.object({ note: reason }).strict() }), async (req, res) =>
  ok(req, res, await settlements.settlementAction(req, req.valid.params.id, 'reject', req.valid.body)));
financeRouter.post('/admin/finance/settlements/:id/cancel', requirePermission('settlements.approve'), validate({ params: idParams, body: z.object({ note: reason }).strict() }), async (req, res) =>
  ok(req, res, await settlements.settlementAction(req, req.valid.params.id, 'cancel', req.valid.body)));
financeRouter.post('/admin/finance/settlements/:id/payout', requirePermission('settlements.mark_paid'), validate({ params: idParams, body: z.object({}).strict() }), async (req, res) =>
  created(req, res, await payouts.initiatePayout(req, req.valid.params.id, { idempotencyKey: idempotencyKey(req) })));
financeRouter.post('/admin/finance/settlements/:id/pay', requirePermission('settlements.mark_paid'), validate({ params: idParams, body: z.object({ utr }).strict() }), async (req, res) =>
  ok(req, res, await payouts.recordManualPayout(req, req.valid.params.id, { utr: req.valid.body.utr, idempotencyKey: idempotencyKey(req) })));

// ---- Payouts --------------------------------------------------------------------------------------------------------------

financeRouter.get('/admin/finance/payouts', requirePermission('settlements.view'), validate({
  query: z.object({ ...paginationQuery(25), q, sellerId: uuid.optional(), status: z.enum(['INITIATED', 'PROCESSING', 'COMPLETED', 'FAILED', 'REVERSED']).optional(), reconciled: z.enum(['yes', 'no']).optional() }).strict(),
}), async (req, res) => listed(req, res, await payouts.listPayouts(req.valid.query)));
financeRouter.get('/admin/finance/payouts/exceptions', requirePermission('settlements.view'), async (req, res) => ok(req, res, await payouts.payoutExceptions()));
financeRouter.post('/admin/finance/payouts/reconcile', requirePermission('payments.reconcile'), validate({
  body: z.object({
    statementRef: z.string().trim().min(3, 'Name the bank statement (for example HDFC-2026-12-15).').max(80),
    lines: z.array(z.object({ reference: z.string().trim().min(3).max(60), utr, amountMinor: z.number().int().positive(), paidOn: dateParam.optional() }).strict()).min(1).max(500),
  }).strict(),
}), async (req, res) => ok(req, res, await payouts.reconcilePayouts(req, req.valid.body)));
financeRouter.post('/admin/finance/payouts/:id/complete', requirePermission('settlements.mark_paid'), validate({ params: idParams, body: z.object({ utr }).strict() }), async (req, res) =>
  ok(req, res, await payouts.completePayout(req, req.valid.params.id, req.valid.body)));
financeRouter.post('/admin/finance/payouts/:id/fail', requirePermission('settlements.mark_paid'), validate({ params: idParams, body: z.object({ reason }).strict() }), async (req, res) =>
  ok(req, res, await payouts.failPayout(req, req.valid.params.id, req.valid.body)));

financeRouter.get('/admin/finance/reconciliation', requirePermission('payments.reconcile'), validate({ query: period }), async (req, res) => ok(req, res, await svc.reconciliation(req.valid.query)));
