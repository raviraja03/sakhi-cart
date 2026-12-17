import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { allocate, couponProblem, includedGst, priceOrder } from '../src/modules/checkout/pricing.js';

const line = (over) => ({ variantId: 'v', sellerId: 'A', unitPriceMinor: 100000, quantity: 1, gstRateBp: 0, ...over });
const shipping = { flatMinor: 9900, freeFromMinor: 149900 };
const coupon = (over) => ({
  is_active: true, starts_at: null, ends_at: null, usage_limit_total: null, usage_limit_per_user: null, used_count: 0,
  seller_id: null, min_order_minor: 0, discount_type: 'PERCENT', discount_value: 1000, max_discount_minor: null, ...over,
});

describe('order pricing (server side, paise)', () => {
  it('splits amounts exactly in proportion', () => {
    assert.deepEqual(allocate(100, [1, 1, 1]), [34, 33, 33]);
    assert.deepEqual(allocate(0, [5, 5]), [0, 0]);
    assert.deepEqual(allocate(7, [0, 10]), [0, 7]);
    const parts = allocate(9900, [79900, 189900, 12345]);
    assert.equal(parts.reduce((a, b) => a + b, 0), 9900);
  });

  it('extracts the GST contained in an inclusive price', () => {
    assert.equal(includedGst(118000, 1800), 18000);
    assert.equal(includedGst(105000, 500), 5000);
    assert.equal(includedGst(99900, 0), 0);
  });

  it('charges shipping below the threshold and waives it from the threshold (after discount)', () => {
    const small = priceOrder({ lines: [line({ unitPriceMinor: 79900 })], shipping });
    assert.equal(small.shippingMinor, 9900);
    assert.equal(small.totalMinor, 89800);
    const big = priceOrder({ lines: [line({ unitPriceMinor: 79900, quantity: 2 })], shipping });
    assert.equal(big.shippingMinor, 0);
    assert.deepEqual(big.shippingWaived, { minor: 9900, by: 'threshold' });
    // 2 × 799 = 1598, 10% off → 1439 < 1499, so shipping comes back.
    const discounted = priceOrder({ lines: [line({ unitPriceMinor: 79900, quantity: 2 })], coupon: coupon(), shipping });
    assert.equal(discounted.discountMinor, 15980);
    assert.equal(discounted.shippingMinor, 9900);
    assert.equal(discounted.totalMinor, 159800 - 15980 + 9900);
    assert.equal(priceOrder({ lines: [line()], shipping: { flatMinor: 5000, freeFromMinor: null } }).shippingMinor, 5000);
  });

  it('caps percentage coupons, limits fixed ones to the items, and keeps seller coupons to that seller', () => {
    assert.equal(priceOrder({ lines: [line({ unitPriceMinor: 1000000 })], coupon: coupon({ max_discount_minor: 50000 }), shipping }).discountMinor, 50000);
    assert.equal(priceOrder({ lines: [line({ unitPriceMinor: 30000 })], coupon: coupon({ discount_type: 'FIXED', discount_value: 50000 }), shipping }).discountMinor, 30000);
    const mixed = priceOrder({ lines: [line({ sellerId: 'A', unitPriceMinor: 100000 }), line({ variantId: 'w', sellerId: 'B', unitPriceMinor: 100000 })], coupon: coupon({ seller_id: 'B' }), shipping });
    assert.deepEqual(mixed.items.map((i) => i.discountMinor), [0, 10000]);
    assert.deepEqual(mixed.groups.map((g) => [g.sellerId, g.discountMinor]), [['A', 0], ['B', 10000]]);
  });

  it('records GST per line after the discount, and shares shipping between sellers so every total adds up', () => {
    const r = priceOrder({
      lines: [line({ sellerId: 'A', unitPriceMinor: 59900, quantity: 1, gstRateBp: 1200 }), line({ variantId: 'w', sellerId: 'B', unitPriceMinor: 29900, quantity: 2, gstRateBp: 500 })],
      coupon: coupon({ discount_type: 'FIXED', discount_value: 10000 }), shipping,
    });
    assert.equal(r.subtotalMinor, 119700);
    assert.equal(r.items.reduce((n, i) => n + i.discountMinor, 0), 10000);
    for (const i of r.items) assert.equal(i.lineTotalMinor, i.unitPriceMinor * i.quantity - i.discountMinor);
    assert.equal(r.items[0].taxIncludedMinor, includedGst(r.items[0].lineTotalMinor, 1200));
    assert.equal(r.groups.reduce((n, g) => n + g.shippingMinor, 0), r.shippingMinor);
    assert.equal(r.groups.reduce((n, g) => n + g.totalMinor, 0), r.totalMinor);
    assert.equal(r.totalMinor, r.subtotalMinor - r.discountMinor + r.shippingMinor + r.taxMinor);
  });

  it('values a free-shipping coupon at the waived charge', () => {
    const r = priceOrder({ lines: [line({ unitPriceMinor: 50000 })], coupon: coupon({ discount_type: 'FREE_SHIPPING', discount_value: 0 }), shipping });
    assert.equal(r.shippingMinor, 0);
    assert.equal(r.discountMinor, 0);
    assert.equal(r.couponValueMinor, 9900);
  });

  it('explains why a coupon does not apply', () => {
    const now = new Date('2026-12-17T10:00:00Z');
    const lines = [line({ unitPriceMinor: 40000 })];
    assert.equal(couponProblem(coupon(), lines, { now }), null);
    assert.match(couponProblem(coupon({ is_active: false }), lines, { now }), /not valid/);
    assert.match(couponProblem(coupon({ ends_at: '2026-12-01' }), lines, { now }), /expired/);
    assert.match(couponProblem(coupon({ starts_at: '2027-01-01' }), lines, { now }), /not active yet/);
    assert.match(couponProblem(coupon({ usage_limit_total: 5 }), lines, { now, usage: { total: 5, byUser: 0 } }), /fully used/);
    assert.match(couponProblem(coupon({ usage_limit_per_user: 1 }), lines, { now, usage: { total: 0, byUser: 1 } }), /already used/);
    assert.match(couponProblem(coupon({ min_order_minor: 49900 }), lines, { now }), /₹99\.00 more/);
    assert.match(couponProblem(coupon({ seller_id: 'Z' }), lines, { now }), /does not apply/);
  });
});
