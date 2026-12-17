/**
 * The price of an order, computed only on the server from catalogue prices. Pure: no database, no clock (tested on its own).
 *
 * Rules (money is integer paise throughout):
 *  - Prices are GST-INCLUSIVE. The GST contained in a line is   taxable × rate / (10000 + rate)   (rate in basis points),
 *    rounded to the paisa, where taxable is the line total after its share of the discount. Nothing is added on top.
 *  - Coupon: PERCENT (basis points, optional cap), FIXED (paise) or FREE_SHIPPING. A seller coupon applies to that seller's
 *    items only. The discount is never more than the eligible items cost, and is shared between eligible lines in
 *    proportion to their totals (largest remainder, so the parts add up exactly).
 *  - Shipping: one charge per order (setting), free from a threshold measured after discounts, or with a FREE_SHIPPING
 *    coupon; shared between the sellers' parts of the order in proportion to their value (largest remainder).
 *  - Payable = items − discount + shipping.
 */

/** Splits `total` across `weights` in proportion, exactly (largest remainder; ties go to the earlier entry). */
export function allocate(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (total === 0 || sum === 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const parts = raw.map(Math.floor);
  let left = total - parts.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left === 0) break;
    parts[i] += 1;
    left -= 1;
  }
  return parts;
}

export const includedGst = (amountMinor, rateBp) => (rateBp > 0 ? Math.round((amountMinor * rateBp) / (10000 + rateBp)) : 0);

/**
 * Why a coupon does not apply to these lines right now, or null when it does. `usage` holds the counts the caller read
 * under lock: { total, byUser }.
 */
export function couponProblem(coupon, lines, { now, usage = { total: coupon?.used_count ?? 0, byUser: 0 } }) {
  if (!coupon || !coupon.is_active) return 'This coupon code is not valid.';
  if (coupon.starts_at && new Date(coupon.starts_at) > now) return 'This coupon is not active yet.';
  if (coupon.ends_at && new Date(coupon.ends_at) <= now) return 'This coupon has expired.';
  if (coupon.usage_limit_total && usage.total >= coupon.usage_limit_total) return 'This coupon has been fully used.';
  if (coupon.usage_limit_per_user && usage.byUser >= coupon.usage_limit_per_user) return 'You have already used this coupon.';
  const eligible = lines.filter((l) => !coupon.seller_id || l.sellerId === coupon.seller_id);
  if (!eligible.length) return 'This coupon does not apply to the items in your cart.';
  const value = eligible.reduce((n, l) => n + l.unitPriceMinor * l.quantity, 0);
  if (value < coupon.min_order_minor) return `Add items worth ₹${((coupon.min_order_minor - value) / 100).toFixed(2)} more to use this coupon.`;
  return null;
}

/**
 * lines: [{ variantId, sellerId, unitPriceMinor, quantity, gstRateBp }] (only lines that can be bought).
 * coupon: a coupons row (snake_case, as read from the database) that already passed couponProblem, or null.
 * shipping: { flatMinor, freeFromMinor (null = never) }.
 */
export function priceOrder({ lines, coupon = null, shipping }) {
  const priced = lines.map((l) => ({ ...l, grossMinor: l.unitPriceMinor * l.quantity }));
  const subtotalMinor = priced.reduce((n, l) => n + l.grossMinor, 0);

  // Discount on items.
  let discountMinor = 0;
  const eligible = coupon ? priced.map((l) => !coupon.seller_id || l.sellerId === coupon.seller_id) : priced.map(() => false);
  const eligibleValue = priced.reduce((n, l, i) => n + (eligible[i] ? l.grossMinor : 0), 0);
  if (coupon?.discount_type === 'PERCENT') {
    discountMinor = Math.floor((eligibleValue * coupon.discount_value) / 10000);
    if (coupon.max_discount_minor) discountMinor = Math.min(discountMinor, coupon.max_discount_minor);
  } else if (coupon?.discount_type === 'FIXED') {
    discountMinor = Math.min(coupon.discount_value, eligibleValue);
  }
  const lineDiscounts = allocate(discountMinor, priced.map((l, i) => (eligible[i] ? l.grossMinor : 0)));

  // Shipping.
  const afterDiscount = subtotalMinor - discountMinor;
  const baseShipping = subtotalMinor > 0 ? shipping.flatMinor : 0;
  const freeByThreshold = shipping.freeFromMinor !== null && shipping.freeFromMinor !== undefined && afterDiscount >= shipping.freeFromMinor;
  const freeByCoupon = coupon?.discount_type === 'FREE_SHIPPING';
  const shippingMinor = freeByThreshold || freeByCoupon ? 0 : baseShipping;

  const items = priced.map((l, i) => {
    const lineTotalMinor = l.grossMinor - lineDiscounts[i];
    return { ...l, discountMinor: lineDiscounts[i], lineTotalMinor, taxIncludedMinor: includedGst(lineTotalMinor, l.gstRateBp ?? 0) };
  });

  // Seller groups, with their share of the shipping charge.
  const sellerIds = [...new Set(items.map((i) => i.sellerId))];
  const groups = sellerIds.map((sellerId) => {
    const mine = items.filter((i) => i.sellerId === sellerId);
    return {
      sellerId,
      subtotalMinor: mine.reduce((n, i) => n + i.grossMinor, 0),
      discountMinor: mine.reduce((n, i) => n + i.discountMinor, 0),
      taxIncludedMinor: mine.reduce((n, i) => n + i.taxIncludedMinor, 0),
    };
  });
  const shippingShares = allocate(shippingMinor, groups.map((g) => g.subtotalMinor - g.discountMinor));
  groups.forEach((g, i) => {
    g.shippingMinor = shippingShares[i];
    g.totalMinor = g.subtotalMinor - g.discountMinor + g.shippingMinor;
  });

  return {
    items,
    groups,
    subtotalMinor,
    discountMinor,
    shippingMinor,
    shippingWaived: (freeByThreshold || freeByCoupon) && baseShipping > 0 ? { minor: baseShipping, by: freeByCoupon ? 'coupon' : 'threshold' } : null,
    freeShippingFromMinor: shipping.freeFromMinor ?? null,
    taxMinor: 0,
    taxIncludedMinor: items.reduce((n, i) => n + i.taxIncludedMinor, 0),
    totalMinor: subtotalMinor - discountMinor + shippingMinor,
    // What the coupon saved the customer, items and shipping together (recorded on the redemption).
    couponValueMinor: discountMinor + (freeByCoupon && baseShipping > 0 ? baseShipping : 0),
  };
}
