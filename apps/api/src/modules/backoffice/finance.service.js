import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { recordAudit } from '../audit/audit.service.js';
import { like, one, page, rows } from './shared.js';

/**
 * Finance: payment transactions, commission rules and entries, seller settlements, payouts and reconciliation.
 *
 * Commission rates, the earning event and the hold period are client decisions (TRD 18). Nothing is assumed: an item with
 * no matching rule gets no commission entry and is reported as "unpriced" so finance can add a rule.
 *  - Earning event: the item's seller order is DELIVERED and the item is not cancelled or returned.
 *  - Rule choice: SELLER rule, else CATEGORY rule (the item's category or its parent), else GLOBAL; within a scope the highest
 *    priority, then the newest; only rules active and in effect at delivery.
 *  - Eligibility: an entry becomes ELIGIBLE for settlement `finance.settlement_hold_days` days after delivery (returns window).
 *  - Settlement: DRAFT (generated) -> APPROVED (by someone other than who generated it) -> PAID (payout reference recorded),
 *    or CANCELLED (its entries become eligible again).
 */

const HOLD_SETTING = 'finance.settlement_hold_days';
async function holdDays(transaction) {
  const s = await models.SystemSetting.findByPk(HOLD_SETTING, { transaction });
  return Number.isInteger(s?.value) ? s.value : 7;
}

// ---- Payments ----------------------------------------------------------------------------------------------------------

export function listPayments({ status, method, q, from, to, page: p, pageSize }) {
  const where = [];
  const r = {};
  if (status) { where.push('pay.status = :status'); r.status = status; }
  if (method) { where.push('o.payment_method = :method'); r.method = method; }
  if (q) { where.push('(o.order_number ILIKE :like OR pay.provider_payment_id ILIKE :like)'); r.like = like(q); }
  if (from) { where.push("pay.created_at >= (CAST(:from AS timestamp) AT TIME ZONE 'Asia/Kolkata')"); r.from = from; }
  if (to) { where.push("pay.created_at < ((CAST(:to AS timestamp) + interval '1 day') AT TIME ZONE 'Asia/Kolkata')"); r.to = to; }
  return page(
    'pay.id, pay.provider, pay.method, pay.status, pay.amount_minor, pay.provider_payment_id, pay.captured_at, pay.created_at, pay.failure_reason, o.id AS order_id, o.order_number, o.payment_method',
    'FROM payments pay JOIN orders o ON o.id = pay.order_id', where, r,
    {
      page: p, pageSize, orderBy: 'pay.created_at DESC, pay.id',
      map: (x) => ({
        id: x.id, provider: x.provider, method: x.method, status: x.status, amountMinor: x.amount_minor, providerPaymentId: x.provider_payment_id, capturedAt: x.captured_at,
        createdAt: x.created_at, failureReason: x.failure_reason, orderId: x.order_id, orderNumber: x.order_number, orderPaymentMethod: x.payment_method,
      }),
    },
  );
}

// ---- Commission rules -----------------------------------------------------------------------------------------------

const toRule = (r) => ({
  id: r.id, name: r.name, scope: r.scope, categoryId: r.category_id ?? r.categoryId, sellerId: r.seller_id ?? r.sellerId, categoryName: r.category_name, sellerName: r.seller_name,
  rateBps: r.rate_bps ?? r.rateBps, fixedFeeMinor: r.fixed_fee_minor ?? r.fixedFeeMinor, basis: r.basis, priority: r.priority,
  effectiveFrom: r.effective_from ?? r.effectiveFrom, effectiveTo: r.effective_to ?? r.effectiveTo, isActive: r.is_active ?? r.isActive,
});

export async function listRules() {
  const list = await rows(
    `SELECT r.*, c.name AS category_name, s.display_name AS seller_name FROM commission_rules r
       LEFT JOIN categories c ON c.id = r.category_id LEFT JOIN sellers s ON s.id = r.seller_id
      ORDER BY r.is_active DESC, CASE r.scope WHEN 'SELLER' THEN 0 WHEN 'CATEGORY' THEN 1 ELSE 2 END, r.priority DESC, r.effective_from DESC`,
  );
  return list.map(toRule);
}

export async function saveRule(req, id, input) {
  return sequelize.transaction(async (transaction) => {
    const values = {
      ...input,
      categoryId: input.scope === 'CATEGORY' ? input.categoryId : null,
      sellerId: input.scope === 'SELLER' ? input.sellerId : null,
    };
    if (input.scope && input.scope !== 'GLOBAL' && !values.categoryId && !values.sellerId) {
      throw ApiError.validation({ [input.scope === 'SELLER' ? 'sellerId' : 'categoryId']: `Choose the ${input.scope.toLowerCase()} this rule applies to.` });
    }
    let rule;
    let before = null;
    if (id) {
      rule = await models.CommissionRule.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!rule) throw ApiError.notFound('Rule not found.');
      before = toRule(rule.get({ plain: true }));
      await rule.update(Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined)), { transaction });
    } else {
      rule = await models.CommissionRule.create({ ...values, createdBy: req.auth.userId }, { transaction });
    }
    await recordAudit(req, { action: id ? 'commission_rule.update' : 'commission_rule.create', entityType: 'commission_rule', entityId: rule.id, before, after: values }, { transaction });
    return toRule(rule.get({ plain: true }));
  });
}

// ---- Commission entries ------------------------------------------------------------------------------------------------

/**
 * Creates EARNING entries for delivered items that have none, voids entries of items since returned or cancelled, and
 * marks entries ELIGIBLE once the hold period has passed. Safe to run repeatedly. Returns what it did.
 */
export async function computeCommissions(req) {
  return sequelize.transaction(async (transaction) => {
    const hold = await holdDays(transaction);
    const candidates = await rows(
      `SELECT i.id, i.seller_id, i.line_total_minor, i.unit_price_minor, i.quantity, i.discount_minor, p.category_id, c.parent_id,
              coalesce(max(s.delivered_at), so.updated_at) AS delivered_at
         FROM order_items i
         JOIN seller_orders so ON so.id = i.seller_order_id AND so.status = 'DELIVERED'
         LEFT JOIN products p ON p.id = i.product_id LEFT JOIN categories c ON c.id = p.category_id
         LEFT JOIN shipments s ON s.seller_order_id = so.id AND s.status = 'DELIVERED'
        WHERE i.status = 'ACTIVE' AND NOT EXISTS (SELECT 1 FROM commission_entries e WHERE e.order_item_id = i.id AND e.entry_type = 'EARNING')
        GROUP BY i.id, p.category_id, c.parent_id, so.updated_at`,
      {},
      transaction,
    );
    const rules = await rows('SELECT * FROM commission_rules WHERE is_active ORDER BY priority DESC, effective_from DESC', {}, transaction);
    let created = 0;
    const unpriced = [];
    for (const item of candidates) {
      const at = new Date(item.delivered_at);
      const live = rules.filter((r) => new Date(r.effective_from) <= at && (!r.effective_to || new Date(r.effective_to) > at));
      const rule = live.find((r) => r.scope === 'SELLER' && r.seller_id === item.seller_id)
        ?? live.find((r) => r.scope === 'CATEGORY' && [item.category_id, item.parent_id].includes(r.category_id))
        ?? live.find((r) => r.scope === 'GLOBAL');
      if (!rule) { unpriced.push(item.id); continue; }
      const gross = rule.basis === 'ITEM_PRICE' ? item.unit_price_minor * item.quantity : item.line_total_minor;
      const commission = Math.min(Math.round((gross * rule.rate_bps) / 10_000) + rule.fixed_fee_minor * item.quantity, gross);
      const eligibleAt = new Date(at.getTime() + hold * 86_400_000);
      await models.CommissionEntry.create({
        orderItemId: item.id, sellerId: item.seller_id, entryType: 'EARNING', commissionRuleId: rule.id,
        ruleSnapshot: { name: rule.name, scope: rule.scope, rateBps: rule.rate_bps, fixedFeeMinor: rule.fixed_fee_minor, basis: rule.basis },
        grossMinor: gross, commissionMinor: commission, adjustmentMinor: 0, netMinor: gross - commission,
        status: eligibleAt <= new Date() ? 'ELIGIBLE' : 'PENDING', earnedAt: at, eligibleAt, createdBy: req.auth.userId,
      }, { transaction });
      created += 1;
    }
    const [, voided] = await sequelize.query(
      `UPDATE commission_entries e SET status = 'VOID', note = 'Item returned or cancelled before settlement'
         FROM order_items i WHERE i.id = e.order_item_id AND e.status IN ('PENDING','ELIGIBLE') AND i.status <> 'ACTIVE'`,
      { transaction },
    );
    const [, eligible] = await sequelize.query("UPDATE commission_entries SET status = 'ELIGIBLE' WHERE status = 'PENDING' AND eligible_at <= now()", { transaction });
    const result = { created, unpriced: unpriced.length, voided: voided?.rowCount ?? 0, madeEligible: eligible?.rowCount ?? 0, holdDays: hold };
    await recordAudit(req, { action: 'commission.compute', entityType: 'commission_entry', after: result }, { transaction });
    return result;
  });
}

export function listCommissions({ sellerId, status, page: p, pageSize }) {
  const where = [];
  const r = {};
  if (sellerId) { where.push('e.seller_id = :sellerId'); r.sellerId = sellerId; }
  if (status) { where.push('e.status = :status'); r.status = status; }
  return page(
    'e.id, e.entry_type, e.status, e.gross_minor, e.commission_minor, e.adjustment_minor, e.net_minor, e.rule_snapshot, e.earned_at, e.eligible_at, e.note, s.display_name AS seller, i.title_snapshot, o.order_number, o.id AS order_id',
    'FROM commission_entries e JOIN sellers s ON s.id = e.seller_id JOIN order_items i ON i.id = e.order_item_id JOIN orders o ON o.id = i.order_id', where, r,
    {
      page: p, pageSize, orderBy: 'e.earned_at DESC, e.id',
      map: (x) => ({
        id: x.id, type: x.entry_type, status: x.status, grossMinor: x.gross_minor, commissionMinor: x.commission_minor, adjustmentMinor: x.adjustment_minor, netMinor: x.net_minor,
        rule: x.rule_snapshot, earnedAt: x.earned_at, eligibleAt: x.eligible_at, note: x.note, seller: x.seller, item: x.title_snapshot, orderId: x.order_id, orderNumber: x.order_number,
      }),
    },
  );
}

// ---- Settlements and payouts -----------------------------------------------------------------------------------------

const toSettlement = (s) => ({
  id: s.id, settlementNumber: s.settlement_number, sellerId: s.seller_id, seller: s.seller_name, periodStart: s.period_start, periodEnd: s.period_end,
  grossMinor: Number(s.gross_minor), commissionMinor: Number(s.commission_minor), adjustmentMinor: Number(s.adjustment_minor), netMinor: Number(s.net_minor),
  status: s.status, approvedBy: s.approved_by_name ?? null, approvedAt: s.approved_at, paidAt: s.paid_at, payoutReference: s.payout_reference, note: s.note,
  createdBy: s.created_by_name ?? null, createdById: s.created_by, createdAt: s.created_at, items: s.items ?? undefined,
});
const SETTLEMENT_SELECT = `s.*, sel.display_name AS seller_name, a.full_name AS approved_by_name, c.full_name AS created_by_name,
  (SELECT count(*)::int FROM settlement_items si WHERE si.settlement_id = s.id) AS items`;
const SETTLEMENT_FROM = 'FROM seller_settlements s JOIN sellers sel ON sel.id = s.seller_id LEFT JOIN users a ON a.id = s.approved_by LEFT JOIN users c ON c.id = s.created_by';

export function listSettlements({ status, sellerId, page: p, pageSize }) {
  const where = [];
  const r = {};
  if (status) { where.push('s.status = :status'); r.status = status; }
  if (sellerId) { where.push('s.seller_id = :sellerId'); r.sellerId = sellerId; }
  return page(SETTLEMENT_SELECT, SETTLEMENT_FROM, where, r, { page: p, pageSize, orderBy: 's.period_end DESC, s.created_at DESC, s.id', map: toSettlement });
}

/** One DRAFT settlement per seller with eligible earnings in the period (by earning date, India time). */
export async function generateSettlements(req, { periodStart, periodEnd }) {
  return sequelize.transaction(async (transaction) => {
    const groups = await rows(
      `SELECT e.seller_id, array_agg(e.id) AS ids, sum(e.gross_minor)::bigint AS gross, sum(e.commission_minor)::bigint AS commission, sum(e.adjustment_minor)::bigint AS adjustment, sum(e.net_minor)::bigint AS net
         FROM commission_entries e
        WHERE e.status = 'ELIGIBLE' AND NOT EXISTS (SELECT 1 FROM settlement_items si WHERE si.commission_entry_id = e.id)
          AND e.earned_at >= (CAST(:periodStart AS timestamp) AT TIME ZONE 'Asia/Kolkata')
          AND e.earned_at < ((CAST(:periodEnd AS timestamp) + interval '1 day') AT TIME ZONE 'Asia/Kolkata')
        GROUP BY e.seller_id`,
      { periodStart, periodEnd },
      transaction,
    );
    const created = [];
    for (const g of groups) {
      const exists = await models.SellerSettlement.findOne({ where: { sellerId: g.seller_id, periodStart, periodEnd }, transaction });
      if (exists) continue;
      const settlement = await models.SellerSettlement.create({
        settlementNumber: `ST-${periodEnd.replace(/-/g, '')}-${g.seller_id.slice(0, 8).toUpperCase()}`, sellerId: g.seller_id, periodStart, periodEnd,
        grossMinor: Number(g.gross), commissionMinor: Number(g.commission), adjustmentMinor: Number(g.adjustment), netMinor: Number(g.net), status: 'DRAFT', createdBy: req.auth.userId,
      }, { transaction });
      const entries = await models.CommissionEntry.findAll({ where: { id: g.ids }, transaction });
      await models.SettlementItem.bulkCreate(entries.map((e) => ({ settlementId: settlement.id, commissionEntryId: e.id, amountMinor: e.netMinor })), { transaction });
      created.push(settlement.id);
    }
    await recordAudit(req, { action: 'settlement.generate', entityType: 'seller_settlement', after: { periodStart, periodEnd, created: created.length } }, { transaction });
    return { created: created.length, ids: created };
  });
}

export async function getSettlement(id) {
  const s = await one(`SELECT ${SETTLEMENT_SELECT} ${SETTLEMENT_FROM} WHERE s.id = :id`, { id });
  if (!s) throw ApiError.notFound('Settlement not found.');
  const [items, payouts, bank] = await Promise.all([
    rows(
      `SELECT e.id, e.gross_minor, e.commission_minor, e.net_minor, e.earned_at, i.title_snapshot, i.quantity, o.order_number, o.id AS order_id
         FROM settlement_items si JOIN commission_entries e ON e.id = si.commission_entry_id JOIN order_items i ON i.id = e.order_item_id JOIN orders o ON o.id = i.order_id
        WHERE si.settlement_id = :id ORDER BY e.earned_at`,
      { id },
    ),
    rows('SELECT p.*, u.full_name AS initiated_by_name FROM payout_transactions p LEFT JOIN users u ON u.id = p.initiated_by WHERE p.settlement_id = :id ORDER BY p.created_at', { id }),
    one("SELECT bank_name, account_holder_name, account_last4, ifsc, verification_status FROM seller_bank_accounts WHERE seller_id = :sid AND is_primary", { sid: s.seller_id }),
  ]);
  return {
    ...toSettlement(s),
    items: items.map((i) => ({ id: i.id, item: i.title_snapshot, quantity: i.quantity, orderId: i.order_id, orderNumber: i.order_number, grossMinor: i.gross_minor, commissionMinor: i.commission_minor, netMinor: i.net_minor, earnedAt: i.earned_at })),
    payouts: payouts.map(toPayout),
    bank: bank && { bankName: bank.bank_name, accountHolderName: bank.account_holder_name, accountLast4: bank.account_last4, ifsc: bank.ifsc, verificationStatus: bank.verification_status },
  };
}

const toPayout = (p) => ({
  id: p.id, settlementId: p.settlement_id, amountMinor: Number(p.amount_minor), status: p.status, provider: p.provider, reference: p.provider_reference, utr: p.utr,
  failureReason: p.failure_reason, initiatedBy: p.initiated_by_name ?? null, initiatedAt: p.initiated_at, completedAt: p.completed_at,
  settlementNumber: p.settlement_number, seller: p.seller_name,
});

export async function settlementAction(req, id, action, { note, utr } = {}) {
  const userId = req.auth.userId;
  return sequelize.transaction(async (transaction) => {
    const s = await models.SellerSettlement.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!s) throw ApiError.notFound('Settlement not found.');
    const before = s.status;
    const now = new Date();
    if (action === 'approve') {
      if (!['DRAFT', 'PENDING_APPROVAL'].includes(s.status)) throw ApiError.conflict('Only a draft settlement can be approved.');
      if (s.createdBy === userId) throw new ApiError(403, 'SEPARATION_OF_DUTIES', 'Someone else must approve a settlement you generated.');
      if (Number(s.netMinor) <= 0) throw ApiError.conflict('There is nothing to pay in this settlement.');
      await s.update({ status: 'APPROVED', approvedBy: userId, approvedAt: now, note: note ?? s.note }, { transaction });
    } else if (action === 'pay') {
      if (s.status !== 'APPROVED') throw ApiError.conflict('Approve the settlement before paying it.');
      const bank = await models.SellerBankAccount.findOne({ where: { sellerId: s.sellerId, isPrimary: true }, transaction });
      if (!bank) throw new ApiError(409, 'NO_BANK_ACCOUNT', 'The seller has no bank account on file.');
      if (bank.verificationStatus !== 'VERIFIED') throw new ApiError(409, 'BANK_NOT_VERIFIED', 'The seller\'s bank account is not verified. Verify the bank proof first.');
      await models.PayoutTransaction.create({
        settlementId: id, sellerBankAccountId: bank.id, amountMinor: s.netMinor, status: 'COMPLETED', provider: 'MANUAL', utr, providerReference: utr,
        initiatedBy: userId, initiatedAt: now, completedAt: now,
      }, { transaction });
      await s.update({ status: 'PAID', paidAt: now, payoutReference: utr }, { transaction });
      await sequelize.query("UPDATE commission_entries SET status = 'SETTLED' WHERE id IN (SELECT commission_entry_id FROM settlement_items WHERE settlement_id = :id)", { replacements: { id }, transaction });
    } else if (action === 'cancel') {
      if (!['DRAFT', 'PENDING_APPROVAL', 'APPROVED'].includes(s.status)) throw ApiError.conflict('A paid settlement cannot be cancelled.');
      await models.SettlementItem.destroy({ where: { settlementId: id }, transaction });
      await s.update({ status: 'CANCELLED', note }, { transaction });
    }
    await recordAudit(req, { action: `settlement.${action}`, entityType: 'seller_settlement', entityId: id, before: { status: before }, after: { status: s.status, note, utr } }, { transaction });
    return getSettlementInTx(id, transaction);
  });
}
const getSettlementInTx = async (id, transaction) => toSettlement(await one(`SELECT ${SETTLEMENT_SELECT} ${SETTLEMENT_FROM} WHERE s.id = :id`, { id }, transaction));

export function listPayouts({ sellerId, status, page: p, pageSize }) {
  const where = [];
  const r = {};
  if (sellerId) { where.push('s.seller_id = :sellerId'); r.sellerId = sellerId; }
  if (status) { where.push('p.status = :status'); r.status = status; }
  return page(
    'p.*, s.settlement_number, sel.display_name AS seller_name, u.full_name AS initiated_by_name',
    'FROM payout_transactions p JOIN seller_settlements s ON s.id = p.settlement_id JOIN sellers sel ON sel.id = s.seller_id LEFT JOIN users u ON u.id = p.initiated_by',
    where, r, { page: p, pageSize, orderBy: 'p.initiated_at DESC, p.id', map: toPayout },
  );
}

// ---- Reconciliation ------------------------------------------------------------------------------------------------

/**
 * Money in and out for a period, and the exceptions finance must look at: paid orders without a captured payment,
 * captured payments that do not match the order total, cancelled paid orders with nothing refunded, refunds still open.
 */
export async function reconciliation({ from, to }) {
  const p = { from, to };
  const inPeriod = (col) => `${col} >= (CAST(:from AS timestamp) AT TIME ZONE 'Asia/Kolkata') AND ${col} < ((CAST(:to AS timestamp) + interval '1 day') AT TIME ZONE 'Asia/Kolkata')`;
  const [totals, exceptions] = await Promise.all([
    one(
      `SELECT
         (SELECT coalesce(sum(total_minor), 0) FROM orders WHERE placed_at IS NOT NULL AND status <> 'CANCELLED' AND ${inPeriod('placed_at')})::bigint AS order_value,
         (SELECT count(*) FROM orders WHERE placed_at IS NOT NULL AND ${inPeriod('placed_at')})::int AS orders,
         (SELECT coalesce(sum(amount_minor), 0) FROM payments WHERE status = 'CAPTURED' AND ${inPeriod('captured_at')})::bigint AS captured,
         (SELECT coalesce(sum(amount_minor), 0) FROM refunds WHERE status = 'COMPLETED' AND ${inPeriod('completed_at')})::bigint AS refunded,
         (SELECT coalesce(sum(total_minor), 0) FROM orders WHERE payment_status = 'COD_PENDING' AND status <> 'CANCELLED' AND ${inPeriod('placed_at')})::bigint AS cod_outstanding,
         (SELECT coalesce(sum(commission_minor), 0) FROM commission_entries WHERE status <> 'VOID' AND ${inPeriod('earned_at')})::bigint AS commission,
         (SELECT coalesce(sum(amount_minor), 0) FROM payout_transactions WHERE status = 'COMPLETED' AND ${inPeriod('completed_at')})::bigint AS paid_out`,
      p,
    ),
    rows(
      `SELECT 'PAID_WITHOUT_CAPTURE' AS kind, o.id AS order_id, o.order_number, o.total_minor AS expected, 0 AS actual
         FROM orders o WHERE o.payment_status = 'PAID' AND ${inPeriod('o.placed_at')}
          AND NOT EXISTS (SELECT 1 FROM payments pay WHERE pay.order_id = o.id AND pay.status = 'CAPTURED')
       UNION ALL
       SELECT 'AMOUNT_MISMATCH', o.id, o.order_number, o.total_minor, sum(pay.amount_minor)::int
         FROM orders o JOIN payments pay ON pay.order_id = o.id AND pay.status = 'CAPTURED' WHERE ${inPeriod('o.placed_at')}
        GROUP BY o.id HAVING sum(pay.amount_minor) <> o.total_minor
       UNION ALL
       SELECT 'CANCELLED_NOT_REFUNDED', o.id, o.order_number, (SELECT coalesce(sum(amount_minor), 0) FROM payments WHERE order_id = o.id AND status = 'CAPTURED')::int,
              (SELECT coalesce(sum(amount_minor), 0) FROM refunds WHERE order_id = o.id AND status = 'COMPLETED')::int
         FROM orders o WHERE o.status = 'CANCELLED' AND ${inPeriod('o.placed_at')}
          AND (SELECT coalesce(sum(amount_minor), 0) FROM payments WHERE order_id = o.id AND status = 'CAPTURED')
            > (SELECT coalesce(sum(amount_minor), 0) FROM refunds WHERE order_id = o.id AND status = 'COMPLETED')
       UNION ALL
       SELECT 'REFUND_OPEN', o.id, o.order_number, rf.amount_minor, 0
         FROM refunds rf JOIN orders o ON o.id = rf.order_id WHERE rf.status IN ('REQUESTED','APPROVED','PROCESSING') AND ${inPeriod('rf.created_at')}
       ORDER BY 1, 3`,
      p,
    ),
  ]);
  const n = (v) => Number(v);
  return {
    period: { from, to, timezone: 'Asia/Kolkata' },
    orders: totals.orders,
    orderValueMinor: n(totals.order_value),
    capturedMinor: n(totals.captured),
    refundedMinor: n(totals.refunded),
    netCollectedMinor: n(totals.captured) - n(totals.refunded),
    codOutstandingMinor: n(totals.cod_outstanding),
    commissionMinor: n(totals.commission),
    paidOutMinor: n(totals.paid_out),
    exceptions: exceptions.map((e) => ({ kind: e.kind, orderId: e.order_id, orderNumber: e.order_number, expectedMinor: n(e.expected), actualMinor: n(e.actual) })),
  };
}
