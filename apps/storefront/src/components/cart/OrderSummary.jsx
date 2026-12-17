import { formatINR } from '../../lib/format.js';
import { cn } from '../../lib/cn.js';

function Row({ label, hint, value, tone, strong }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-4 py-1.5', strong && 'border-t border-line pt-3')}>
      <dt className={cn('text-small', strong ? 'font-semibold text-brown' : 'text-brown-muted')}>
        {label}
        {hint && <span className="block text-caption font-normal text-brown-muted">{hint}</span>}
      </dt>
      <dd className={cn(strong ? 'text-h3' : 'text-small font-medium', tone)}>{value}</dd>
    </div>
  );
}

/**
 * The money breakdown, shared by the cart, checkout and confirmation pages so the numbers can never disagree.
 * `totals` comes from computeTotals() (demo), from the server (live store: totals.fromServer), or from a stored order.
 * Live prices include GST: its amount is shown when the server has worked it out (checkout), otherwise "Included".
 */
export default function OrderSummary({ totals, couponCode, className }) {
  const free = totals.shippingFree;
  const live = Boolean(totals.fromServer);
  return (
    <dl className={className} aria-label="Order summary">
      <Row label={`Subtotal (${totals.itemCount} ${totals.itemCount === 1 ? 'item' : 'items'})`} value={formatINR(totals.subtotalPaise)} />
      {totals.mrpSavingsPaise > 0 && (
        <Row label="Already saved on listed prices" value={formatINR(totals.mrpSavingsPaise)} tone="text-leaf" />
      )}
      {totals.discountPaise > 0 && (
        <Row label="Coupon discount" hint={couponCode ? (live ? couponCode : `${couponCode} (demo)`) : undefined} value={`− ${formatINR(totals.discountPaise)}`} tone="text-leaf" />
      )}
      <Row
        label={live ? 'Shipping' : 'Estimated shipping'}
        hint={live ? (totals.shippingNote ?? undefined) : 'Demo estimate'}
        value={totals.itemCount === 0 ? '—' : free ? 'Free' : formatINR(totals.shippingPaise)}
        tone={free ? 'text-leaf' : undefined}
      />
      {live
        ? <Row label="GST" hint="Included in the prices" value={totals.taxIncludedPaise ? formatINR(totals.taxIncludedPaise) : 'Included'} />
        : <Row label="Taxes" hint="Not calculated in this demo" value="Confirmed later" />}
      <Row label="Total" value={formatINR(totals.totalPaise)} strong />
    </dl>
  );
}
