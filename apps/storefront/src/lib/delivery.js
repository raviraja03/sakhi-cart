/**
 * DEMO ONLY: a deterministic stand-in for a courier serviceability lookup. It derives a plausible-looking
 * window from the PIN so the UI states can be shown. It is NOT a real delivery promise, and the component says so.
 * Real serviceability and dates arrive with the shipping integration (Milestone 2).
 */
export function demoDeliveryEstimate(pin, { madeToOrderDays } = {}) {
  const zone = Number(pin[0]);
  if (zone === 9) return { ok: false };
  const base = 3 + (zone % 4);
  const lead = madeToOrderDays ?? 0;
  return { ok: true, minDays: base + lead, maxDays: base + 3 + lead };
}
