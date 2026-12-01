import { formatINR } from '../../lib/format.js';

/**
 * Pure cart pricing (no React, no storage). Everything is integer paise; there is no floating-point money.
 * The rules (coupons, shipping) are DEMO configuration supplied by the caller, never hard-coded here.
 *
 * Order of operations:  subtotal  →  coupon discount  →  shipping (threshold on the pre-coupon subtotal)  →  total.
 * Taxes are deliberately NOT calculated: tax rules are not approved yet.
 */
export const DEFAULT_SHIPPING = { flatPaise: 9900, freeAbovePaise: 149900 };

export const normalizeCode = (code) => String(code ?? '').trim().toUpperCase();

/** Decides whether a coupon code applies to a subtotal, and explains why not when it does not. */
export function evaluateCoupon(code, subtotalPaise, coupons = []) {
  const normalized = normalizeCode(code);
  if (!normalized) return { status: 'none', code: '', message: '' };

  const coupon = coupons.find((c) => c.code === normalized);
  if (!coupon) {
    return { status: 'invalid', code: normalized, message: `“${normalized}” is not a valid demo code.` };
  }
  if (subtotalPaise < coupon.minSubtotalPaise) {
    const shortfallPaise = coupon.minSubtotalPaise - subtotalPaise;
    return { status: 'below-minimum', code: coupon.code, coupon, shortfallPaise, message: `Add ${formatINR(shortfallPaise)} more to use ${coupon.code}.` };
  }
  return { status: 'applied', code: coupon.code, coupon, message: `${coupon.code} applied: ${coupon.description}.` };
}

/** Discount in paise for an APPLICABLE coupon. Never negative and never more than the subtotal. */
export function couponDiscountPaise(coupon, subtotalPaise) {
  if (!coupon || subtotalPaise <= 0) return 0;
  if (coupon.type === 'percent') {
    const raw = Math.round((subtotalPaise * coupon.percent) / 100);
    return Math.min(raw, coupon.maxDiscountPaise ?? raw, subtotalPaise);
  }
  if (coupon.type === 'flat') return Math.min(coupon.amountPaise, subtotalPaise);
  return 0; // 'shipping' coupons change shipping, not the item total
}

export const lineTotal = (line) => line.pricePaise * line.quantity;
export const subtotalOf = (lines) => lines.reduce((sum, l) => sum + lineTotal(l), 0);

/**
 * Totals for a cart. `lines` need { pricePaise, quantity, comparePricePaise? }.
 * Returns everything the cart, checkout and confirmation screens display.
 */
export function computeTotals(lines, { couponCode, coupons = [], shipping = DEFAULT_SHIPPING } = {}) {
  const itemCount = lines.reduce((n, l) => n + l.quantity, 0);
  const subtotalPaise = subtotalOf(lines);
  const mrpSavingsPaise = lines.reduce(
    (sum, l) => sum + (l.comparePricePaise && l.comparePricePaise > l.pricePaise ? (l.comparePricePaise - l.pricePaise) * l.quantity : 0),
    0,
  );

  const coupon = evaluateCoupon(couponCode, subtotalPaise, coupons);
  const applied = coupon.status === 'applied' ? coupon.coupon : null;
  const discountPaise = couponDiscountPaise(applied, subtotalPaise);

  const empty = lines.length === 0;
  const freeByThreshold = subtotalPaise >= shipping.freeAbovePaise;
  const freeByCoupon = applied?.type === 'shipping';
  const shippingFree = !empty && (freeByThreshold || freeByCoupon);
  const shippingPaise = empty || shippingFree ? 0 : shipping.flatPaise;
  const freeShippingRemainingPaise = empty || freeByThreshold ? 0 : shipping.freeAbovePaise - subtotalPaise;

  const totalPaise = Math.max(subtotalPaise - discountPaise, 0) + shippingPaise;

  return {
    itemCount,
    subtotalPaise,
    mrpSavingsPaise,
    coupon,
    discountPaise,
    shippingPaise,
    shippingFree,
    shippingFreeReason: freeByCoupon && !freeByThreshold ? 'coupon' : freeByThreshold ? 'threshold' : null,
    freeShippingRemainingPaise,
    totalPaise,
  };
}
