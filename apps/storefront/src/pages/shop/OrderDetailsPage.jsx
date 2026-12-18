import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock, Package, RotateCcw, Truck } from 'lucide-react';
import { checkoutApi } from '../../data/api/shopApi.js';
import RequireAuth from '../../features/auth/RequireAuth.jsx';
import { totalsFromServer } from '../../features/cart/useCartSummary.js';
import { payAgain } from '../../features/checkout/payOrder.js';
import { formatDateTime, formatINR } from '../../lib/format.js';
import OrderSummary from '../../components/cart/OrderSummary.jsx';
import PageHeader from '../../components/layout/PageHeader.jsx';
import PageMeta from '../../components/layout/PageMeta.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Modal from '../../components/ui/Modal.jsx';
import ResourceNotFound from '../../components/ui/ResourceNotFound.jsx';
import { TextSkeleton } from '../../components/ui/Skeleton.jsx';
import Textarea from '../../components/ui/Textarea.jsx';
import { useToast } from '../../components/ui/toast/useToast.js';

const TONE = { CONFIRMED: 'green', DELIVERED: 'green', COMPLETED: 'green', CANCELLED: 'pink', PENDING_PAYMENT: 'gold' };
const REFUND_TEXT = { REQUESTED: 'Requested', APPROVED: 'Starting', PROCESSING: 'On its way', COMPLETED: 'Refunded', FAILED: 'Delayed', REJECTED: 'Not approved' };
const PAYMENT_TEXT = { CREATED: 'Started', PENDING: 'Waiting', AUTHORIZED: 'Being confirmed', CAPTURED: 'Paid', FAILED: 'Failed', CANCELLED: 'Cancelled', EXPIRED: 'Expired' };

/** Cancels the order, or chosen items, with a reason. */
function CancelDialog({ order, itemIds, onClose, onDone }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const whole = !itemIds;
  async function submit(e) {
    e.preventDefault();
    if (reason.trim().length < 3) { setError('Tell us briefly why (at least 3 characters).'); return; }
    setBusy(true);
    try {
      const result = await checkoutApi.cancel(order.id, { reason: reason.trim(), ...(itemIds && { itemIds }) });
      toast.success(result.refund ? `Cancelled. A refund of ${formatINR(result.refund.amountMinor)} has been started.` : 'Cancelled.');
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open onClose={onClose} title={whole ? `Cancel order ${order.orderNumber}?` : 'Cancel this item?'} size="sm">
      <form onSubmit={submit} className="space-y-4">
        <p className="text-small text-ink">
          {order.paymentStatus === 'PENDING' || order.status === 'PENDING_PAYMENT'
            ? 'Nothing has been charged for this order.'
            : 'The money for what you cancel is refunded to your original payment method, usually within 5 to 7 working days.'}
        </p>
        <FormField label="Reason" required error={error}>{(f) => <Textarea rows={3} value={reason} onChange={(e) => { setReason(e.target.value); setError(''); }} {...f} />}</FormField>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose}>Keep it</Button>
          <Button type="submit" loading={busy}>{whole ? 'Cancel order' : 'Cancel item'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function OrderView({ id }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const pending = params.get('pending') === '1';
  const justPlaced = params.get('placed') === '1';
  const details = useQuery({ queryKey: ['me', 'order', id], queryFn: () => checkoutApi.details(id) });
  const [cancel, setCancel] = useState(null); // { itemIds } or { itemIds: null }
  const [paying, setPaying] = useState(false);
  const [checks, setChecks] = useState(0);

  // After paying, the server may still be confirming with the gateway: check every 3 seconds for about a minute.
  const order = details.data;
  const waiting = order?.status === 'PENDING_PAYMENT' && (pending || checks > 0) && checks < 20;
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(async () => {
      await checkoutApi.status(id, true).catch(() => {});
      setChecks((n) => n + 1);
      details.refetch();
    }, 3000);
    return () => clearTimeout(timer);
  }, [waiting, checks, id, details]);
  useEffect(() => {
    if (order && order.status !== 'PENDING_PAYMENT' && pending) setParams({ placed: '1' }, { replace: true });
  }, [order, pending, setParams]);

  if (details.isPending) return <div className="container-page py-10"><TextSkeleton lines={8} /></div>;
  if (details.isError) {
    return details.error?.status === 404
      ? <ResourceNotFound what="order" />
      : <div className="container-page py-10"><ErrorState title="We could not load this order" onRetry={() => details.refetch()} /></div>;
  }

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['me', 'order', id] });
  async function payNow() {
    setPaying(true);
    try {
      const result = await payAgain(order.id);
      if (result.outcome === 'confirmed') toast.success('Payment received. Thank you!');
      else if (result.outcome === 'pending') { toast.info('We are confirming your payment with the bank.'); setChecks(1); }
      else if (result.outcome === 'failed') toast.error(`${result.reason} You can try again.`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setPaying(false);
      refresh();
    }
  }

  const totals = { ...totalsFromServer({ itemCount: order.sellers.flatMap((g) => g.items).filter((i) => i.status !== 'CANCELLED').reduce((n, i) => n + i.quantity, 0), subtotalMinor: order.totals.subtotalMinor, discountMinor: order.totals.discountMinor, shippingMinor: order.totals.shippingMinor, totalMinor: order.totals.totalMinor }, null), taxIncludedPaise: order.totals.taxIncludedMinor };

  return (
    <div className="container-page grid gap-8 py-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-12">
      <div className="min-w-0 space-y-6">
        {justPlaced && order.paymentStatus === 'PAID' && (
          <div role="status" className="flex gap-3 rounded-lg border border-leaf/30 bg-leaf-50 p-4 text-small text-leaf-600">
            <CheckCircle2 className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
            <p>Thank you! We have received your payment and sent your order to the makers.</p>
          </div>
        )}
        {order.status === 'PENDING_PAYMENT' && (
          <div role="status" className="rounded-lg border border-gold bg-gold-50 p-4 text-small text-brown">
            {waiting
              ? <p className="flex items-center gap-2"><Clock className="size-4" aria-hidden="true" /> Confirming your payment with the bank. This page updates by itself.</p>
              : <p>This order is waiting for payment{order.paymentDueAt ? `; your items are held until ${formatDateTime(order.paymentDueAt)}` : ''}.</p>}
            {order.canPay && !waiting && <Button className="mt-3" loading={paying} onClick={payNow}>Pay {formatINR(order.totals.totalMinor)} now</Button>}
          </div>
        )}

        {order.sellers.map((g) => (
          <section key={g.id} aria-label={`From ${g.sellerName}`} className="rounded-lg border border-line bg-white p-5 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-h4">From <Link to={`/sellers/${g.sellerSlug}`} className="hover:text-pink">{g.sellerName}</Link></h2>
              <Badge tone={TONE[g.status] ?? 'neutral'} size="sm">{g.status.toLowerCase().replace(/_/g, ' ')}</Badge>
            </div>
            <ul className="mt-3 divide-y divide-line">
              {g.items.map((i) => (
                <li key={i.id} className="flex items-center gap-3 py-3">
                  {i.imageUrl ? <img src={i.imageUrl} alt="" className="size-16 shrink-0 rounded-md object-cover" /> : <span className="grid size-16 shrink-0 place-items-center rounded-md bg-brown-50"><Package className="size-5 text-brown-muted" aria-hidden="true" /></span>}
                  <div className="min-w-0 flex-1 text-small">
                    {i.slug ? <Link to={`/products/${i.slug}`} className="font-medium text-brown hover:text-pink">{i.title}</Link> : <p className="font-medium text-brown">{i.title}</p>}
                    <p className="text-brown-muted">{i.variant ? `${i.variant} · ` : ''}Qty {i.quantity} · {formatINR(i.lineTotalMinor)}{i.status === 'CANCELLED' && <span className="ml-1 text-pink-600">· cancelled</span>}</p>
                  </div>
                  {i.canCancel && <Button variant="link" size="sm" onClick={() => setCancel({ itemIds: [i.id] })}>Cancel item</Button>}
                </li>
              ))}
            </ul>
            {g.shipments.map((s) => (
              <p key={s.id} className="mt-2 flex items-center gap-2 text-small text-brown-muted">
                <Truck className="size-4" aria-hidden="true" /> {s.carrier ?? 'Courier'} {s.trackingNumber ? `· ${s.trackingNumber}` : ''} · {s.status.toLowerCase().replace(/_/g, ' ')}
                {s.trackingUrl && <a href={s.trackingUrl} target="_blank" rel="noreferrer noopener" className="text-pink underline underline-offset-4">Track</a>}
              </p>
            ))}
          </section>
        ))}

        <section aria-labelledby="timeline-title" className="rounded-lg border border-line bg-white p-5 shadow-card">
          <h2 id="timeline-title" className="text-h4">What has happened</h2>
          <ol className="mt-3 space-y-3 border-l-2 border-line pl-4">
            {order.timeline.map((t, n) => (
              <li key={n} className="text-small">
                <p className="font-medium text-brown">{t.statusText} <span className="font-normal text-brown-muted">· {formatDateTime(t.at)}</span></p>
                {t.note && <p className="text-ink">{t.note}</p>}
              </li>
            ))}
          </ol>
        </section>
      </div>

      <aside className="space-y-5 self-start">
        <section aria-label="Payment" className="space-y-4 rounded-lg border border-line bg-white p-5 shadow-card">
          <OrderSummary totals={totals} couponCode={order.totals.couponCode ?? ''} />
          {order.payments.length > 0 && (
            <div className="border-t border-line pt-3 text-small">
              <h3 className="font-semibold text-brown">Payments</h3>
              <ul className="mt-1 space-y-1 text-brown-muted">
                {order.payments.map((p) => <li key={p.attempt}>{PAYMENT_TEXT[p.status] ?? p.status}{p.method ? ` · ${p.method.toLowerCase()}` : ''} · {formatINR(p.amountMinor)}{p.failureReason ? ` · ${p.failureReason}` : ''}</li>)}
              </ul>
            </div>
          )}
          {order.refunds.length > 0 && (
            <div className="border-t border-line pt-3 text-small">
              <h3 className="flex items-center gap-1 font-semibold text-brown"><RotateCcw className="size-4" aria-hidden="true" /> Refunds</h3>
              <ul className="mt-1 space-y-1 text-brown-muted">
                {order.refunds.map((r) => <li key={r.id}>{formatINR(r.amountMinor)} · {REFUND_TEXT[r.status] ?? r.status}</li>)}
              </ul>
            </div>
          )}
        </section>
        {order.address && (
          <section aria-label="Delivery address" className="rounded-lg border border-line bg-white p-5 text-small shadow-card">
            <h3 className="font-semibold text-brown">Delivering to</h3>
            <p className="mt-1 text-ink">{order.address.fullName}<br />{order.address.line1}{order.address.line2 ? `, ${order.address.line2}` : ''}<br />{order.address.city}, {order.address.state} {order.address.pincode}<br />{order.address.phone}</p>
          </section>
        )}
        {order.canCancel && <Button variant="neutral" fullWidth onClick={() => setCancel({ itemIds: null })}>Cancel order</Button>}
        <Button as={Link} to={`/account/support/new?order=${order.id}`} variant="secondary" fullWidth>Get help with this order</Button>
      </aside>

      {cancel && <CancelDialog order={order} itemIds={cancel.itemIds} onClose={() => setCancel(null)} onDone={() => { setCancel(null); refresh(); }} />}
    </div>
  );
}

export default function OrderDetailsPage() {
  const { id } = useParams();
  const details = useQuery({ queryKey: ['me', 'order', id], queryFn: () => checkoutApi.details(id), enabled: false });
  const title = details.data ? `Order ${details.data.orderNumber}` : 'Your order';
  return (
    <>
      <PageMeta title={title} noindex />
      <PageHeader title={title} breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Account', to: '/account' }, { label: 'Order' }]} />
      <RequireAuth><OrderView id={id} /></RequireAuth>
    </>
  );
}
