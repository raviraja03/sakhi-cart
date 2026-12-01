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
 * `totals` comes from computeTotals() (or, on the confirmation page, from the stored order).
 */
export default function OrderSummary({ totals, couponCode, className }) {
  const free = totals.shippingFree;
  return (
    <dl className={className} aria-label="Order summary">
      <Row label={`Subtotal (${totals.itemCount} ${totals.itemCount === 1 ? 'item' : 'items'})`} value={formatINR(totals.subtotalPaise)} />
      {totals.mrpSavingsPaise > 0 && (
        <Row label="Already saved on listed prices" value={formatINR(totals.mrpSavingsPaise)} tone="text-leaf" />
      )}
      {totals.discountPaise > 0 && (
        <Row label="Coupon discount" hint={couponCode ? `${couponCode} (demo)` : undefined} value={`− ${formatINR(totals.discountPaise)}`} tone="text-leaf" />
      )}
      <Row
        label="Estimated shipping"
        hint="Demo estimate"
        value={totals.itemCount === 0 ? '—' : free ? 'Free' : formatINR(totals.shippingPaise)}
        tone={free ? 'text-leaf' : undefined}
      />
      <Row label="Taxes" hint="Not calculated in this demo" value="Confirmed later" />
      <Row label="Total" value={formatINR(totals.totalPaise)} strong />
    </dl>
  );
}
