import { useMemo } from 'react';
import { useCheckoutConfig } from '../../hooks/queries.js';
import { liveData } from '../../data/api/source.js';
import { buyableLines, useCartStore } from './cartStore.js';
import { DEFAULT_SHIPPING, computeTotals } from './pricing.js';

/**
 * The server's cart totals (live catalogue) in the shape the cart screens use. The server prices the cart with its coupon
 * and the shipping rule; nothing is computed here.
 */
export function totalsFromServer(t, coupon) {
  const afterDiscount = t.subtotalMinor - t.discountMinor;
  return {
    itemCount: t.itemCount,
    subtotalPaise: t.subtotalMinor,
    mrpSavingsPaise: t.savingsMinor ?? 0,
    coupon: coupon?.code
      ? { status: coupon.applied ? 'applied' : 'below-minimum', code: coupon.code, message: coupon.applied ? `${coupon.code} applied.` : coupon.message }
      : { status: 'none', code: '', message: '' },
    discountPaise: t.discountMinor,
    shippingPaise: t.shippingMinor,
    shippingFree: t.itemCount > 0 && t.shippingMinor === 0,
    shippingFreeReason: t.shippingWaived?.by ?? null,
    freeShippingRemainingPaise: t.freeShippingFromMinor === null || t.freeShippingFromMinor === undefined ? null : Math.max(t.freeShippingFromMinor - afterDiscount, 0),
    totalPaise: t.totalMinor,
    fromServer: true,
  };
}

/**
 * The cart with its totals. Demo data: computed locally from the saved lines and the demo coupon and shipping config
 * (while the config is loading the coupon is ignored, so a saved code never flashes "invalid"); the mock server recomputes
 * everything when an order is placed. Live catalogue: the server's totals, refreshed with every cart change. Lines the
 * server marked out of stock or unavailable are left out of the totals until they are removed.
 */
export function useCartSummary() {
  const lines = useCartStore((s) => s.lines);
  const couponCode = useCartStore((s) => s.couponCode);
  const serverTotals = useCartStore((s) => s.serverTotals);
  const serverCoupon = useCartStore((s) => s.serverCoupon);
  const config = useCheckoutConfig();
  const coupons = config.data?.coupons;
  const shipping = config.data?.shipping;

  const totals = useMemo(() => {
    if (liveData && serverTotals) return totalsFromServer(serverTotals, serverCoupon);
    return computeTotals(buyableLines(lines), { couponCode: config.data ? couponCode : '', coupons: coupons ?? [], shipping: shipping ?? DEFAULT_SHIPPING });
  }, [lines, couponCode, config.data, coupons, shipping, serverTotals, serverCoupon]);

  const liveShipping = liveData && serverTotals
    ? { flatPaise: serverTotals.shippingWaived?.minor ?? serverTotals.shippingMinor, freeAbovePaise: serverTotals.freeShippingFromMinor ?? null }
    : null;
  return {
    lines,
    couponCode: liveData ? serverCoupon?.code ?? '' : couponCode,
    totals,
    config,
    coupons: coupons ?? [],
    shipping: liveShipping ?? shipping ?? DEFAULT_SHIPPING,
  };
}
