import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FlaskConical } from 'lucide-react';
import { useOrderStore } from '../../features/orders/orderStore.js';
import { useProductMap } from '../../hooks/useProductMap.js';
import { formatDateTime, formatINR } from '../../lib/format.js';
import LineThumb from '../../components/cart/LineThumb.jsx';
import OrderSummary from '../../components/cart/OrderSummary.jsx';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import PageMeta from '../../components/layout/PageMeta.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import ConfirmDialog from '../../components/ui/ConfirmDialog.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import { useToast } from '../../components/ui/toast/useToast.js';
import { useT } from '../../i18n/useT.js';


function Panel({ title, children }) {
  return (
    <section className="rounded-lg border border-line bg-white p-5 shadow-card">
      <h2 className="text-h4">{title}</h2>
      <div className="mt-3 text-small text-ink">{children}</div>
    </section>
  );
}

/**
 * Demo order confirmation (/order-confirmation/:id). It is worded so it cannot be mistaken for a real order:
 * no "payment successful", no "thank you for your purchase", and it states plainly that no payment was
 * collected and nothing will be shipped. Demo orders live only in the browser that placed them.
 */
export default function OrderConfirmationPage() {
  const t = useT();
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const order = useOrderStore((s) => s.orders.find((o) => o.id === id));
  const clearOrders = useOrderStore((s) => s.clear);
  const ids = useMemo(() => order?.items.map((i) => i.productId) ?? [], [order]);
  const { map: products } = useProductMap(ids);
  const [confirmClear, setConfirmClear] = useState(false);

  if (!order) {
    return (
      <section className="container-page py-section-sm">
        <PageMeta title={t('shop.confirmation.notFoundMeta')} noindex />
        <EmptyState
          icon={FlaskConical}
          title={t('shop.confirmation.notFoundTitle')}
          description={t('shop.confirmation.notFoundBody')}
          action={<Button as={Link} to="/shop">{t('shop.continueShopping')}</Button>}
        />
      </section>
    );
  }

  const { address, contact, totals } = order;

  return (
    <>
      <PageMeta title={t('shop.confirmation.recorded')} noindex />
      <section className="border-b border-line bg-white">
        <div className="container-page py-8 md:py-12">
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone="solid-brown">{t('shop.confirmation.badge')}</Badge>
            <Badge tone="gold">{t('shop.confirmation.notCollected')}</Badge>
          </div>
          <h1 className="mt-3 text-h1">{t('shop.confirmation.recorded')}</h1>
          <p className="mt-2 text-body-lg text-brown-muted">
            {t('shop.confirmation.reference')} <strong className="text-brown" data-testid="order-number">{order.number}</strong> · {formatDateTime(order.placedAt)}
          </p>
        </div>
      </section>

      <div className="container-page space-y-8 py-8">
        <DemoNotice title={t('shop.confirmation.noticeTitle')}>
          {t.rich('shop.confirmation.noticeBody', { b: (s) => <strong>{s}</strong> })}
        </DemoNotice>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-12">
          <div className="min-w-0 space-y-6">
            <Panel title={t('shop.confirmation.items', { count: totals.itemCount })}>
              <ul className="divide-y divide-line">
                {order.items.map((i) => (
                  <li key={`${i.productId}-${i.variantLabel}`} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                    <LineThumb product={products.get(i.productId)} className="size-16" />
                    <div className="min-w-0 flex-1">
                      <Link to={`/products/${i.slug}`} className="block font-medium text-brown hover:text-pink coarse:-my-3 coarse:py-3"><span className="line-clamp-2">{i.title}</span></Link>
                      <p className="text-caption text-brown-muted">{t('shop.by', { name: i.sellerName })}{i.variantLabel ? ` · ${i.variantLabel}` : ''} · {t('shop.qty', { count: i.quantity })}</p>
                    </div>
                    <p className="font-medium text-brown">{formatINR(i.linePaise)}</p>
                  </li>
                ))}
              </ul>
            </Panel>

            <div className="grid gap-6 md:grid-cols-2">
              <Panel title={t('shop.confirmation.delivery')}>
                <p className="font-medium">{contact.fullName}</p>
                <address className="mt-1 not-italic text-brown-muted">
                  {address.line1}{address.line2 ? `, ${address.line2}` : ''}<br />
                  {address.landmark ? <>{t('shop.confirmation.near', { landmark: address.landmark })}<br /></> : null}
                  {address.city}, {address.state} {address.pin}
                </address>
                <p className="mt-2 text-brown-muted">{contact.phone}<br />{contact.email}</p>
              </Panel>
              <Panel title={t('shop.confirmation.payment')}>
                <p>{t.rich('shop.confirmation.method', { b: (s) => <strong>{s}</strong> }, { method: order.paymentMethod.label })}</p>
                <p className="mt-2 text-brown-muted">{t('shop.confirmation.paymentBody')}</p>
              </Panel>
            </div>

            <Panel title={t('shop.confirmation.liveTitle')}>
              <ul className="list-disc space-y-1 pl-5 text-brown-muted">
                <li>{t('shop.confirmation.live1')}</li>
                <li>{t('shop.confirmation.live2')}</li>
                <li>{t('shop.confirmation.live3')}</li>
              </ul>
            </Panel>
          </div>

          <aside aria-label={t('shop.confirmation.totalsLabel')} className="space-y-4 self-start rounded-lg border border-line bg-white p-5 shadow-card lg:sticky lg:top-44">
            <h2 className="text-h3">{t('shop.confirmation.totals')}</h2>
            <OrderSummary totals={totals} couponCode={totals.couponCode} />
            <div className="flex flex-col gap-2 pt-2">
              <Button as={Link} to="/shop">{t('shop.continueShopping')}</Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirmClear(true)}>{t('shop.confirmation.clear')}</Button>
            </div>
          </aside>
        </div>
      </div>

      <ConfirmDialog
        open={confirmClear}
        title={t('shop.confirmation.clearTitle')}
        message={t('shop.confirmation.clearBody')}
        confirmLabel={t('shop.confirmation.clear')}
        onConfirm={() => { clearOrders(); setConfirmClear(false); toast.info(t('shop.confirmation.cleared')); navigate('/'); }}
        onCancel={() => setConfirmClear(false)}
      />
    </>
  );
}
