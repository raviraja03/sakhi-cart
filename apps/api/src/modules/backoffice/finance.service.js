import { unallocatedRefunds } from '../finance/ledger.service.js';
import { payoutExceptions } from '../finance/payouts.service.js';
import { like, one, page, rows } from './shared.js';

/**
 * Finance: payment transactions and reconciliation of money in (payments, refunds) and out (commission, payouts).
 * Commission rules, the seller ledger, settlements and payouts live in modules/finance.
 */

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

// ---- Reconciliation ------------------------------------------------------------------------------------------------

/**
 * Money in and out for a period, and the exceptions finance must look at: paid orders without a captured payment,
 * captured payments that do not match the order total, cancelled paid orders with nothing refunded, refunds still open.
 */
export async function reconciliation({ from, to }) {
  const p = { from, to };
  const inPeriod = (col) => `${col} >= (CAST(:from AS timestamp) AT TIME ZONE 'Asia/Kolkata') AND ${col} < ((CAST(:to AS timestamp) + interval '1 day') AT TIME ZONE 'Asia/Kolkata')`;
  const [totals, exceptions, payouts, refundsNotCharged] = await Promise.all([
    one(
      `SELECT
         (SELECT coalesce(sum(total_minor), 0) FROM orders WHERE placed_at IS NOT NULL AND status <> 'CANCELLED' AND ${inPeriod('placed_at')})::bigint AS order_value,
         (SELECT count(*) FROM orders WHERE placed_at IS NOT NULL AND ${inPeriod('placed_at')})::int AS orders,
         (SELECT coalesce(sum(amount_minor), 0) FROM payments WHERE status = 'CAPTURED' AND ${inPeriod('captured_at')})::bigint AS captured,
         (SELECT coalesce(sum(amount_minor), 0) FROM refunds WHERE status = 'COMPLETED' AND ${inPeriod('completed_at')})::bigint AS refunded,
         (SELECT coalesce(sum(total_minor), 0) FROM orders WHERE payment_status = 'COD_PENDING' AND status <> 'CANCELLED' AND ${inPeriod('placed_at')})::bigint AS cod_outstanding,
         (SELECT coalesce(sum(commission_minor), 0) FROM commission_entries WHERE status <> 'VOID' AND ${inPeriod('earned_at')})::bigint AS commission,
         (SELECT coalesce(sum(platform_discount_minor), 0) FROM commission_entries WHERE status <> 'VOID' AND ${inPeriod('earned_at')})::bigint AS platform_discount,
         (SELECT coalesce(sum(net_minor), 0) FROM commission_entries WHERE status <> 'VOID' AND ${inPeriod('earned_at')})::bigint AS seller_net,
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
    payoutExceptions(),
    unallocatedRefunds(),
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
    platformDiscountMinor: n(totals.platform_discount),
    platformEarningMinor: n(totals.commission) - n(totals.platform_discount),
    sellerNetMinor: n(totals.seller_net),
    paidOutMinor: n(totals.paid_out),
    payoutExceptions: payouts,
    refundsNotCharged,
    exceptions: exceptions.map((e) => ({ kind: e.kind, orderId: e.order_id, orderNumber: e.order_number, expectedMinor: n(e.expected), actualMinor: n(e.actual) })),
  };
}
