import { ApiError } from '../../utils/ApiError.js';
import { one, page, rows } from '../backoffice/shared.js';

/**
 * A seller's money, read from the same ledger finance uses (commission entries, settlements, payouts). Owner only
 * (seller_finance.view); every query is limited to the signed-in seller.
 *
 *  Gross sales          value of the seller's items in paid (or cash-on-delivery) orders, at the price the customer paid
 *  Refund adjustments   items cancelled after payment, and returns refunded to the customer
 *  Commission           the platform's commission on delivered items (worked out by finance after delivery)
 *  Net earnings         delivered items after commission and adjustments: what the platform owes the seller over time
 *  Not counted yet      sold items not delivered yet, or delivered but commission not worked out yet
 *  Pending settlement   in the returns hold period, ready for the next payout, or in a payout being prepared
 *  Paid out             completed transfers to the seller's bank account
 */

const SOLD = `o.status <> 'PENDING_PAYMENT' AND NOT (o.status = 'CANCELLED' AND o.payment_status IN ('PENDING','FAILED'))`;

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
      `SELECT coalesce(sum(e.commission_minor), 0)::bigint AS commission,
              coalesce(sum(e.adjustment_minor), 0)::bigint AS adjustments,
              coalesce(sum(e.net_minor), 0)::bigint AS net,
              coalesce(sum(e.net_minor) FILTER (WHERE e.status = 'PENDING'), 0)::bigint AS in_hold,
              coalesce(sum(e.net_minor) FILTER (WHERE e.status = 'ELIGIBLE' AND NOT EXISTS
                (SELECT 1 FROM settlement_items si WHERE si.commission_entry_id = e.id)), 0)::bigint AS ready
         FROM commission_entries e WHERE e.seller_id = :sellerId AND e.status <> 'VOID'`,
      { sellerId },
    ),
    one(
      `SELECT coalesce(sum(net_minor) FILTER (WHERE status IN ('DRAFT','PENDING_APPROVAL','APPROVED')), 0)::bigint AS preparing,
              count(*) FILTER (WHERE status IN ('DRAFT','PENDING_APPROVAL','APPROVED'))::int AS preparing_count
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
  const n = (v) => Number(v ?? 0);
  const inHold = n(ledger.in_hold);
  const ready = n(ledger.ready);
  const preparing = n(settlements.preparing);
  return {
    grossSalesMinor: n(sales.gross),
    refundAdjustmentsMinor: n(sales.cancelled) + n(returns.refunded),
    cancelledMinor: n(sales.cancelled),
    returnsRefundedMinor: n(returns.refunded),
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

export function listEntries(sellerId, { status, page: p, pageSize }) {
  const where = ['e.seller_id = :sellerId'];
  const r = { sellerId };
  if (status) { where.push('e.status = :status'); r.status = status; }
  return page(
    `e.id, e.entry_type, e.status, e.gross_minor, e.commission_minor, e.adjustment_minor, e.net_minor, e.rule_snapshot, e.note, e.earned_at, e.eligible_at,
     i.title_snapshot, i.quantity, o.order_number, so.id AS seller_order_id, st.settlement_number`,
    `FROM commission_entries e JOIN order_items i ON i.id = e.order_item_id JOIN orders o ON o.id = i.order_id
     LEFT JOIN seller_orders so ON so.id = i.seller_order_id
     LEFT JOIN settlement_items si ON si.commission_entry_id = e.id LEFT JOIN seller_settlements st ON st.id = si.settlement_id`,
    where, r,
    {
      page: p, pageSize, orderBy: 'e.earned_at DESC, e.id',
      map: (x) => ({
        id: x.id, type: x.entry_type, status: x.status, grossMinor: x.gross_minor, commissionMinor: x.commission_minor, adjustmentMinor: x.adjustment_minor,
        netMinor: x.net_minor, ratePercent: x.rule_snapshot?.rateBps != null ? x.rule_snapshot.rateBps / 100 : null, note: x.note, earnedAt: x.earned_at,
        eligibleAt: x.eligible_at, item: x.title_snapshot, quantity: x.quantity, orderNumber: x.order_number, sellerOrderId: x.seller_order_id, settlementNumber: x.settlement_number,
      }),
    },
  );
}

const toSettlement = (s) => ({
  id: s.id, settlementNumber: s.settlement_number, periodStart: s.period_start, periodEnd: s.period_end, grossMinor: Number(s.gross_minor),
  commissionMinor: Number(s.commission_minor), adjustmentMinor: Number(s.adjustment_minor), netMinor: Number(s.net_minor), status: s.status,
  approvedAt: s.approved_at, paidAt: s.paid_at, payoutReference: s.payout_reference, createdAt: s.created_at,
});

export function listSettlements(sellerId, { status, page: p, pageSize }) {
  const where = ['s.seller_id = :sellerId', "s.status <> 'CANCELLED'"];
  const r = { sellerId };
  if (status) { where.push('s.status = :status'); r.status = status; }
  return page('s.*', 'FROM seller_settlements s', where, r, { page: p, pageSize, orderBy: 's.period_end DESC, s.id', map: toSettlement });
}

export async function getSettlement(sellerId, id) {
  const s = await one('SELECT * FROM seller_settlements WHERE id = :id AND seller_id = :sellerId', { id, sellerId });
  if (!s) throw ApiError.notFound('Settlement not found.');
  const [items, payouts] = await Promise.all([
    rows(
      `SELECT e.id, e.gross_minor, e.commission_minor, e.adjustment_minor, e.net_minor, e.earned_at, i.title_snapshot, i.quantity, o.order_number
         FROM settlement_items si JOIN commission_entries e ON e.id = si.commission_entry_id JOIN order_items i ON i.id = e.order_item_id JOIN orders o ON o.id = i.order_id
        WHERE si.settlement_id = :id AND e.seller_id = :sellerId ORDER BY e.earned_at`,
      { id, sellerId },
    ),
    rows('SELECT id, amount_minor, status, utr, failure_reason, initiated_at, completed_at FROM payout_transactions WHERE settlement_id = :id ORDER BY created_at', { id }),
  ]);
  return {
    ...toSettlement(s),
    items: items.map((i) => ({ id: i.id, item: i.title_snapshot, quantity: i.quantity, orderNumber: i.order_number, grossMinor: i.gross_minor, commissionMinor: i.commission_minor, adjustmentMinor: i.adjustment_minor, netMinor: i.net_minor, earnedAt: i.earned_at })),
    payouts: payouts.map(toPayout),
  };
}

const toPayout = (p) => ({
  id: p.id, amountMinor: Number(p.amount_minor), status: p.status, utr: p.utr, failureReason: p.failure_reason, initiatedAt: p.initiated_at,
  completedAt: p.completed_at, settlementId: p.settlement_id, settlementNumber: p.settlement_number,
});

export function listPayouts(sellerId, { status, page: p, pageSize }) {
  const where = ['s.seller_id = :sellerId'];
  const r = { sellerId };
  if (status) { where.push('p.status = :status'); r.status = status; }
  return page(
    'p.id, p.amount_minor, p.status, p.utr, p.failure_reason, p.initiated_at, p.completed_at, p.settlement_id, s.settlement_number',
    'FROM payout_transactions p JOIN seller_settlements s ON s.id = p.settlement_id',
    where, r, { page: p, pageSize, orderBy: 'p.initiated_at DESC, p.id', map: toPayout },
  );
}
