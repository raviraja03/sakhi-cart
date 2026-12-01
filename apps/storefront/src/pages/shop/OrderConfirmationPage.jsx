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
        <PageMeta title="Demo order not found" noindex />
        <EmptyState
          icon={FlaskConical}
          title="We couldn't find that demo order"
          description="Demo orders are kept only in the browser that placed them, and can be cleared at any time."
          action={<Button as={Link} to="/shop">Continue shopping</Button>}
        />
      </section>
    );
  }

  const { address, contact, totals } = order;

  return (
    <>
      <PageMeta title="Demo order recorded" noindex />
      <section className="border-b border-line bg-white">
        <div className="container-page py-8 md:py-12">
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone="solid-brown">DEMO ORDER</Badge>
            <Badge tone="gold">Payment not collected</Badge>
          </div>
          <h1 className="mt-3 text-h1">Demo order recorded</h1>
          <p className="mt-2 text-body-lg text-brown-muted">
            Reference <strong className="text-brown" data-testid="order-number">{order.number}</strong> · {formatDateTime(order.placedAt)}
          </p>
        </div>
      </section>

      <div className="container-page space-y-8 py-8">
        <DemoNotice title="No real order was placed">
          This was a demonstration. <strong>No payment was taken</strong>, nothing will be shipped, and no confirmation email or SMS was sent.
          In the live marketplace, an order is confirmed only after a secure payment succeeds.
        </DemoNotice>

        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-12">
          <div className="min-w-0 space-y-6">
            <Panel title={`Items (${totals.itemCount})`}>
              <ul className="divide-y divide-line">
                {order.items.map((i) => (
                  <li key={`${i.productId}-${i.variantLabel}`} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                    <LineThumb product={products.get(i.productId)} className="size-16" />
                    <div className="min-w-0 flex-1">
                      <Link to={`/products/${i.slug}`} className="line-clamp-2 font-medium text-brown hover:text-pink">{i.title}</Link>
                      <p className="text-caption text-brown-muted">by {i.sellerName}{i.variantLabel ? ` · ${i.variantLabel}` : ''} · Qty {i.quantity}</p>
                    </div>
                    <p className="font-medium text-brown">{formatINR(i.linePaise)}</p>
                  </li>
                ))}
              </ul>
            </Panel>

            <div className="grid gap-6 md:grid-cols-2">
              <Panel title="Delivery details (demo)">
                <p className="font-medium">{contact.fullName}</p>
                <address className="mt-1 not-italic text-brown-muted">
                  {address.line1}{address.line2 ? `, ${address.line2}` : ''}<br />
                  {address.landmark ? <>Near {address.landmark}<br /></> : null}
                  {address.city}, {address.state} {address.pin}
                </address>
                <p className="mt-2 text-brown-muted">{contact.phone}<br />{contact.email}</p>
              </Panel>
              <Panel title="Payment (demo)">
                <p>Method chosen: <strong>{order.paymentMethod.label}</strong></p>
                <p className="mt-2 text-brown-muted">This was a selection only. No payment details were collected and no money was charged.</p>
              </Panel>
            </div>

            <Panel title="What happens in the live marketplace">
              <ul className="list-disc space-y-1 pl-5 text-brown-muted">
                <li>You pay on the payment provider’s secure page, and the order is confirmed only after the payment is verified.</li>
                <li>You receive an email or SMS confirmation, and each maker is notified of their items.</li>
                <li>You can follow every shipment from your orders page.</li>
              </ul>
            </Panel>
          </div>

          <aside aria-label="Order totals" className="space-y-4 self-start rounded-lg border border-line bg-white p-5 shadow-card lg:sticky lg:top-44">
            <h2 className="text-h3">Totals (demo)</h2>
            <OrderSummary totals={totals} couponCode={totals.couponCode} />
            <div className="flex flex-col gap-2 pt-2">
              <Button as={Link} to="/shop">Continue shopping</Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirmClear(true)}>Clear demo data</Button>
            </div>
          </aside>
        </div>
      </div>

      <ConfirmDialog
        open={confirmClear}
        title="Clear demo orders?"
        message="This deletes the demo orders, including the delivery details you typed, from this browser."
        confirmLabel="Clear demo data"
        onConfirm={() => { clearOrders(); setConfirmClear(false); toast.info('Demo orders cleared from this browser.'); navigate('/'); }}
        onCancel={() => setConfirmClear(false)}
      />
    </>
  );
}
