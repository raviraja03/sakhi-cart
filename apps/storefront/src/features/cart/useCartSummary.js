import { useMemo } from 'react';
import { useCheckoutConfig } from '../../hooks/queries.js';
import { buyableLines, useCartStore } from './cartStore.js';
import { DEFAULT_SHIPPING, computeTotals } from './pricing.js';

/**
 * The cart with its totals, computed locally from the saved lines and the (demo) coupon and shipping config.
 * While the config is still loading the coupon is ignored, so a saved code never flashes "invalid".
 * The mock server recomputes everything from catalogue prices when an order is placed. Lines the server marked out of
 * stock or unavailable (live catalogue) are left out of the totals until they are removed.
 */
export function useCartSummary() {
  const lines = useCartStore((s) => s.lines);
  const couponCode = useCartStore((s) => s.couponCode);
  const config = useCheckoutConfig();
  const coupons = config.data?.coupons;
  const shipping = config.data?.shipping;

  const totals = useMemo(
    () => computeTotals(buyableLines(lines), { couponCode: config.data ? couponCode : '', coupons: coupons ?? [], shipping: shipping ?? DEFAULT_SHIPPING }),
    [lines, couponCode, config.data, coupons, shipping],
  );
  return { lines, couponCode, totals, config, coupons: coupons ?? [], shipping: shipping ?? DEFAULT_SHIPPING };
}
