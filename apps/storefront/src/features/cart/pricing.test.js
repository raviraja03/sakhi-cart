import { describe, expect, it } from 'vitest';
import { coupons, demoShipping } from '../../data/demo/coupons.js';
import { computeTotals, couponDiscountPaise, evaluateCoupon, normalizeCode } from './pricing.js';

const line = (pricePaise, quantity = 1, comparePricePaise = null) => ({ pricePaise, quantity, comparePricePaise });
const totals = (lines, couponCode = '') => computeTotals(lines, { couponCode, coupons, shipping: demoShipping });

describe('subtotal, shipping and total', () => {
  it('sums line totals in paise', () => {
    const t = totals([line(29900, 2), line(19900, 1)]);
    expect(t.subtotalPaise).toBe(29900 * 2 + 19900);
    expect(t.itemCount).toBe(3);
  });

  it('charges the flat estimate below the threshold and nothing above it', () => {
    expect(totals([line(100000)]).shippingPaise).toBe(demoShipping.flatPaise);
    expect(totals([line(100000)]).totalPaise).toBe(100000 + demoShipping.flatPaise);
    expect(totals([line(149900)]).shippingPaise).toBe(0); // exactly at the threshold is free
    expect(totals([line(149900)]).shippingFree).toBe(true);
    expect(totals([line(149899)]).shippingPaise).toBe(demoShipping.flatPaise);
  });

  it('reports how much more is needed for free shipping', () => {
    expect(totals([line(100000)]).freeShippingRemainingPaise).toBe(49900);
    expect(totals([line(200000)]).freeShippingRemainingPaise).toBe(0);
  });

  it('is all zeros for an empty cart (no shipping charged on nothing)', () => {
    const t = totals([]);
    expect(t).toMatchObject({ itemCount: 0, subtotalPaise: 0, discountPaise: 0, shippingPaise: 0, totalPaise: 0, freeShippingRemainingPaise: 0 });
    expect(t.shippingFree).toBe(false);
  });

  it('reports savings against listed prices', () => {
    expect(totals([line(80000, 2, 100000), line(5000, 1)]).mrpSavingsPaise).toBe(40000);
  });

  it('never produces fractional paise', () => {
    for (const code of ['', 'SAKHI10', 'WELCOME100', 'FESTIVE15', 'FREESHIP']) {
      for (const price of [49901, 123457, 299999, 1]) {
        const t = totals([line(price, 3)], code);
        expect(Number.isInteger(t.totalPaise), `${code} ${price}`).toBe(true);
        expect(Number.isInteger(t.discountPaise), `${code} ${price}`).toBe(true);
      }
    }
  });
});

describe('coupons', () => {
  it('ignores blank input and normalises case and spaces', () => {
    expect(evaluateCoupon('', 100000, coupons).status).toBe('none');
    expect(normalizeCode('  sakhi10 ')).toBe('SAKHI10');
    expect(evaluateCoupon(' sakhi10 ', 100000, coupons).status).toBe('applied');
  });

  it('rejects unknown codes with a clear message', () => {
    const r = evaluateCoupon('NOPE', 100000, coupons);
    expect(r.status).toBe('invalid');
    expect(r.message).toMatch(/not a valid demo code/i);
  });

  it('SAKHI10: 10% off, capped at ₹500, minimum ₹499', () => {
    expect(totals([line(100000)], 'SAKHI10').discountPaise).toBe(10000);
    expect(totals([line(1000000)], 'SAKHI10').discountPaise).toBe(50000); // cap
    const below = totals([line(40000)], 'SAKHI10');
    expect(below.coupon.status).toBe('below-minimum');
    expect(below.coupon.shortfallPaise).toBe(9900);
    expect(below.coupon.message).toBe('Add ₹99 more to use SAKHI10.');
    expect(below.discountPaise).toBe(0);
  });

  it('WELCOME100: flat ₹100 off from ₹999, never more than the subtotal', () => {
    expect(totals([line(99900)], 'WELCOME100').discountPaise).toBe(10000);
    expect(totals([line(99899)], 'WELCOME100').discountPaise).toBe(0);
    expect(couponDiscountPaise({ type: 'flat', amountPaise: 10000 }, 4000)).toBe(4000);
  });

  it('FESTIVE15: 15% off, capped at ₹1,000, minimum ₹2,500', () => {
    expect(totals([line(250000)], 'FESTIVE15').discountPaise).toBe(37500);
    expect(totals([line(900000)], 'FESTIVE15').discountPaise).toBe(100000);
    expect(totals([line(249900)], 'FESTIVE15').coupon.status).toBe('below-minimum');
  });

  it('FREESHIP: waives shipping, not the item total', () => {
    const t = totals([line(60000)], 'FREESHIP');
    expect(t.discountPaise).toBe(0);
    expect(t.shippingPaise).toBe(0);
    expect(t.shippingFree).toBe(true);
    expect(t.shippingFreeReason).toBe('coupon');
    expect(t.totalPaise).toBe(60000);
  });

  it('total = subtotal - discount + shipping', () => {
    const t = totals([line(100000, 1)], 'SAKHI10');
    expect(t.totalPaise).toBe(100000 - 10000 + demoShipping.flatPaise);
  });

  it('shipping threshold is measured BEFORE the coupon discount', () => {
    // 1,600 rupees: free shipping by threshold, even though SAKHI10 brings the payable amount under 1,499.
    const t = totals([line(160000)], 'SAKHI10');
    expect(t.shippingFree).toBe(true);
    expect(t.totalPaise).toBe(160000 - 16000);
  });

  it('a coupon stops applying when the cart shrinks below its minimum', () => {
    expect(totals([line(60000)], 'SAKHI10').coupon.status).toBe('applied');
    expect(totals([line(30000)], 'SAKHI10').coupon.status).toBe('below-minimum');
    expect(totals([line(30000)], 'SAKHI10').discountPaise).toBe(0);
  });

  it('discount is never negative and never exceeds the subtotal', () => {
    expect(couponDiscountPaise(null, 1000)).toBe(0);
    expect(couponDiscountPaise({ type: 'percent', percent: 150 }, 1000)).toBe(1000);
    expect(couponDiscountPaise({ type: 'percent', percent: 10 }, 0)).toBe(0);
  });
});
