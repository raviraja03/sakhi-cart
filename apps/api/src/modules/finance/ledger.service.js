import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../config/logger.js';
import { recordAudit } from '../audit/audit.service.js';
import { like, one, page, rows } from '../backoffice/shared.js';
import { adjustmentFor, earningFor, pickRule, refundFor, shippingFor } from './calculations.js';
import { financePolicy } from './policy.js';
import { toRule } from './rules.service.js';

/**
 * The seller ledger (commission_entries). Append-only: the database refuses any change to an entry's amounts or
 * references and any delete; only the status moves forward (PENDING -> ELIGIBLE -> SETTLED). See migration 0016.
 *
 * postLedger() is idempotent and runs hourly (and on demand from the admin panel). Each run:
 *  1. EARNING for every item of a DELIVERED seller order that has none (items later returned still earned first: their
 *     refund is a separate line). Priced by the rule in force at delivery; no rule = "unpriced", nothing assumed.
 *  2. SHIPPING: the seller order's delivery charge, when `finance.shipping_to_seller` is on.
 *  3. REFUND for every completed item refund not yet in the ledger: negative amounts in proportion to the refunded value,
 *     so partial refunds work and always add up. A refund after the earning was paid out is deducted from the next
 *     settlement. Order-level refunds (no item) and any part beyond the item's value are reported as "not charged to a
 *     seller": finance records an adjustment if a seller should bear them.
 *  4. Entries whose hold period (returns window) has passed become ELIGIBLE for settlement.
 */

const LEDGER_LOCK = "SELECT pg_advisory_xact_lock(hashtext('finance.ledger'))";
const SYSTEM = { userId: null, roles: ['SYSTEM'] };

export async function postLedger(req = null, { now = new Date() } = {}) {
  return sequelize.transaction(async (transaction) => {
    await sequelize.query(LEDGER_LOCK, { transaction });
    const policy = await financePolicy(transaction);
    const actor = req?.auth?.userId ?? null;
    const rules = (await rows("SELECT * FROM commission_rules WHERE status IN ('ACTIVE','RETIRED')", {}, transaction)).map(toRule);
    const holdMs = policy.holdDays * 86_400_000;
    const statusFor = (eligibleAt) => (eligibleAt <= now ? 'ELIGIBLE' : 'PENDING');

    // 1. Earnings
    const items = await rows(
      `SELECT i.id, i.order_id, i.seller_order_id, i.seller_id, i.unit_price_minor, i.quantity, i.discount_minor, i.line_total_minor, i.tax_included_minor,
              p.category_id, c.parent_id, cp.seller_id AS coupon_seller_id,
              coalesce((SELECT max(s.delivered_at) FROM shipments s WHERE s.seller_order_id = so.id AND s.status = 'DELIVERED'),
                       (SELECT max(h.created_at) FROM order_status_history h WHERE h.seller_order_id = so.id AND h.to_status = 'DELIVERED'),
                       so.updated_at) AS delivered_at
         FROM order_items i
         JOIN seller_orders so ON so.id = i.seller_order_id AND so.status = 'DELIVERED'
         JOIN orders o ON o.id = i.order_id LEFT JOIN coupons cp ON cp.id = o.coupon_id
         LEFT JOIN products p ON p.id = i.product_id LEFT JOIN categories c ON c.id = p.category_id
        WHERE i.status IN ('ACTIVE','RETURNED')
          AND NOT EXISTS (SELECT 1 FROM commission_entries e WHERE e.order_item_id = i.id AND e.entry_type = 'EARNING')
        ORDER BY delivered_at, i.id`,
      {},
      transaction,
    );
    const unpriced = [];
    let earnings = 0;
    for (const item of items) {
      const at = new Date(item.delivered_at);
      const rule = pickRule(rules, { sellerId: item.seller_id, categoryId: item.category_id, parentCategoryId: item.parent_id, at });
      if (!rule) { unpriced.push(item.id); continue; }
      const amounts = earningFor(
        { unitPriceMinor: item.unit_price_minor, quantity: item.quantity, discountMinor: item.discount_minor, lineTotalMinor: item.line_total_minor, taxIncludedMinor: item.tax_included_minor },
        rule,
        { couponSellerId: item.coupon_seller_id, platformCouponFundedBy: policy.platformCouponFundedBy },
      );
      const eligibleAt = new Date(at.getTime() + holdMs);
      await models.CommissionEntry.create({
        entryType: 'EARNING', orderItemId: item.id, orderId: item.order_id, sellerOrderId: item.seller_order_id, sellerId: item.seller_id, commissionRuleId: rule.id,
        ruleSnapshot: {
          ruleId: rule.id, name: rule.name, scope: rule.scope, rateBps: rule.rateBps, fixedFeeMinor: rule.fixedFeeMinor, basis: rule.basis,
          discountFundedBy: amounts.discountMinor ? 'SELLER' : amounts.platformDiscountMinor ? 'PLATFORM' : null, couponOfSeller: Boolean(item.coupon_seller_id),
          refundCommission: policy.refundCommission, holdDays: policy.holdDays,
        },
        grossMinor: amounts.grossMinor, discountMinor: amounts.discountMinor, platformDiscountMinor: amounts.platformDiscountMinor,
        commissionBaseMinor: amounts.commissionBaseMinor, commissionMinor: amounts.commissionMinor, adjustmentMinor: 0, netMinor: amounts.netMinor,
        status: statusFor(eligibleAt), earnedAt: at, eligibleAt, createdBy: actor,
      }, { transaction });
      earnings += 1;
    }

    // 2. Shipping passed to the seller who shipped
    let shipping = 0;
    if (policy.shippingToSeller) {
      const orders = await rows(
        `SELECT so.id, so.order_id, so.seller_id, so.shipping_minor,
                coalesce((SELECT max(s.delivered_at) FROM shipments s WHERE s.seller_order_id = so.id AND s.status = 'DELIVERED'),
                         (SELECT max(h.created_at) FROM order_status_history h WHERE h.seller_order_id = so.id AND h.to_status = 'DELIVERED'),
                         so.updated_at) AS delivered_at
           FROM seller_orders so
          WHERE so.status = 'DELIVERED' AND so.shipping_minor > 0
            AND NOT EXISTS (SELECT 1 FROM commission_entries e WHERE e.seller_order_id = so.id AND e.entry_type = 'SHIPPING')`,
        {},
        transaction,
      );
      for (const so of orders) {
        const at = new Date(so.delivered_at);
        const eligibleAt = new Date(at.getTime() + holdMs);
        await models.CommissionEntry.create({
          entryType: 'SHIPPING', orderId: so.order_id, sellerOrderId: so.id, sellerId: so.seller_id, ruleSnapshot: { shippingToSeller: true, holdDays: policy.holdDays },
          ...shippingFor(so.shipping_minor), status: statusFor(eligibleAt), earnedAt: at, eligibleAt, note: 'Delivery charge paid by the customer', createdBy: actor,
        }, { transaction });
        shipping += 1;
      }
    }

    // 3. Refunds on earned items, oldest first; partial refunds use the running total refunded on the item
    const refunds = await rows(
      `SELECT rf.id AS refund_id, rf.amount_minor AS refund_minor, rf.completed_at, e.id AS earning_id, e.order_item_id, e.order_id, e.seller_order_id, e.seller_id,
              e.gross_minor, e.discount_minor, e.platform_discount_minor, e.commission_base_minor, e.commission_minor, e.rule_snapshot, e.status, e.eligible_at,
              e.commission_rule_id
         FROM refunds rf JOIN commission_entries e ON e.order_item_id = rf.order_item_id AND e.entry_type = 'EARNING'
        WHERE rf.status = 'COMPLETED'
          AND NOT EXISTS (SELECT 1 FROM commission_entries x WHERE x.entry_type = 'REFUND' AND x.refund_id = rf.id AND x.order_item_id = rf.order_item_id)
        ORDER BY rf.completed_at, rf.id`,
      {},
      transaction,
    );
    const refundedSoFar = new Map();
    if (refunds.length) {
      const prior = await rows(
        `SELECT order_item_id, coalesce(-sum(gross_minor - discount_minor - platform_discount_minor), 0)::bigint AS refunded
           FROM commission_entries WHERE entry_type = 'REFUND' AND order_item_id IN (:ids) GROUP BY order_item_id`,
        { ids: [...new Set(refunds.map((r) => r.order_item_id))] },
        transaction,
      );
      for (const p of prior) refundedSoFar.set(p.order_item_id, Number(p.refunded));
    }
    let refundLines = 0;
    let notCharged = 0;
    for (const r of refunds) {
      const before = refundedSoFar.get(r.order_item_id) ?? 0;
      const result = refundFor(
        { grossMinor: r.gross_minor, discountMinor: r.discount_minor, platformDiscountMinor: r.platform_discount_minor, commissionMinor: r.commission_minor, commissionBaseMinor: r.commission_base_minor },
        { refundMinor: r.refund_minor, refundedBeforeMinor: before },
        { refundCommission: r.rule_snapshot?.refundCommission ?? policy.refundCommission },
      );
      if (result.excessMinor > 0) notCharged += 1;
      if (!result.entry) continue;
      refundedSoFar.set(r.order_item_id, before + result.appliedMinor);
      // A refund on an earning still in its hold period waits with it; otherwise it is deducted from the next settlement.
      const waits = r.status === 'PENDING' && new Date(r.eligible_at) > now;
      await models.CommissionEntry.create({
        entryType: 'REFUND', orderItemId: r.order_item_id, orderId: r.order_id, sellerOrderId: r.seller_order_id, sellerId: r.seller_id, refundId: r.refund_id,
        commissionRuleId: r.commission_rule_id,
        ruleSnapshot: { ...r.rule_snapshot, earningId: r.earning_id, refundMinor: r.refund_minor, appliedMinor: result.appliedMinor, refundedBeforeMinor: before },
        grossMinor: result.entry.grossMinor, discountMinor: result.entry.discountMinor, platformDiscountMinor: result.entry.platformDiscountMinor,
        commissionBaseMinor: result.entry.commissionBaseMinor, commissionMinor: result.entry.commissionMinor, adjustmentMinor: 0, netMinor: result.entry.netMinor,
        status: waits ? 'PENDING' : 'ELIGIBLE', earnedAt: new Date(r.completed_at), eligibleAt: waits ? new Date(r.eligible_at) : now,
        note: `Refund of ${(result.appliedMinor / 100).toFixed(2)} to the customer`, createdBy: actor,
      }, { transaction });
      refundLines += 1;
    }

    // 4. Hold period over
    const [, eligible] = await sequelize.query("UPDATE commission_entries SET status = 'ELIGIBLE' WHERE status = 'PENDING' AND eligible_at <= :now", { replacements: { now }, transaction });
    const unallocated = await one(`SELECT count(*)::int AS n FROM (${UNALLOCATED_REFUNDS}) u`, {}, transaction);
    const result = {
      created: { earnings, shipping, refunds: refundLines },
      unpriced: unpriced.length,
      refundsNotCharged: unallocated.n,
      partlyChargedRefunds: notCharged,
      madeEligible: eligible?.rowCount ?? 0,
      policy,
    };
    if (earnings || shipping || refundLines || result.madeEligible || req) {
      await recordAudit(req, { action: 'ledger.post', entityType: 'commission_entry', after: result, ...(req ? {} : { actor: SYSTEM }) }, { transaction });
    }
    return result;
  });
}

/** Completed refunds on delivered (earned) orders that no seller ledger line charges in full. */
export const UNALLOCATED_REFUNDS = `
  SELECT rf.id, rf.order_id, rf.order_item_id, rf.amount_minor, rf.completed_at, rf.reason,
         rf.amount_minor - coalesce((SELECT -sum(x.gross_minor - x.discount_minor - x.platform_discount_minor) FROM commission_entries x WHERE x.refund_id = rf.id AND x.entry_type = 'REFUND'), 0)
                         - coalesce((SELECT -sum(x.adjustment_minor) FROM commission_entries x WHERE x.refund_id = rf.id AND x.entry_type IN ('ADJUSTMENT','REVERSAL')), 0) AS open_minor
    FROM refunds rf
   WHERE rf.status = 'COMPLETED'
     AND EXISTS (SELECT 1 FROM commission_entries e WHERE e.order_id = rf.order_id AND e.entry_type IN ('EARNING','SHIPPING'))
     AND rf.amount_minor > coalesce((SELECT -sum(x.gross_minor - x.discount_minor - x.platform_discount_minor) FROM commission_entries x WHERE x.refund_id = rf.id AND x.entry_type = 'REFUND'), 0)
                         + coalesce((SELECT -sum(x.adjustment_minor) FROM commission_entries x WHERE x.refund_id = rf.id AND x.entry_type IN ('ADJUSTMENT','REVERSAL')), 0)`;

export async function unallocatedRefunds() {
  const list = await rows(
    `SELECT u.*, o.order_number, (SELECT string_agg(DISTINCT s.display_name, ', ') FROM seller_orders so JOIN sellers s ON s.id = so.seller_id WHERE so.order_id = u.order_id) AS sellers
       FROM (${UNALLOCATED_REFUNDS}) u JOIN orders o ON o.id = u.order_id ORDER BY u.completed_at DESC LIMIT 200`,
  );
  return list.map((r) => ({ refundId: r.id, orderId: r.order_id, orderNumber: r.order_number, orderItemId: r.order_item_id, amountMinor: r.amount_minor, notChargedMinor: Number(r.open_minor), completedAt: r.completed_at, reason: r.reason, sellers: r.sellers }));
}

/** Runs postLedger every hour in this process (safe with several instances: the run holds a database lock). */
export function startLedgerJob({ intervalMs = 3_600_000 } = {}) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const r = await postLedger();
      if (r.created.earnings || r.created.shipping || r.created.refunds || r.madeEligible) logger.info({ ledger: { ...r, policy: undefined } }, 'ledger posted');
      if (r.unpriced) logger.warn({ unpriced: r.unpriced }, 'delivered items have no commission rule');
    } catch (error) {
      logger.error({ err: error }, 'ledger posting failed');
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}

// ---- Reading the ledger ------------------------------------------------------------------------------------------------

export const ENTRY_COLUMNS = `e.id, e.entry_type, e.status, e.gross_minor, e.discount_minor, e.platform_discount_minor, e.commission_base_minor, e.commission_minor,
  e.adjustment_minor, e.net_minor, e.rule_snapshot, e.earned_at, e.eligible_at, e.created_at, e.note, e.reason, e.adjustment_kind, e.refund_id, e.reverses_entry_id,
  e.order_id, e.seller_order_id, e.seller_id, i.title_snapshot, i.quantity, o.order_number,
  (SELECT st.settlement_number FROM settlement_items si JOIN seller_settlements st ON st.id = si.settlement_id WHERE si.commission_entry_id = e.id AND si.active LIMIT 1) AS settlement_number,
  (SELECT si.settlement_id FROM settlement_items si WHERE si.commission_entry_id = e.id AND si.active LIMIT 1) AS settlement_id`;
export const ENTRY_FROM = 'FROM commission_entries e LEFT JOIN order_items i ON i.id = e.order_item_id LEFT JOIN orders o ON o.id = e.order_id';

export const toEntry = (x) => ({
  id: x.id, type: x.entry_type, status: x.status, grossMinor: x.gross_minor, discountMinor: x.discount_minor, platformDiscountMinor: x.platform_discount_minor,
  commissionBaseMinor: x.commission_base_minor, commissionMinor: x.commission_minor, adjustmentMinor: x.adjustment_minor, netMinor: x.net_minor,
  platformEarningMinor: x.commission_minor - x.platform_discount_minor,
  rule: x.rule_snapshot?.name ? { name: x.rule_snapshot.name, scope: x.rule_snapshot.scope, rateBps: x.rule_snapshot.rateBps, fixedFeeMinor: x.rule_snapshot.fixedFeeMinor, basis: x.rule_snapshot.basis } : null,
  earnedAt: x.earned_at, eligibleAt: x.eligible_at, createdAt: x.created_at, note: x.note, reason: x.reason, adjustmentKind: x.adjustment_kind,
  refundId: x.refund_id, reversesEntryId: x.reverses_entry_id, orderId: x.order_id, sellerOrderId: x.seller_order_id, sellerId: x.seller_id,
  item: x.title_snapshot, quantity: x.quantity, orderNumber: x.order_number, settlementId: x.settlement_id, settlementNumber: x.settlement_number,
  seller: x.seller_name, createdBy: x.created_by_name, reversedBy: x.reversed_by_id ?? null,
});

export function listEntries({ sellerId, status, type, q, from, to, page: p, pageSize }) {
  const where = [];
  const r = {};
  if (sellerId) { where.push('e.seller_id = :sellerId'); r.sellerId = sellerId; }
  if (status) { where.push('e.status = :status'); r.status = status; }
  if (type) { where.push('e.entry_type = :type'); r.type = type; }
  if (q) { where.push('(o.order_number ILIKE :like OR i.title_snapshot ILIKE :like OR s.display_name ILIKE :like OR e.reason ILIKE :like)'); r.like = like(q); }
  if (from) { where.push("e.created_at >= (CAST(:from AS timestamp) AT TIME ZONE 'Asia/Kolkata')"); r.from = from; }
  if (to) { where.push("e.created_at < ((CAST(:to AS timestamp) + interval '1 day') AT TIME ZONE 'Asia/Kolkata')"); r.to = to; }
  return page(
    `${ENTRY_COLUMNS}, s.display_name AS seller_name, u.full_name AS created_by_name,
     (SELECT rv.id FROM commission_entries rv WHERE rv.reverses_entry_id = e.id LIMIT 1) AS reversed_by_id`,
    `${ENTRY_FROM} JOIN sellers s ON s.id = e.seller_id LEFT JOIN users u ON u.id = e.created_by`,
    where, r, { page: p, pageSize, orderBy: 'e.created_at DESC, e.id', map: toEntry },
  );
}

/** What each seller is owed right now, by stage. */
export async function sellerBalances({ sellerId } = {}) {
  const list = await rows(
    `SELECT s.id, s.display_name,
            coalesce(sum(e.net_minor) FILTER (WHERE e.status = 'PENDING'), 0)::bigint AS in_hold,
            coalesce(sum(e.net_minor) FILTER (WHERE e.status = 'ELIGIBLE' AND NOT EXISTS (SELECT 1 FROM settlement_items si WHERE si.commission_entry_id = e.id AND si.active)), 0)::bigint AS ready,
            coalesce(sum(e.net_minor) FILTER (WHERE e.status = 'ELIGIBLE' AND EXISTS (SELECT 1 FROM settlement_items si WHERE si.commission_entry_id = e.id AND si.active)), 0)::bigint AS in_settlement,
            coalesce(sum(e.net_minor) FILTER (WHERE e.status = 'SETTLED'), 0)::bigint AS settled,
            coalesce(sum(e.commission_minor - e.platform_discount_minor) FILTER (WHERE e.status <> 'VOID'), 0)::bigint AS platform_earning
       FROM sellers s JOIN commission_entries e ON e.seller_id = s.id AND e.status <> 'VOID'
      ${sellerId ? 'WHERE s.id = :sellerId' : ''}
      GROUP BY s.id ORDER BY s.display_name`,
    { sellerId },
  );
  return list.map((b) => ({
    sellerId: b.id, seller: b.display_name, inHoldMinor: Number(b.in_hold), readyMinor: Number(b.ready), inSettlementMinor: Number(b.in_settlement),
    settledMinor: Number(b.settled), platformEarningMinor: Number(b.platform_earning),
  }));
}

// ---- Manual adjustments --------------------------------------------------------------------------------------------------

/**
 * A manual credit (> 0) or debit (< 0) on a seller's ledger, with a reason and the person recording it (both kept for
 * ever). It goes into the seller's next settlement, which someone else approves. Optionally tied to an order or refund
 * (for example, charging a seller for an order-level refund caused by them).
 */
export async function recordAdjustment(req, { sellerId, amountMinor, kind, reason, orderId = null, refundId = null }) {
  return sequelize.transaction(async (transaction) => {
    const seller = await models.Seller.findByPk(sellerId, { transaction });
    if (!seller) throw ApiError.validation({ sellerId: 'That seller does not exist.' });
    if (orderId) {
      const has = await models.SellerOrder.count({ where: { orderId, sellerId }, transaction });
      if (!has) throw ApiError.validation({ orderId: 'This seller has no items in that order.' });
    }
    if (refundId) {
      const refund = await models.Refund.findByPk(refundId, { transaction });
      if (!refund || refund.status !== 'COMPLETED') throw ApiError.validation({ refundId: 'Choose a completed refund.' });
      if (orderId && refund.orderId !== orderId) throw ApiError.validation({ refundId: 'That refund belongs to another order.' });
      orderId = orderId ?? refund.orderId;
      if (!(await models.SellerOrder.count({ where: { orderId, sellerId }, transaction }))) throw ApiError.validation({ refundId: 'This seller has no items in that refund\'s order.' });
    }
    const now = new Date();
    const entry = await models.CommissionEntry.create({
      entryType: 'ADJUSTMENT', sellerId, orderId, refundId, adjustmentKind: kind, reason, ruleSnapshot: { kind }, ...adjustmentFor(amountMinor),
      status: 'ELIGIBLE', earnedAt: now, eligibleAt: now, createdBy: req.auth.userId,
    }, { transaction });
    await recordAudit(req, { action: 'ledger.adjustment', entityType: 'commission_entry', entityId: entry.id, after: { sellerId, amountMinor, kind, reason, orderId, refundId } }, { transaction });
    return entryById(entry.id, transaction);
  });
}

/** Cancels an adjustment by recording its exact opposite (once), with a reason. The original stays in the ledger. */
export async function reverseAdjustment(req, id, { reason }) {
  return sequelize.transaction(async (transaction) => {
    const original = await models.CommissionEntry.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!original) throw ApiError.notFound('Ledger entry not found.');
    if (original.entryType !== 'ADJUSTMENT') throw ApiError.conflict('Only a manual adjustment can be reversed. Correct anything else with a new adjustment.');
    if (await models.CommissionEntry.count({ where: { reversesEntryId: id }, transaction })) throw ApiError.conflict('This adjustment has already been reversed.');
    const now = new Date();
    const entry = await models.CommissionEntry.create({
      entryType: 'REVERSAL', sellerId: original.sellerId, orderId: original.orderId, refundId: original.refundId, reversesEntryId: id, adjustmentKind: original.adjustmentKind,
      reason, ruleSnapshot: { reverses: id, kind: original.adjustmentKind }, ...adjustmentFor(-original.adjustmentMinor),
      status: 'ELIGIBLE', earnedAt: now, eligibleAt: now, createdBy: req.auth.userId,
    }, { transaction });
    await recordAudit(req, { action: 'ledger.reversal', entityType: 'commission_entry', entityId: entry.id, before: { entryId: id, amountMinor: original.adjustmentMinor }, after: { amountMinor: -original.adjustmentMinor, reason } }, { transaction });
    return entryById(entry.id, transaction);
  });
}

async function entryById(id, transaction) {
  const x = await one(
    `SELECT ${ENTRY_COLUMNS}, s.display_name AS seller_name, u.full_name AS created_by_name ${ENTRY_FROM} JOIN sellers s ON s.id = e.seller_id LEFT JOIN users u ON u.id = e.created_by WHERE e.id = :id`,
    { id },
    transaction,
  );
  return toEntry(x);
}
