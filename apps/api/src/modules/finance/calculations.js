/**
 * Marketplace money, as pure functions over integer paise. No database, no clock (dates are passed in), so every rule
 * here is unit-tested on its own (tests/finance/calculations.test.js).
 *
 * Vocabulary, per item:
 *   gross              list price x quantity (what the item is worth before any discount)
 *   discount           the part of the item's discount the SELLER funds: it lowers the seller's share
 *   platform discount  the part the PLATFORM funds: the customer pays less, the seller is still paid on it
 *   commission base    what the rate is applied to (the rule's basis)
 *   commission         rate x base + fixed fee per unit, never more than the seller's share
 *   net (seller)       gross - discount - commission (+ adjustment)
 *   platform earning   commission - platform discount
 *   paid by customer   gross - discount - platform discount (= the order line total)
 */

export const BASES = ['ITEM_PRICE', 'ITEM_PRICE_AFTER_DISCOUNT', 'ITEM_PRICE_EXCL_GST'];

const big = (n) => BigInt(Math.trunc(n));
const neg = (n) => (n === 0 ? 0 : -n);
/** round(a * b / c) for non-negative integers, half up, exact for any size (no floating point). */
export function mulDiv(a, b, c) {
  if (c === 0) return 0;
  const sign = Math.sign(a) * Math.sign(b) * Math.sign(c);
  const [x, y, z] = [big(Math.abs(a)), big(Math.abs(b)), big(Math.abs(c))];
  return sign * Number((x * y * 2n + z) / (z * 2n)) || 0; // never -0
}

/** Basis points of an amount, rounded half up: 1000 bps of 12345 paise = 1235 (Rs 12.35 rounded from 12.345). */
export const bpsOf = (amountMinor, bps) => mulDiv(amountMinor, bps, 10_000);

/**
 * The rule that prices an item delivered at `at`: a SELLER rule, else a CATEGORY rule for the item's category or its
 * parent (the item's own category first), else the GLOBAL rule. Within a scope the highest priority wins, then the
 * latest start. A rule counts when it is in effect at `at` (from inclusive, to exclusive) and approved: ACTIVE, or
 * RETIRED after `at` (a retired rule still prices items delivered while it was in force).
 */
export function pickRule(rules, { sellerId, categoryId, parentCategoryId, at }) {
  const t = new Date(at).getTime();
  const live = rules.filter((r) => ['ACTIVE', 'RETIRED'].includes(r.status ?? 'ACTIVE')
    && new Date(r.effectiveFrom).getTime() <= t && (!r.effectiveTo || new Date(r.effectiveTo).getTime() > t)
    && (!r.retiredAt || new Date(r.retiredAt).getTime() > t));
  const best = (list) => list.sort((a, b) => b.priority - a.priority || new Date(b.effectiveFrom) - new Date(a.effectiveFrom))[0];
  return best(live.filter((r) => r.scope === 'SELLER' && r.sellerId === sellerId))
    ?? best(live.filter((r) => r.scope === 'CATEGORY' && categoryId && r.categoryId === categoryId))
    ?? best(live.filter((r) => r.scope === 'CATEGORY' && parentCategoryId && r.categoryId === parentCategoryId))
    ?? best(live.filter((r) => r.scope === 'GLOBAL'))
    ?? null;
}

/**
 * Who funds an item's discount. A seller's own coupon is always the seller's; a platform coupon follows the
 * `finance.platform_coupon_funded_by` setting (PLATFORM or SELLER).
 */
export function splitDiscount(discountMinor, { couponSellerId, platformCouponFundedBy }) {
  const sellerFunded = Boolean(couponSellerId) || platformCouponFundedBy === 'SELLER';
  return sellerFunded ? { discountMinor, platformDiscountMinor: 0 } : { discountMinor: 0, platformDiscountMinor: discountMinor };
}

/**
 * The EARNING entry for a delivered item under a rule.
 * item: { unitPriceMinor, quantity, discountMinor, lineTotalMinor, taxIncludedMinor }
 */
export function earningFor(item, rule, { couponSellerId = null, platformCouponFundedBy = 'PLATFORM' } = {}) {
  if (!BASES.includes(rule.basis)) throw new Error(`Unknown commission basis ${rule.basis}`);
  const grossMinor = item.unitPriceMinor * item.quantity;
  const paid = grossMinor - item.discountMinor;
  if (item.lineTotalMinor !== undefined && item.lineTotalMinor !== paid) throw new Error('Line total does not match price, quantity and discount.');
  const { discountMinor, platformDiscountMinor } = splitDiscount(item.discountMinor, { couponSellerId, platformCouponFundedBy });
  const commissionBaseMinor = {
    ITEM_PRICE: grossMinor,
    ITEM_PRICE_AFTER_DISCOUNT: paid,
    ITEM_PRICE_EXCL_GST: paid - (item.taxIncludedMinor ?? 0),
  }[rule.basis];
  const sellerShare = grossMinor - discountMinor;
  const commissionMinor = Math.max(0, Math.min(bpsOf(commissionBaseMinor, rule.rateBps) + (rule.fixedFeeMinor ?? 0) * item.quantity, sellerShare));
  return {
    grossMinor, discountMinor, platformDiscountMinor, commissionBaseMinor, commissionMinor, adjustmentMinor: 0,
    netMinor: sellerShare - commissionMinor,
    platformEarningMinor: commissionMinor - platformDiscountMinor,
  };
}

/** A shipping credit: the seller order's delivery charge, passed on without commission. */
export const shippingFor = (shippingMinor) => ({
  grossMinor: shippingMinor, discountMinor: 0, platformDiscountMinor: 0, commissionBaseMinor: 0, commissionMinor: 0, adjustmentMinor: 0,
  netMinor: shippingMinor, platformEarningMinor: 0,
});

/**
 * The REFUND entry for `refundMinor` refunded on an earned item, after `refundedBeforeMinor` already refunded on it.
 * Every component of the earning is reversed in proportion to the refunded share of what the customer paid, computed
 * on the running total so that partial refunds always add up to exactly the full reversal (no paisa lost to rounding).
 * `refundCommission`: REVERSE (the platform gives back commission on refunded value) or RETAIN (it keeps it).
 * Returns null when nothing is left to refund on the item; `excessMinor` is any part of the refund beyond the item.
 */
export function refundFor(earning, { refundMinor, refundedBeforeMinor = 0 }, { refundCommission = 'REVERSE' } = {}) {
  const value = earning.grossMinor - earning.discountMinor - earning.platformDiscountMinor; // what the customer paid
  const before = Math.min(Math.max(refundedBeforeMinor, 0), value);
  const upto = Math.min(before + refundMinor, value);
  const r = upto - before;
  if (r <= 0 || value <= 0) return { entry: null, appliedMinor: 0, excessMinor: refundMinor };
  const slice = (x) => mulDiv(x, upto, value) - mulDiv(x, before, value);
  const discountRev = slice(earning.discountMinor);
  const platformDiscountRev = slice(earning.platformDiscountMinor);
  const commissionRev = refundCommission === 'RETAIN' ? 0 : slice(earning.commissionMinor);
  const grossRev = r + discountRev + platformDiscountRev; // keeps gross - discounts equal to exactly what was refunded
  return {
    entry: {
      grossMinor: neg(grossRev), discountMinor: neg(discountRev), platformDiscountMinor: neg(platformDiscountRev),
      commissionBaseMinor: neg(slice(earning.commissionBaseMinor)), commissionMinor: neg(commissionRev), adjustmentMinor: 0,
      netMinor: neg(grossRev - discountRev - commissionRev),
      platformEarningMinor: neg(commissionRev - platformDiscountRev),
    },
    appliedMinor: r,
    excessMinor: refundMinor - r,
  };
}

/** A manual adjustment (credit > 0, debit < 0) or its reversal. */
export const adjustmentFor = (amountMinor) => ({
  grossMinor: 0, discountMinor: 0, platformDiscountMinor: 0, commissionBaseMinor: 0, commissionMinor: 0, adjustmentMinor: amountMinor,
  netMinor: amountMinor, platformEarningMinor: 0,
});

/**
 * A settlement statement's totals from its ledger entries (entryType + amounts):
 *   gross      list value of items sold (and shipping passed on)
 *   discount   seller-funded discounts
 *   commission commission on sales, less commission given back on refunds
 *   refund     value refunded to customers on the seller's items (a deduction, shown positive)
 *   adjustment manual credits and debits
 *   net        gross - discount - commission - refund + adjustment  (= the sum of the entries' net)
 */
export function settlementTotals(entries) {
  const t = { grossMinor: 0, discountMinor: 0, commissionMinor: 0, refundMinor: 0, adjustmentMinor: 0, netMinor: 0, platformDiscountMinor: 0, platformEarningMinor: 0, entryCount: 0 };
  for (const e of entries) {
    t.entryCount += 1;
    t.netMinor += e.netMinor;
    t.commissionMinor += e.commissionMinor;
    t.adjustmentMinor += e.adjustmentMinor;
    t.platformDiscountMinor += e.platformDiscountMinor;
    t.platformEarningMinor += e.commissionMinor - e.platformDiscountMinor;
    if (e.entryType === 'REFUND') t.refundMinor += -(e.grossMinor - e.discountMinor);
    else { t.grossMinor += e.grossMinor; t.discountMinor += e.discountMinor; }
  }
  const check = t.grossMinor - t.discountMinor - t.commissionMinor - t.refundMinor + t.adjustmentMinor;
  if (check !== t.netMinor) throw new Error(`Settlement totals do not add up (${check} vs ${t.netMinor}).`);
  return t;
}

// ---- Settlement periods (calendar dates, India time) -----------------------------------------------------------------

export const CYCLES = ['WEEKLY', 'FORTNIGHTLY', 'MONTHLY'];
const iso = (d) => d.toISOString().slice(0, 10);
const day = (s) => new Date(`${s}T00:00:00Z`);
const addDays = (s, n) => iso(new Date(day(s).getTime() + n * 86_400_000));
const lastOfMonth = (y, m) => iso(new Date(Date.UTC(y, m + 1, 0)));

/** The period containing a date: weeks run Monday to Sunday; fortnights 1-15 and 16-end of month; months. */
export function periodContaining(date, cycle) {
  const d = day(date);
  const [y, m] = [d.getUTCFullYear(), d.getUTCMonth()];
  if (cycle === 'WEEKLY') {
    const start = addDays(date, -((d.getUTCDay() + 6) % 7));
    return { periodStart: start, periodEnd: addDays(start, 6) };
  }
  if (cycle === 'FORTNIGHTLY') {
    return d.getUTCDate() <= 15
      ? { periodStart: iso(new Date(Date.UTC(y, m, 1))), periodEnd: iso(new Date(Date.UTC(y, m, 15))) }
      : { periodStart: iso(new Date(Date.UTC(y, m, 16))), periodEnd: lastOfMonth(y, m) };
  }
  if (cycle === 'MONTHLY') return { periodStart: iso(new Date(Date.UTC(y, m, 1))), periodEnd: lastOfMonth(y, m) };
  throw new Error(`Unknown settlement cycle ${cycle}`);
}

/** The most recent `count` periods that have ended before `today`, newest first. */
export function recentPeriods(today, cycle, count = 6) {
  const out = [];
  let p = periodContaining(today, cycle);
  while (out.length < count) {
    p = periodContaining(addDays(p.periodStart, -1), cycle);
    out.push(p);
  }
  return out;
}

/** The settlement period that is due: the last one that has fully ended. */
export const duePeriod = (today, cycle) => recentPeriods(today, cycle, 1)[0];

/** Today's date in India (the business calendar). */
export const indiaToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
