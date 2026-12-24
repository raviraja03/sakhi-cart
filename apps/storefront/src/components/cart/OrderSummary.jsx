import { formatINR } from '../../lib/format.js';
import { cn } from '../../lib/cn.js';
import { useT } from '../../i18n/useT.js';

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
  const t = useT();
  const s = (k, vars) => t(`cart.summary.${k}`, vars);
  const free = totals.shippingFree;
  const live = Boolean(totals.fromServer);
  return (
    <dl className={className} aria-label={s('label')}>
      <Row label={s('subtotal', { count: totals.itemCount })} value={formatINR(totals.subtotalPaise)} />
      {totals.mrpSavingsPaise > 0 && (
        <Row label={s('mrpSavings')} value={formatINR(totals.mrpSavingsPaise)} tone="text-leaf" />
      )}
      {totals.discountPaise > 0 && (
        <Row label={s('coupon')} hint={couponCode ? (live ? couponCode : s('couponDemo', { code: couponCode })) : undefined} value={`− ${formatINR(totals.discountPaise)}`} tone="text-leaf" />
      )}
      <Row
        label={live ? s('shipping') : s('shippingEstimated')}
        hint={live ? (totals.shippingNote ?? undefined) : s('demoEstimate')}
        value={totals.itemCount === 0 ? '—' : free ? s('free') : formatINR(totals.shippingPaise)}
        tone={free ? 'text-leaf' : undefined}
      />
      {live
        ? <Row label={s('gst')} hint={s('gstHint')} value={totals.taxIncludedPaise ? formatINR(totals.taxIncludedPaise) : s('included')} />
        : <Row label={s('taxes')} hint={s('taxesHint')} value={s('confirmedLater')} />}
      <Row label={s('total')} value={formatINR(totals.totalPaise)} strong />
    </dl>
  );
}
