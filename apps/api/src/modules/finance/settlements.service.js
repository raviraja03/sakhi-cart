import { Op } from 'sequelize';
import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { recordAudit } from '../audit/audit.service.js';
import { one, page, rows } from '../backoffice/shared.js';
import { toCsv } from '../backoffice/reports.service.js';
import { duePeriod, indiaToday, periodContaining, recentPeriods, settlementTotals } from './calculations.js';
import { ENTRY_COLUMNS, toEntry } from './ledger.service.js';
import { financePolicy } from './policy.js';
import { notify } from '../notifications/notify.service.js';

/**
 * Seller settlements. One per seller and period (the `finance.settlement_cycle`), holding every ELIGIBLE ledger entry
 * not yet in a live settlement whose hold period ended by the end of the period: sales, shipping, refunds (deducted) and
 * adjustments. Older entries that became eligible late are included too, so nothing is ever stranded.
 *
 *   PENDING_APPROVAL -> APPROVED (someone other than the generator) -> PROCESSING (payout sent) -> PAID
 *                    -> REJECTED (reason)                              PROCESSING -> FAILED -> PROCESSING (sent again)
 *   APPROVED or FAILED -> CANCELLED (reason)
 *
 * A settlement's amounts are fixed when it is generated (the database refuses changes). Rejecting or cancelling it
 * releases its lines, which go into the next settlement; the settlement itself stays as history.
 * Sellers owed nothing (net <= 0, e.g. refunds larger than sales) or less than `finance.minimum_payout_minor` are
 * carried forward to the next period.
 */

const n = (v) => Number(v ?? 0);
const LIVE = "status NOT IN ('CANCELLED','REJECTED')";

export const toSettlement = (s) => ({
  id: s.id, settlementNumber: s.settlement_number, sellerId: s.seller_id, seller: s.seller_name ?? undefined, periodStart: s.period_start, periodEnd: s.period_end,
  grossMinor: n(s.gross_minor), discountMinor: n(s.discount_minor), commissionMinor: n(s.commission_minor), refundMinor: n(s.refund_minor),
  adjustmentMinor: n(s.adjustment_minor), netMinor: n(s.net_minor), platformDiscountMinor: n(s.platform_discount_minor), platformEarningMinor: n(s.platform_earning_minor),
  entryCount: s.entry_count, status: s.status, terms: s.terms,
  createdBy: s.created_by_name ?? null, createdById: s.created_by, createdAt: s.created_at,
  approvedBy: s.approved_by_name ?? null, approvedAt: s.approved_at,
  rejectedBy: s.rejected_by_name ?? null, rejectedAt: s.rejected_at, rejectionReason: s.rejection_reason,
  cancelledBy: s.cancelled_by_name ?? null, cancelledAt: s.cancelled_at,
  paidAt: s.paid_at, payoutReference: s.payout_reference, note: s.note,
});
const SETTLEMENT_SELECT = `s.*, sel.display_name AS seller_name, a.full_name AS approved_by_name, c.full_name AS created_by_name,
  rj.full_name AS rejected_by_name, cx.full_name AS cancelled_by_name`;
const SETTLEMENT_FROM = `FROM seller_settlements s JOIN sellers sel ON sel.id = s.seller_id LEFT JOIN users a ON a.id = s.approved_by
  LEFT JOIN users c ON c.id = s.created_by LEFT JOIN users rj ON rj.id = s.rejected_by LEFT JOIN users cx ON cx.id = s.cancelled_by`;

export function listSettlements({ status, sellerId, periodStart, periodEnd, page: p, pageSize }) {
  const where = [];
  const r = {};
  if (status === 'OPEN') where.push("s.status IN ('DRAFT','PENDING_APPROVAL','APPROVED','PROCESSING','FAILED')");
  else if (status) { where.push('s.status = :status'); r.status = status; }
  if (sellerId) { where.push('s.seller_id = :sellerId'); r.sellerId = sellerId; }
  if (periodStart) { where.push('s.period_start = :periodStart'); r.periodStart = periodStart; }
  if (periodEnd) { where.push('s.period_end = :periodEnd'); r.periodEnd = periodEnd; }
  return page(SETTLEMENT_SELECT, SETTLEMENT_FROM, where, r, { page: p, pageSize, orderBy: 's.period_end DESC, s.created_at DESC, s.id', map: toSettlement });
}

/** The cycle, the period due for settlement, recent periods with what was generated, and what is ready to settle now. */
export async function settlementPeriods() {
  const policy = await financePolicy();
  const today = indiaToday();
  const periods = recentPeriods(today, policy.cycle, 8);
  const [generated, ready, open] = await Promise.all([
    rows(
      `SELECT period_start, period_end, count(*)::int AS settlements, coalesce(sum(net_minor), 0)::bigint AS net,
              count(*) FILTER (WHERE status = 'PAID')::int AS paid
         FROM seller_settlements WHERE ${LIVE} GROUP BY period_start, period_end`,
    ),
    one(
      `SELECT count(DISTINCT e.seller_id)::int AS sellers, coalesce(sum(e.net_minor), 0)::bigint AS net FROM commission_entries e
        WHERE e.status = 'ELIGIBLE' AND NOT EXISTS (SELECT 1 FROM settlement_items si WHERE si.commission_entry_id = e.id AND si.active)`,
    ),
    one(`SELECT count(*) FILTER (WHERE status IN ('DRAFT','PENDING_APPROVAL'))::int AS to_approve, count(*) FILTER (WHERE status = 'APPROVED')::int AS to_pay,
                count(*) FILTER (WHERE status = 'PROCESSING')::int AS processing, count(*) FILTER (WHERE status = 'FAILED')::int AS failed FROM seller_settlements`),
  ]);
  const key = (s, e) => `${String(s).slice(0, 10)}|${String(e).slice(0, 10)}`;
  const byPeriod = new Map(generated.map((g) => [key(g.period_start, g.period_end), g]));
  return {
    cycle: policy.cycle, holdDays: policy.holdDays, minimumPayoutMinor: policy.minimumPayoutMinor,
    due: periods[0], current: periodContaining(today, policy.cycle),
    periods: periods.map((p) => {
      const g = byPeriod.get(key(p.periodStart, p.periodEnd));
      return { ...p, settlements: g?.settlements ?? 0, netMinor: n(g?.net), paid: g?.paid ?? 0 };
    }),
    ready: { sellers: ready.sellers, netMinor: n(ready.net) },
    open: { toApprove: open.to_approve, toPay: open.to_pay, processing: open.processing, failed: open.failed },
  };
}

const ENTRY_FOR_TOTALS = (e) => ({
  entryType: e.entry_type, grossMinor: e.gross_minor, discountMinor: e.discount_minor, commissionMinor: e.commission_minor,
  adjustmentMinor: e.adjustment_minor, netMinor: e.net_minor, platformDiscountMinor: e.platform_discount_minor,
});

/**
 * Generates a PENDING_APPROVAL settlement for every seller with an amount to pay in the period (default: the last period
 * that has ended). Safe to repeat: a seller who already has a live settlement for the period is skipped.
 */
export async function generateSettlements(req, { periodStart, periodEnd } = {}) {
  const policy = await financePolicy();
  const today = indiaToday();
  const period = periodStart && periodEnd ? { periodStart, periodEnd } : duePeriod(today, policy.cycle);
  if (period.periodStart > period.periodEnd) throw ApiError.validation({ periodStart: 'The start must not be after the end.' });
  if (period.periodEnd > today) throw ApiError.validation({ periodEnd: 'A settlement period cannot end in the future.' });
  return sequelize.transaction(async (transaction) => {
    await sequelize.query("SELECT pg_advisory_xact_lock(hashtext('finance.settlements'))", { transaction });
    const entries = await rows(
      `SELECT e.* FROM commission_entries e
        WHERE e.status = 'ELIGIBLE'
          AND e.eligible_at < least(now(), (CAST(:periodEnd AS timestamp) + interval '1 day') AT TIME ZONE 'Asia/Kolkata')
          AND NOT EXISTS (SELECT 1 FROM settlement_items si WHERE si.commission_entry_id = e.id AND si.active)
        ORDER BY e.seller_id, e.earned_at, e.id
        FOR UPDATE OF e`,
      { periodEnd: period.periodEnd },
      transaction,
    );
    const bySeller = new Map();
    for (const e of entries) bySeller.set(e.seller_id, [...(bySeller.get(e.seller_id) ?? []), e]);
    const sellers = bySeller.size
      ? new Map((await models.Seller.findAll({ where: { id: [...bySeller.keys()] }, attributes: ['id', 'displayName', 'status'], transaction })).map((s) => [s.id, s]))
      : new Map();
    const terms = { cycle: policy.cycle, holdDays: policy.holdDays, minimumPayoutMinor: policy.minimumPayoutMinor, platformCouponFundedBy: policy.platformCouponFundedBy, refundCommission: policy.refundCommission, shippingToSeller: policy.shippingToSeller };
    const created = [];
    const skipped = [];
    for (const [sellerId, list] of bySeller) {
      const seller = sellers.get(sellerId);
      const totals = settlementTotals(list.map(ENTRY_FOR_TOTALS));
      const skip = (reason) => skipped.push({ sellerId, seller: seller?.displayName, reason, netMinor: totals.netMinor, entries: totals.entryCount });
      const exists = await models.SellerSettlement.count({ where: { sellerId, periodStart: period.periodStart, periodEnd: period.periodEnd, status: { [Op.notIn]: ['CANCELLED', 'REJECTED'] } }, transaction });
      if (exists) { skip('ALREADY_GENERATED'); continue; }
      if (totals.netMinor <= 0) { skip('NOTHING_TO_PAY'); continue; }
      if (totals.netMinor < policy.minimumPayoutMinor) { skip('BELOW_MINIMUM'); continue; }
      const [{ seq }] = await rows("SELECT nextval('settlement_number_seq')::text AS seq", {}, transaction);
      const settlement = await models.SellerSettlement.create({
        settlementNumber: `ST-${period.periodEnd.replace(/-/g, '')}-${seq}`, sellerId, periodStart: period.periodStart, periodEnd: period.periodEnd,
        grossMinor: totals.grossMinor, discountMinor: totals.discountMinor, commissionMinor: totals.commissionMinor, refundMinor: totals.refundMinor,
        adjustmentMinor: totals.adjustmentMinor, netMinor: totals.netMinor, platformDiscountMinor: totals.platformDiscountMinor, platformEarningMinor: totals.platformEarningMinor,
        entryCount: totals.entryCount, terms, status: 'PENDING_APPROVAL', createdBy: req.auth.userId,
      }, { transaction });
      await models.SettlementItem.bulkCreate(list.map((e) => ({ settlementId: settlement.id, commissionEntryId: e.id, amountMinor: e.net_minor, active: true })), { transaction });
      created.push(settlement.id);
    }
    await recordAudit(req, { action: 'settlement.generate', entityType: 'seller_settlement', after: { ...period, created: created.length, skipped } }, { transaction });
    return { period, created: created.length, ids: created, skipped };
  });
}

/**
 * The settlement statement: totals, every line (sales, shipping, refunds, adjustments), payouts, the bank account it is
 * paid to (masked), and the history of decisions. `sellerId` limits it to one seller (the seller portal).
 */
export async function getSettlement(id, { sellerId = null } = {}) {
  const s = await one(`SELECT ${SETTLEMENT_SELECT} ${SETTLEMENT_FROM} WHERE s.id = :id ${sellerId ? 'AND s.seller_id = :sellerId' : ''}`, { id, sellerId });
  if (!s) throw ApiError.notFound('Settlement not found.');
  const [lines, payouts, bank, history] = await Promise.all([
    rows(
      `SELECT ${ENTRY_COLUMNS}, si.active AS line_active, u.full_name AS created_by_name
         FROM settlement_items si JOIN commission_entries e ON e.id = si.commission_entry_id
         LEFT JOIN order_items i ON i.id = e.order_item_id LEFT JOIN orders o ON o.id = e.order_id LEFT JOIN users u ON u.id = e.created_by
        WHERE si.settlement_id = :id ORDER BY CASE e.entry_type WHEN 'EARNING' THEN 0 WHEN 'SHIPPING' THEN 1 WHEN 'REFUND' THEN 2 ELSE 3 END, e.earned_at, e.id`,
      { id },
    ),
    rows('SELECT p.*, u.full_name AS initiated_by_name, cu.full_name AS completed_by_name, ru.full_name AS reconciled_by_name FROM payout_transactions p LEFT JOIN users u ON u.id = p.initiated_by LEFT JOIN users cu ON cu.id = p.completed_by LEFT JOIN users ru ON ru.id = p.reconciled_by WHERE p.settlement_id = :id ORDER BY p.attempt', { id }),
    one('SELECT bank_name, account_holder_name, account_last4, ifsc, verification_status FROM seller_bank_accounts WHERE seller_id = :sid AND is_primary', { sid: s.seller_id }),
    sellerId ? [] : rows(
      `SELECT a.action, a.after_data, a.created_at, u.full_name AS actor FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id
        WHERE (a.entity_type = 'seller_settlement' AND a.entity_id = :id) OR (a.entity_type = 'payout_transaction' AND a.entity_id IN (SELECT id FROM payout_transactions WHERE settlement_id = :id))
        ORDER BY a.created_at`,
      { id },
    ),
  ]);
  const entries = lines.map((l) => ({ ...toEntry(l), lineActive: l.line_active, createdBy: sellerId ? undefined : l.created_by_name }));
  return {
    ...toSettlement(s),
    seller: s.seller_name,
    lines: entries,
    sections: {
      sales: entries.filter((e) => e.type === 'EARNING'), shipping: entries.filter((e) => e.type === 'SHIPPING'),
      refunds: entries.filter((e) => e.type === 'REFUND'), adjustments: entries.filter((e) => ['ADJUSTMENT', 'REVERSAL'].includes(e.type)),
    },
    payouts: payouts.map((p) => toPayout(p, { forSeller: Boolean(sellerId) })),
    bank: bank && { bankName: bank.bank_name, accountHolderName: bank.account_holder_name, accountLast4: bank.account_last4, ifsc: sellerId ? undefined : bank.ifsc, verificationStatus: bank.verification_status },
    history: history.map((h) => ({ action: h.action, at: h.created_at, by: h.actor, detail: h.after_data })),
  };
}

export const toPayout = (p, { forSeller = false } = {}) => ({
  id: p.id, settlementId: p.settlement_id, settlementNumber: p.settlement_number, seller: p.seller_name, attempt: p.attempt, amountMinor: n(p.amount_minor), status: p.status,
  provider: p.provider, reference: p.provider_reference, utr: p.utr, failureReason: p.failure_reason, initiatedAt: p.initiated_at, completedAt: p.completed_at, failedAt: p.failed_at,
  bank: p.bank_snapshot ? { bankName: p.bank_snapshot.bankName, accountLast4: p.bank_snapshot.accountLast4 } : null,
  ...(forSeller ? {} : {
    initiatedBy: p.initiated_by_name ?? null, completedBy: p.completed_by_name ?? null, reconciledAt: p.reconciled_at, reconciledBy: p.reconciled_by_name ?? null,
    reconciliationRef: p.reconciliation_ref, idempotencyKey: p.idempotency_key,
  }),
});

async function releaseLines(id, transaction) {
  await models.SettlementItem.update({ active: false }, { where: { settlementId: id, active: true }, transaction });
}

/** approve | reject | cancel. Approval re-checks the settlement against its ledger lines before money can move. */
export async function settlementAction(req, id, action, { note } = {}) {
  const userId = req.auth.userId;
  return sequelize.transaction(async (transaction) => {
    const s = await models.SellerSettlement.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!s) throw ApiError.notFound('Settlement not found.');
    const before = s.status;
    const now = new Date();
    if (action === 'approve') {
      if (!['DRAFT', 'PENDING_APPROVAL'].includes(s.status)) throw ApiError.conflict('Only a settlement waiting for approval can be approved.');
      if (s.createdBy === userId) throw new ApiError(403, 'SEPARATION_OF_DUTIES', 'Someone else must approve a settlement you generated.');
      if (Number(s.netMinor) <= 0) throw ApiError.conflict('There is nothing to pay in this settlement.');
      const lines = await rows(
        `SELECT e.* FROM settlement_items si JOIN commission_entries e ON e.id = si.commission_entry_id WHERE si.settlement_id = :id AND si.active`,
        { id },
        transaction,
      );
      const totals = settlementTotals(lines.map(ENTRY_FOR_TOTALS));
      if (totals.netMinor !== Number(s.netMinor) || totals.entryCount !== s.entryCount || lines.some((l) => l.seller_id !== s.sellerId || l.status !== 'ELIGIBLE')) {
        throw new ApiError(409, 'TOTALS_MISMATCH', 'This settlement no longer matches its ledger lines. Reject it and generate it again.');
      }
      await s.update({ status: 'APPROVED', approvedBy: userId, approvedAt: now, note: note ?? s.note }, { transaction });
    } else if (action === 'reject') {
      if (!['DRAFT', 'PENDING_APPROVAL'].includes(s.status)) throw ApiError.conflict('Only a settlement waiting for approval can be rejected. Cancel an approved one instead.');
      await releaseLines(id, transaction);
      await s.update({ status: 'REJECTED', rejectedBy: userId, rejectedAt: now, rejectionReason: note }, { transaction });
    } else if (action === 'cancel') {
      if (!['APPROVED', 'FAILED'].includes(s.status)) {
        throw ApiError.conflict(['PROCESSING', 'PAID'].includes(s.status) ? 'A payout is in progress or done: it cannot be cancelled.' : 'Reject a settlement that is waiting for approval instead.');
      }
      const live = await models.PayoutTransaction.count({ where: { settlementId: id, status: ['INITIATED', 'PROCESSING', 'COMPLETED'] }, transaction });
      if (live) throw ApiError.conflict('This settlement has a live payout.');
      await releaseLines(id, transaction);
      await s.update({ status: 'CANCELLED', cancelledBy: userId, cancelledAt: now, note }, { transaction });
    } else {
      throw ApiError.notFound();
    }
    await recordAudit(req, { action: `settlement.${action}`, entityType: 'seller_settlement', entityId: id, before: { status: before }, after: { status: s.status, note } }, { transaction });
    // The seller hears about approval and payment; rejection and cancellation are internal corrections before any money moves.
    if (action === 'approve') await notify('settlement.updated', { settlementId: id, status: 'APPROVED' }, transaction);
    return toSettlement(await one(`SELECT ${SETTLEMENT_SELECT} ${SETTLEMENT_FROM} WHERE s.id = :id`, { id }, transaction));
  });
}

// ---- Statement export ------------------------------------------------------------------------------------------------

const LINE_LABEL = { EARNING: 'Sale', SHIPPING: 'Delivery charge', REFUND: 'Refund', ADJUSTMENT: 'Adjustment', REVERSAL: 'Adjustment reversed' };

/** A settlement statement as CSV: one row per line, then the totals. Same safe CSV as the reports (BOM, no formulas). */
export function statementCsv(st) {
  const columns = [
    ['date', 'Date'], ['type', 'Type'], ['order', 'Order'], ['item', 'Item or reason'], ['gross', 'Gross', 'money'], ['discount', 'Seller discount', 'money'],
    ['commission', 'Commission', 'money'], ['adjustment', 'Adjustment', 'money'], ['net', 'Net to seller', 'money'],
  ].map(([key, label, type]) => ({ key, label, type: type ?? 'text' }));
  const day = (d) => (d ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(d)) : '');
  const lines = st.lines.filter((l) => l.lineActive !== false).map((l) => ({
    date: day(l.earnedAt), type: LINE_LABEL[l.type] ?? l.type, order: l.orderNumber ?? '', item: l.item ? `${l.quantity ?? ''} x ${l.item}`.trim() : l.reason ?? l.note ?? '',
    gross: l.grossMinor, discount: l.discountMinor, commission: l.commissionMinor, adjustment: l.adjustmentMinor, net: l.netMinor,
  }));
  const total = (label, net) => ({ date: '', type: label, order: '', item: '', gross: 0, discount: 0, commission: 0, adjustment: 0, net });
  const footer = [
    total('Gross sales', st.grossMinor), total('Seller discounts', -st.discountMinor), total('Commission', -st.commissionMinor),
    total('Refunds', -st.refundMinor), total('Adjustments', st.adjustmentMinor), total(`Net payable (${st.settlementNumber})`, st.netMinor),
  ];
  return toCsv({ columns, rows: [...lines, ...footer] });
}
