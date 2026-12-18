// Financial calculations, without a database: commission per basis and rate, discount funding, refunds (full, partial,
// repeated partials, after a platform coupon), rounding, settlement totals and settlement periods.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  adjustmentFor, bpsOf, duePeriod, earningFor, mulDiv, periodContaining, pickRule, recentPeriods, refundFor, settlementTotals, shippingFor, splitDiscount,
} from '../../src/modules/finance/calculations.js';

const rule = (over = {}) => ({ id: 'r', scope: 'GLOBAL', rateBps: 1000, fixedFeeMinor: 0, basis: 'ITEM_PRICE_AFTER_DISCOUNT', priority: 0, effectiveFrom: '2026-01-01T00:00:00Z', effectiveTo: null, status: 'ACTIVE', ...over });
const item = (over = {}) => {
  const i = { unitPriceMinor: 50000, quantity: 2, discountMinor: 0, taxIncludedMinor: 0, ...over };
  return { ...i, lineTotalMinor: i.unitPriceMinor * i.quantity - i.discountMinor };
};
// Every earning and refund must keep the ledger identities.
function identities(e) {
  assert.equal(e.netMinor, e.grossMinor - e.discountMinor - e.commissionMinor + e.adjustmentMinor, 'net = gross - discount - commission + adjustment');
  assert.equal(e.platformEarningMinor, e.commissionMinor - e.platformDiscountMinor, 'platform earning = commission - platform discount');
}

describe('finance calculations: rounding', () => {
  it('rounds half up, exactly, even for amounts beyond floating-point precision', () => {
    assert.equal(bpsOf(12345, 1000), 1235, '10% of 123.45 = 12.345 -> 12.35');
    assert.equal(bpsOf(12344, 1000), 1234);
    assert.equal(bpsOf(1, 5000), 1, 'half a paisa rounds up');
    assert.equal(bpsOf(1, 4999), 0);
    assert.equal(bpsOf(0, 1000), 0);
    assert.equal(mulDiv(9_000_000_000_000, 3, 7), 3_857_142_857_143, 'BigInt arithmetic, no float error');
    assert.equal(Object.is(mulDiv(-0, 5, 3), 0), true, 'never negative zero');
    assert.equal(mulDiv(-10, 1, 4), -3, 'negative amounts round half away from zero');
  });
});

describe('finance calculations: commission', () => {
  it('charges rate x base + fixed fee per unit on each basis', () => {
    const i = item({ unitPriceMinor: 100000, quantity: 3, discountMinor: 30000, taxIncludedMinor: 40500 }); // paid 2,700.00 incl. 405.00 GST
    const after = earningFor(i, rule({ rateBps: 1250, fixedFeeMinor: 500 }), {});
    assert.equal(after.commissionBaseMinor, 270000);
    assert.equal(after.commissionMinor, 33750 + 1500, '12.5% of 2,700 + Rs 5 x 3');
    const list = earningFor(i, rule({ rateBps: 1250, basis: 'ITEM_PRICE' }), {});
    assert.equal(list.commissionBaseMinor, 300000);
    assert.equal(list.commissionMinor, 37500);
    const exGst = earningFor(i, rule({ rateBps: 1000, basis: 'ITEM_PRICE_EXCL_GST' }), {});
    assert.equal(exGst.commissionBaseMinor, 229500, 'price after discount without the GST it contains');
    assert.equal(exGst.commissionMinor, 22950);
    for (const e of [after, list, exGst]) identities(e);
  });

  it('never charges more commission than the seller receives, and zero rates are valid', () => {
    const tiny = earningFor(item({ unitPriceMinor: 300, quantity: 1 }), rule({ rateBps: 1000, fixedFeeMinor: 1000 }), {});
    assert.equal(tiny.commissionMinor, 300, 'capped at the seller share');
    assert.equal(tiny.netMinor, 0);
    const free = earningFor(item(), rule({ rateBps: 0 }), {});
    assert.deepEqual([free.commissionMinor, free.netMinor], [0, 100000]);
    const full = earningFor(item(), rule({ rateBps: 10_000 }), {});
    assert.equal(full.netMinor, 0);
  });

  it('refuses inconsistent lines and unknown bases', () => {
    assert.throws(() => earningFor({ ...item(), lineTotalMinor: 1 }, rule(), {}), /Line total/);
    assert.throws(() => earningFor(item(), rule({ basis: 'MAGIC' }), {}), /Unknown commission basis/);
  });
});

describe('finance calculations: discounts', () => {
  const i = item({ unitPriceMinor: 100000, quantity: 1, discountMinor: 20000 }); // customer pays 800.00

  it('a platform-funded coupon: the seller is paid on the full price, the platform bears the discount', () => {
    const e = earningFor(i, rule({ rateBps: 1000 }), { platformCouponFundedBy: 'PLATFORM' });
    assert.deepEqual([e.grossMinor, e.discountMinor, e.platformDiscountMinor], [100000, 0, 20000]);
    assert.equal(e.commissionMinor, 8000, '10% of what the customer paid (basis after discount)');
    assert.equal(e.netMinor, 92000, 'seller gets 1,000 - 80');
    assert.equal(e.platformEarningMinor, -12000, 'platform: 80 commission - 200 coupon');
    assert.equal(e.grossMinor - e.discountMinor - e.platformDiscountMinor, i.lineTotalMinor, 'gross - discounts = what the customer paid');
    identities(e);
  });

  it('a seller-funded discount lowers the seller share; a seller\'s own coupon is always the seller\'s', () => {
    const bySetting = earningFor(i, rule({ rateBps: 1000 }), { platformCouponFundedBy: 'SELLER' });
    const own = earningFor(i, rule({ rateBps: 1000 }), { couponSellerId: 'seller-1', platformCouponFundedBy: 'PLATFORM' });
    for (const e of [bySetting, own]) {
      assert.deepEqual([e.discountMinor, e.platformDiscountMinor, e.commissionMinor, e.netMinor, e.platformEarningMinor], [20000, 0, 8000, 72000, 8000]);
      identities(e);
    }
    assert.deepEqual(splitDiscount(500, { couponSellerId: null, platformCouponFundedBy: 'PLATFORM' }), { discountMinor: 0, platformDiscountMinor: 500 });
  });
});

describe('finance calculations: refunds', () => {
  const earning = earningFor(item({ unitPriceMinor: 33333, quantity: 3, discountMinor: 0 }), rule({ rateBps: 1250, fixedFeeMinor: 100 }), {}); // 999.99, commission 125.00 + 3.00

  it('a full refund reverses the earning exactly', () => {
    const { entry, appliedMinor, excessMinor } = refundFor(earning, { refundMinor: 99999 });
    assert.deepEqual([appliedMinor, excessMinor], [99999, 0]);
    assert.equal(entry.grossMinor, -earning.grossMinor);
    assert.equal(entry.commissionMinor, -earning.commissionMinor);
    assert.equal(entry.netMinor, -earning.netMinor);
    identities(entry);
  });

  it('partial refunds add up to exactly the full reversal, whatever the split (no paisa lost to rounding)', () => {
    for (const parts of [[33333, 33333, 33333], [1, 2, 99996], [50000, 49999], [12345, 54321, 33333], [7, 7, 7, 99978]]) {
      let before = 0;
      const totals = { grossMinor: 0, commissionMinor: 0, netMinor: 0 };
      for (const p of parts) {
        const { entry, appliedMinor } = refundFor(earning, { refundMinor: p, refundedBeforeMinor: before });
        identities(entry);
        assert.equal(-(entry.grossMinor - entry.discountMinor - entry.platformDiscountMinor), appliedMinor, 'each line reverses exactly what was refunded');
        before += appliedMinor;
        for (const k of Object.keys(totals)) totals[k] += entry[k];
      }
      assert.deepEqual(totals, { grossMinor: -earning.grossMinor, commissionMinor: -earning.commissionMinor, netMinor: -earning.netMinor }, `split ${parts}`);
    }
  });

  it('half the value refunded gives back half the commission', () => {
    const e = earningFor(item({ unitPriceMinor: 100000, quantity: 2 }), rule({ rateBps: 1000 }), {});
    const { entry } = refundFor(e, { refundMinor: 100000 });
    assert.deepEqual([entry.grossMinor, entry.commissionMinor, entry.netMinor], [-100000, -10000, -90000]);
  });

  it('caps a refund at what is left on the item and reports the excess', () => {
    const first = refundFor(earning, { refundMinor: 90000 });
    const rest = refundFor(earning, { refundMinor: 20000, refundedBeforeMinor: 90000 });
    assert.deepEqual([rest.appliedMinor, rest.excessMinor], [9999, 10001]);
    assert.equal(first.entry.netMinor + rest.entry.netMinor, -earning.netMinor);
    const none = refundFor(earning, { refundMinor: 500, refundedBeforeMinor: 99999 });
    assert.deepEqual([none.entry, none.appliedMinor, none.excessMinor], [null, 0, 500]);
  });

  it('RETAIN keeps the commission: the seller bears it on a refunded item', () => {
    const { entry } = refundFor(earning, { refundMinor: 99999 }, { refundCommission: 'RETAIN' });
    assert.equal(entry.commissionMinor, 0);
    assert.equal(earning.netMinor + entry.netMinor, -earning.commissionMinor, 'seller ends at minus the commission');
    identities(entry);
  });

  it('a refund after a platform coupon reverses the platform discount too', () => {
    const e = earningFor(item({ unitPriceMinor: 100000, quantity: 1, discountMinor: 20000 }), rule({ rateBps: 1000 }), { platformCouponFundedBy: 'PLATFORM' });
    const half = refundFor(e, { refundMinor: 40000 });
    assert.deepEqual([half.entry.grossMinor, half.entry.platformDiscountMinor, half.entry.commissionMinor, half.entry.netMinor], [-50000, -10000, -4000, -46000]);
    const rest = refundFor(e, { refundMinor: 40000, refundedBeforeMinor: 40000 });
    assert.equal(e.netMinor + half.entry.netMinor + rest.entry.netMinor, 0, 'a full refund leaves the seller at zero');
    assert.equal(e.platformEarningMinor + half.entry.platformEarningMinor + rest.entry.platformEarningMinor, 0, 'and the platform at zero');
  });
});

describe('finance calculations: rule choice', () => {
  const at = '2026-06-15T10:00:00Z';
  const rules = [
    rule({ id: 'global', scope: 'GLOBAL', rateBps: 1000 }),
    rule({ id: 'global-hi', scope: 'GLOBAL', rateBps: 900, priority: 5 }),
    rule({ id: 'parent', scope: 'CATEGORY', categoryId: 'textiles', rateBps: 800 }),
    rule({ id: 'child', scope: 'CATEGORY', categoryId: 'sarees', rateBps: 700 }),
    rule({ id: 'seller', scope: 'SELLER', sellerId: 'meena', rateBps: 500 }),
    rule({ id: 'future', scope: 'SELLER', sellerId: 'asha', rateBps: 100, effectiveFrom: '2026-07-01T00:00:00Z' }),
    rule({ id: 'pending', scope: 'SELLER', sellerId: 'asha', rateBps: 50, status: 'PENDING_APPROVAL' }),
    rule({ id: 'retired', scope: 'SELLER', sellerId: 'ravi', rateBps: 300, status: 'RETIRED', retiredAt: '2026-06-01T00:00:00Z' }),
    rule({ id: 'ended', scope: 'CATEGORY', categoryId: 'pottery', rateBps: 600, effectiveTo: '2026-06-01T00:00:00Z' }),
  ];
  const pick = (ctx) => pickRule(rules, { at, ...ctx })?.id ?? null;

  it('seller beats category (own, then parent) beats global; priority breaks ties', () => {
    assert.equal(pick({ sellerId: 'meena', categoryId: 'sarees', parentCategoryId: 'textiles' }), 'seller');
    assert.equal(pick({ sellerId: 'x', categoryId: 'sarees', parentCategoryId: 'textiles' }), 'child');
    assert.equal(pick({ sellerId: 'x', categoryId: 'dupattas', parentCategoryId: 'textiles' }), 'parent');
    assert.equal(pick({ sellerId: 'x', categoryId: 'other' }), 'global-hi');
  });

  it('ignores rules not yet in effect, not approved, ended or retired before delivery', () => {
    assert.equal(pick({ sellerId: 'asha' }), 'global-hi', 'future and pending rules do not apply');
    assert.equal(pick({ sellerId: 'ravi' }), 'global-hi', 'retired before the delivery');
    assert.equal(pick({ sellerId: 'ravi', at: '2026-05-20T00:00:00Z' }), 'retired', 'a retired rule still prices deliveries made while it was in force');
    assert.equal(pick({ categoryId: 'pottery' }), 'global-hi');
    assert.equal(pick({ categoryId: 'pottery', at: '2026-05-31T23:59:59Z' }), 'ended');
    assert.equal(pickRule([], { at }), null, 'no rule, no commission assumed');
  });
});

describe('finance calculations: settlements and periods', () => {
  it('adds a statement up: gross - discount - commission - refunds + adjustments = net', () => {
    const sale = { entryType: 'EARNING', ...earningFor(item({ unitPriceMinor: 100000, quantity: 2, discountMinor: 20000 }), rule({ rateBps: 1000 }), { platformCouponFundedBy: 'SELLER' }) };
    const ship = { entryType: 'SHIPPING', ...shippingFor(4900) };
    const refund = { entryType: 'REFUND', ...refundFor(sale, { refundMinor: 90000 }).entry };
    const debit = { entryType: 'ADJUSTMENT', ...adjustmentFor(-1500) };
    const t = settlementTotals([sale, ship, refund, debit]);
    assert.equal(t.grossMinor, 200000 + 4900);
    assert.equal(t.discountMinor, 20000);
    assert.equal(t.refundMinor, 90000);
    assert.equal(t.commissionMinor, 18000 - 9000);
    assert.equal(t.adjustmentMinor, -1500);
    assert.equal(t.netMinor, sale.netMinor + ship.netMinor + refund.netMinor + debit.netMinor);
    assert.equal(t.netMinor, 204900 - 20000 - 9000 - 90000 - 1500);
    assert.equal(t.entryCount, 4);
  });

  it('works out weekly, fortnightly and monthly periods, and the one that is due', () => {
    assert.deepEqual(periodContaining('2026-12-17', 'WEEKLY'), { periodStart: '2026-12-14', periodEnd: '2026-12-20' }, 'Monday to Sunday');
    assert.deepEqual(periodContaining('2026-12-14', 'WEEKLY'), { periodStart: '2026-12-14', periodEnd: '2026-12-20' });
    assert.deepEqual(periodContaining('2026-12-20', 'WEEKLY'), { periodStart: '2026-12-14', periodEnd: '2026-12-20' });
    assert.deepEqual(periodContaining('2026-02-20', 'FORTNIGHTLY'), { periodStart: '2026-02-16', periodEnd: '2026-02-28' });
    assert.deepEqual(periodContaining('2028-02-03', 'MONTHLY'), { periodStart: '2028-02-01', periodEnd: '2028-02-29' }, 'leap year');
    assert.deepEqual(duePeriod('2026-12-17', 'WEEKLY'), { periodStart: '2026-12-07', periodEnd: '2026-12-13' });
    assert.deepEqual(duePeriod('2026-12-01', 'MONTHLY'), { periodStart: '2026-11-01', periodEnd: '2026-11-30' });
    assert.deepEqual(duePeriod('2027-01-10', 'FORTNIGHTLY'), { periodStart: '2026-12-16', periodEnd: '2026-12-31' }, 'across a year end');
    const weeks = recentPeriods('2026-12-17', 'WEEKLY', 3);
    assert.deepEqual(weeks.map((w) => w.periodStart), ['2026-12-07', '2026-11-30', '2026-11-23']);
    assert.throws(() => periodContaining('2026-12-17', 'DAILY'), /Unknown settlement cycle/);
  });
});
