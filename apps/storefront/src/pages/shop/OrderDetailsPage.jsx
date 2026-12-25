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
import { useT } from '../../i18n/useT.js';

const TONE = { CONFIRMED: 'green', DELIVERED: 'green', COMPLETED: 'green', CANCELLED: 'pink', PENDING_PAYMENT: 'gold' };
/** A server status in the visitor's language; an unknown one is shown as the server sends it, made readable. */
const statusText = (t, group, status) => t.or(`account.order.${group}.${status}`, String(status).toLowerCase().replace(/_/g, ' '));

/** Cancels the order, or chosen items, with a reason. */
function CancelDialog({ order, itemIds, onClose, onDone }) {
  const t = useT();
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const whole = !itemIds;
  async function submit(e) {
    e.preventDefault();
    if (reason.trim().length < 3) { setError(t('account.order.reasonShort')); return; }
    setBusy(true);
    try {
      const result = await checkoutApi.cancel(order.id, { reason: reason.trim(), ...(itemIds && { itemIds }) });
      toast.success(result.refund ? t('account.order.cancelledRefund', { amount: formatINR(result.refund.amountMinor) }) : t('account.order.cancelled'));
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open onClose={onClose} title={whole ? t('account.order.cancelOrderTitle', { number: order.orderNumber }) : t('account.order.cancelItemTitle')} size="sm">
      <form onSubmit={submit} className="space-y-4">
        <p className="text-small text-ink">
          {order.paymentStatus === 'PENDING' || order.status === 'PENDING_PAYMENT'
            ? t('account.order.nothingCharged')
            : t('account.order.refundNote')}
        </p>
        <FormField label={t('account.order.reason')} required error={error}>{(f) => <Textarea rows={3} value={reason} onChange={(e) => { setReason(e.target.value); setError(''); }} {...f} />}</FormField>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose}>{t('account.order.keep')}</Button>
          <Button type="submit" loading={busy}>{whole ? t('account.order.cancelOrder') : t('account.order.cancelItem')}</Button>
        </div>
      </form>
    </Modal>
  );
}

function OrderView({ id }) {
  const t = useT();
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
      : <div className="container-page py-10"><ErrorState title={t('account.order.loadError')} onRetry={() => details.refetch()} /></div>;
  }

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['me', 'order', id] });
  async function payNow() {
    setPaying(true);
    try {
      const result = await payAgain(order.id);
      if (result.outcome === 'confirmed') toast.success(t('account.order.paid'));
      else if (result.outcome === 'pending') { toast.info(t('account.order.confirming')); setChecks(1); }
      else if (result.outcome === 'failed') toast.error(t('account.order.failed', { reason: result.reason }));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setPaying(false);
      refresh();
    }
  }

  const totals = { ...totalsFromServer({ itemCount: order.sellers.flatMap((g) => g.items).filter((i) => i.status !== 'CANCELLED').reduce((n, i) => n + i.quantity, 0), subtotalMinor: order.totals.subtotalMinor, discountMinor: order.totals.discountMinor, shippingMinor: order.totals.shippingMinor, totalMinor: order.totals.totalMinor }, null), taxIncludedPaise: order.totals.taxIncludedMinor };

  return (
    <div className="container-page grid grid-cols-[minmax(0,1fr)] gap-8 py-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-12">
      <div className="min-w-0 space-y-6">
        {justPlaced && order.paymentStatus === 'PAID' && (
          <div role="status" className="flex gap-3 rounded-lg border border-leaf/30 bg-leaf-50 p-4 text-small text-leaf-600">
            <CheckCircle2 className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
            <p>{t('account.order.thanks')}</p>
          </div>
        )}
        {order.status === 'PENDING_PAYMENT' && (
          <div role="status" className="rounded-lg border border-gold bg-gold-50 p-4 text-small text-brown">
            {waiting
              ? <p className="flex items-center gap-2"><Clock className="size-4" aria-hidden="true" /> {t('account.order.confirmingPage')}</p>
              : <p>{order.paymentDueAt ? t('account.order.waitingUntil', { when: formatDateTime(order.paymentDueAt) }) : t('account.order.waiting')}</p>}
            {order.canPay && !waiting && <Button className="mt-3" loading={paying} onClick={payNow}>{t('account.order.payNow', { amount: formatINR(order.totals.totalMinor) })}</Button>}
          </div>
        )}

        {order.sellers.map((g) => (
          <section key={g.id} aria-label={t('account.order.from', { name: g.sellerName })} className="rounded-lg border border-line bg-white p-5 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-h4">{t('account.order.fromPrefix')} <Link to={`/sellers/${g.sellerSlug}`} className="hover:text-pink">{g.sellerName}</Link></h2>
              <Badge tone={TONE[g.status] ?? 'neutral'} size="sm">{statusText(t, 'status', g.status)}</Badge>
            </div>
            <ul className="mt-3 divide-y divide-line">
              {g.items.map((i) => (
                <li key={i.id} className="flex items-center gap-3 py-3">
                  {i.imageUrl ? <img src={i.imageUrl} alt="" className="size-16 shrink-0 rounded-md object-cover" /> : <span className="grid size-16 shrink-0 place-items-center rounded-md bg-brown-50"><Package className="size-5 text-brown-muted" aria-hidden="true" /></span>}
                  <div className="min-w-0 flex-1 text-small">
                    {i.slug ? <Link to={`/products/${i.slug}`} className="font-medium text-brown hover:text-pink">{i.title}</Link> : <p className="font-medium text-brown">{i.title}</p>}
                    <p className="text-brown-muted">{i.variant ? `${i.variant} · ` : ''}{t('shop.qty', { count: i.quantity })} · {formatINR(i.lineTotalMinor)}{i.status === 'CANCELLED' && <span className="ml-1 text-pink-600">· {t('account.order.itemCancelled')}</span>}</p>
                  </div>
                  {i.canCancel && <Button variant="link" size="sm" onClick={() => setCancel({ itemIds: [i.id] })}>{t('account.order.cancelItem')}</Button>}
                </li>
              ))}
            </ul>
            {g.shipments.map((s) => (
              <p key={s.id} className="mt-2 flex items-center gap-2 text-small text-brown-muted">
                <Truck className="size-4" aria-hidden="true" /> {s.carrier ?? t('account.order.courier')} {s.trackingNumber ? `· ${s.trackingNumber}` : ''} · {statusText(t, 'status', s.status)}
                {s.trackingUrl && <a href={s.trackingUrl} target="_blank" rel="noreferrer noopener" className="text-pink underline underline-offset-4">{t('account.order.track')}</a>}
              </p>
            ))}
          </section>
        ))}

        <section aria-labelledby="timeline-title" className="rounded-lg border border-line bg-white p-5 shadow-card">
          <h2 id="timeline-title" className="text-h4">{t('account.order.timeline')}</h2>
          <ol className="mt-3 space-y-3 border-l-2 border-line pl-4">
            {order.timeline.map((ev, n) => (
              <li key={n} className="text-small">
                <p className="font-medium text-brown">{ev.statusText} <span className="font-normal text-brown-muted">· {formatDateTime(ev.at)}</span></p>
                {ev.note && <p className="text-ink">{ev.note}</p>}
              </li>
            ))}
          </ol>
        </section>
      </div>

      <aside className="space-y-5 self-start">
        <section aria-label={t('account.order.payment')} className="space-y-4 rounded-lg border border-line bg-white p-5 shadow-card">
          <OrderSummary totals={totals} couponCode={order.totals.couponCode ?? ''} />
          {order.payments.length > 0 && (
            <div className="border-t border-line pt-3 text-small">
              <h3 className="font-semibold text-brown">{t('account.order.payments')}</h3>
              <ul className="mt-1 space-y-1 text-brown-muted">
                {order.payments.map((p) => <li key={p.attempt}>{statusText(t, 'paymentStatus', p.status)}{p.method ? ` · ${p.method.toLowerCase()}` : ''} · {formatINR(p.amountMinor)}{p.failureReason ? ` · ${p.failureReason}` : ''}</li>)}
              </ul>
            </div>
          )}
          {order.refunds.length > 0 && (
            <div className="border-t border-line pt-3 text-small">
              <h3 className="flex items-center gap-1 font-semibold text-brown"><RotateCcw className="size-4" aria-hidden="true" /> {t('account.order.refunds')}</h3>
              <ul className="mt-1 space-y-1 text-brown-muted">
                {order.refunds.map((r) => <li key={r.id}>{formatINR(r.amountMinor)} · {statusText(t, 'refund', r.status)}</li>)}
              </ul>
            </div>
          )}
        </section>
        {order.address && (
          <section aria-label={t('account.order.address')} className="rounded-lg border border-line bg-white p-5 text-small shadow-card">
            <h3 className="font-semibold text-brown">{t('account.order.deliveringTo')}</h3>
            <p className="mt-1 text-ink">{order.address.fullName}<br />{order.address.line1}{order.address.line2 ? `, ${order.address.line2}` : ''}<br />{order.address.city}, {order.address.state} {order.address.pincode}<br />{order.address.phone}</p>
          </section>
        )}
        {order.canCancel && <Button variant="neutral" fullWidth onClick={() => setCancel({ itemIds: null })}>{t('account.order.cancelOrder')}</Button>}
        <Button as={Link} to={`/account/support/new?order=${order.id}`} variant="secondary" fullWidth>{t('account.order.help')}</Button>
      </aside>

      {cancel && <CancelDialog order={order} itemIds={cancel.itemIds} onClose={() => setCancel(null)} onDone={() => { setCancel(null); refresh(); }} />}
    </div>
  );
}

export default function OrderDetailsPage() {
  const t = useT();
  const { id } = useParams();
  const details = useQuery({ queryKey: ['me', 'order', id], queryFn: () => checkoutApi.details(id), enabled: false });
  const title = details.data ? t('account.order.title', { number: details.data.orderNumber }) : t('account.order.yours');
  return (
    <>
      <PageMeta title={title} noindex />
      <PageHeader title={title} breadcrumbs={[{ label: t('nav.home'), to: '/' }, { label: t('account.crumb'), to: '/account' }, { label: t('account.order.crumb') }]} />
      <RequireAuth><OrderView id={id} /></RequireAuth>
    </>
  );
}
