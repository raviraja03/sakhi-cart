import { ApiError } from '../../utils/ApiError.js';
import { one, page, rows } from '../backoffice/shared.js';
import { ENTRY_COLUMNS, ENTRY_FROM, toEntry } from '../finance/ledger.service.js';
import { getSettlement as settlementStatement, statementCsv, toPayout } from '../finance/settlements.service.js';

/**
 * A seller's money, read from the same ledger finance uses (ledger entries, settlements, payouts). Owner only
 * (seller_finance.view); every query is limited to the signed-in seller, and staff names are never shown.
 *
 *  Gross sales          value of the seller's items in paid (or cash-on-delivery) orders, at the price the customer paid
 *  Refund adjustments   items cancelled after payment, and returns refunded to the customer
 *  Ledger               delivered items and what they earn: gross (list price), the seller's own discounts, commission,
 *                       refunds deducted, adjustments by finance (with their reason), and the net the platform owes
 *  Not counted yet      sold items not delivered yet, or delivered but not in the ledger yet (it is posted hourly)
 *  Pending settlement   in the returns hold period, ready for the next settlement, or in a settlement being paid
 *  Paid out             completed transfers to the seller's bank account
 */

const SOLD = `o.status <> 'PENDING_PAYMENT' AND NOT (o.status = 'CANCELLED' AND o.payment_status IN ('PENDING','FAILED'))`;
const IN_LIVE_SETTLEMENT = 'EXISTS (SELECT 1 FROM settlement_items si WHERE si.commission_entry_id = e.id AND si.active)';
const n = (v) => Number(v ?? 0);

export async function earningsSummary(sellerId) {
  const [sales, returns, ledger, settlements, payouts, bank] = await Promise.all([
    one(
      `SELECT coalesce(sum(i.line_total_minor), 0)::bigint AS gross,
              coalesce(sum(i.line_total_minor) FILTER (WHERE i.status = 'CANCELLED'), 0)::bigint AS cancelled,
              coalesce(sum(i.line_total_minor) FILTER (WHERE i.status = 'ACTIVE' AND NOT EXISTS
                (SELECT 1 FROM commission_entries e WHERE e.order_item_id = i.id AND e.entry_type = 'EARNING')), 0)::bigint AS not_counted,
              count(DISTINCT i.order_id)::int AS orders
         FROM order_items i JOIN orders o ON o.id = i.order_id WHERE i.seller_id = :sellerId AND ${SOLD}`,
      { sellerId },
    ),
    one(
      `SELECT coalesce(sum(round(i.line_total_minor::numeric / i.quantity * rr.quantity)), 0)::bigint AS refunded
         FROM return_requests rr JOIN order_items i ON i.id = rr.order_item_id WHERE rr.seller_id = :sellerId AND rr.status = 'REFUNDED'`,
      { sellerId },
    ),
    one(
      `SELECT coalesce(sum(e.gross_minor) FILTER (WHERE e.entry_type IN ('EARNING','SHIPPING')), 0)::bigint AS gross,
              coalesce(sum(e.discount_minor) FILTER (WHERE e.entry_type IN ('EARNING','SHIPPING')), 0)::bigint AS discount,
              coalesce(sum(e.commission_minor), 0)::bigint AS commission,
              coalesce(-sum(e.gross_minor - e.discount_minor) FILTER (WHERE e.entry_type = 'REFUND'), 0)::bigint AS refunds,
              coalesce(sum(e.adjustment_minor), 0)::bigint AS adjustments,
              coalesce(sum(e.net_minor), 0)::bigint AS net,
              coalesce(sum(e.net_minor) FILTER (WHERE e.status = 'PENDING'), 0)::bigint AS in_hold,
              coalesce(sum(e.net_minor) FILTER (WHERE e.status = 'ELIGIBLE' AND NOT ${IN_LIVE_SETTLEMENT}), 0)::bigint AS ready
         FROM commission_entries e WHERE e.seller_id = :sellerId AND e.status <> 'VOID'`,
      { sellerId },
    ),
    one(
      `SELECT coalesce(sum(net_minor) FILTER (WHERE status IN ('DRAFT','PENDING_APPROVAL','APPROVED','PROCESSING','FAILED')), 0)::bigint AS preparing,
              count(*) FILTER (WHERE status IN ('DRAFT','PENDING_APPROVAL','APPROVED','PROCESSING','FAILED'))::int AS preparing_count
         FROM seller_settlements WHERE seller_id = :sellerId`,
      { sellerId },
    ),
    one(
      `SELECT coalesce(sum(p.amount_minor) FILTER (WHERE p.status = 'COMPLETED'), 0)::bigint AS paid, count(*) FILTER (WHERE p.status = 'COMPLETED')::int AS paid_count,
              max(p.completed_at) AS last_paid_at
         FROM payout_transactions p JOIN seller_settlements s ON s.id = p.settlement_id WHERE s.seller_id = :sellerId`,
      { sellerId },
    ),
    one(`SELECT bank_name, account_last4, verification_status FROM seller_bank_accounts WHERE seller_id = :sellerId AND is_primary`, { sellerId }),
  ]);
  const inHold = n(ledger.in_hold);
  const ready = n(ledger.ready);
  const preparing = n(settlements.preparing);
  return {
    grossSalesMinor: n(sales.gross),
    refundAdjustmentsMinor: n(sales.cancelled) + n(returns.refunded),
    cancelledMinor: n(sales.cancelled),
    returnsRefundedMinor: n(returns.refunded),
    ledger: {
      grossMinor: n(ledger.gross), discountMinor: n(ledger.discount), commissionMinor: n(ledger.commission), refundMinor: n(ledger.refunds),
      adjustmentMinor: n(ledger.adjustments), netMinor: n(ledger.net),
    },
    commissionMinor: n(ledger.commission),
    ledgerAdjustmentsMinor: n(ledger.adjustments),
    netEarningsMinor: n(ledger.net),
    notCountedYetMinor: n(sales.not_counted),
    pendingSettlementMinor: inHold + ready + preparing,
    pending: { inHoldMinor: inHold, readyMinor: ready, preparingMinor: preparing, preparingCount: settlements.preparing_count },
    paidOutMinor: n(payouts.paid),
    payoutCount: payouts.paid_count,
    lastPaidAt: payouts.last_paid_at,
    orders: sales.orders,
    bank: bank ? { bankName: bank.bank_name, accountLast4: bank.account_last4, verificationStatus: bank.verification_status } : null,
  };
}

/** Ledger lines: sales (with the commission rate), delivery charges, refunds, and adjustments with finance's reason. */
export function listEntries(sellerId, { status, type, page: p, pageSize }) {
  const where = ['e.seller_id = :sellerId'];
  const r = { sellerId };
  if (status) { where.push('e.status = :status'); r.status = status; }
  if (type === 'ADJUSTMENT') where.push("e.entry_type IN ('ADJUSTMENT','REVERSAL')");
  else if (type) { where.push('e.entry_type = :type'); r.type = type; }
  return page(ENTRY_COLUMNS, ENTRY_FROM, where, r, {
    page: p, pageSize, orderBy: 'e.created_at DESC, e.id',
    map: (x) => {
      const e = toEntry(x);
      return {
        id: e.id, type: e.type, status: e.status, grossMinor: e.grossMinor, discountMinor: e.discountMinor, commissionMinor: e.commissionMinor,
        adjustmentMinor: e.adjustmentMinor, netMinor: e.netMinor, ratePercent: e.rule?.rateBps != null ? e.rule.rateBps / 100 : null,
        fixedFeeMinor: e.rule?.fixedFeeMinor ?? 0, basis: e.rule?.basis ?? null, rule: e.rule?.name ?? null, reason: e.reason, note: e.note, kind: e.adjustmentKind,
        earnedAt: e.earnedAt, eligibleAt: e.eligibleAt, item: e.item, quantity: e.quantity, orderNumber: e.orderNumber, sellerOrderId: e.sellerOrderId,
        settlementNumber: e.settlementNumber,
      };
    },
  });
}

/** Commission charged, by rule and rate, over the seller's whole history (sales less commission given back on refunds). */
export async function commissionSummary(sellerId) {
  const list = await rows(
    `SELECT e.rule_snapshot->>'name' AS rule, (e.rule_snapshot->>'rateBps')::int AS rate_bps, (e.rule_snapshot->>'fixedFeeMinor')::int AS fixed_fee, e.rule_snapshot->>'basis' AS basis,
            count(*) FILTER (WHERE e.entry_type = 'EARNING')::int AS items,
            coalesce(sum(e.commission_base_minor), 0)::bigint AS base, coalesce(sum(e.commission_minor), 0)::bigint AS commission,
            min(e.earned_at) AS first_at, max(e.earned_at) AS last_at
       FROM commission_entries e WHERE e.seller_id = :sellerId AND e.entry_type IN ('EARNING','REFUND')
      GROUP BY 1, 2, 3, 4 ORDER BY max(e.earned_at) DESC`,
    { sellerId },
  );
  return list.map((x) => ({
    rule: x.rule, ratePercent: x.rate_bps / 100, fixedFeeMinor: x.fixed_fee ?? 0, basis: x.basis, items: x.items, baseMinor: n(x.base), commissionMinor: n(x.commission),
    firstAt: x.first_at, lastAt: x.last_at,
  }));
}

const toSettlement = (s) => ({
  id: s.id, settlementNumber: s.settlement_number, periodStart: s.period_start, periodEnd: s.period_end, grossMinor: n(s.gross_minor), discountMinor: n(s.discount_minor),
  commissionMinor: n(s.commission_minor), refundMinor: n(s.refund_minor), adjustmentMinor: n(s.adjustment_minor), netMinor: n(s.net_minor), status: s.status,
  entryCount: s.entry_count, approvedAt: s.approved_at, paidAt: s.paid_at, payoutReference: s.payout_reference, createdAt: s.created_at,
});

/** Settlement statements. Rejected and cancelled ones are internal (their lines go into the next statement): not shown. */
export function listSettlements(sellerId, { status, page: p, pageSize }) {
  const where = ['s.seller_id = :sellerId', "s.status NOT IN ('CANCELLED','REJECTED')"];
  const r = { sellerId };
  if (status) { where.push('s.status = :status'); r.status = status; }
  return page('s.*', 'FROM seller_settlements s', where, r, { page: p, pageSize, orderBy: 's.period_end DESC, s.created_at DESC, s.id', map: toSettlement });
}

const SELLER_STATEMENT_FIELDS = ['id', 'settlementNumber', 'periodStart', 'periodEnd', 'grossMinor', 'discountMinor', 'commissionMinor', 'refundMinor', 'adjustmentMinor',
  'netMinor', 'entryCount', 'status', 'approvedAt', 'paidAt', 'payoutReference', 'createdAt', 'lines', 'sections', 'payouts', 'bank'];

export async function getSettlement(sellerId, id) {
  const st = await settlementStatement(id, { sellerId });
  if (['CANCELLED', 'REJECTED'].includes(st.status)) throw ApiError.notFound('Settlement not found.');
  return Object.fromEntries(SELLER_STATEMENT_FIELDS.map((k) => [k, st[k]]));
}

export async function settlementCsv(sellerId, id) {
  const st = await getSettlement(sellerId, id);
  return { settlementNumber: st.settlementNumber, csv: statementCsv(st) };
}

export function listPayouts(sellerId, { status, page: p, pageSize }) {
  const where = ['s.seller_id = :sellerId'];
  const r = { sellerId };
  if (status) { where.push('p.status = :status'); r.status = status; }
  return page(
    'p.id, p.attempt, p.amount_minor, p.status, p.utr, p.failure_reason, p.initiated_at, p.completed_at, p.failed_at, p.settlement_id, p.provider, p.provider_reference, p.bank_snapshot, s.settlement_number',
    'FROM payout_transactions p JOIN seller_settlements s ON s.id = p.settlement_id',
    where, r, { page: p, pageSize, orderBy: 'p.initiated_at DESC, p.id', map: (x) => toPayout(x, { forSeller: true }) },
  );
}
