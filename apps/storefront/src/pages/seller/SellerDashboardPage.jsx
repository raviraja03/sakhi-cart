import { Link } from 'react-router-dom';
import { Bell, Boxes, ChevronRight, CircleCheck, Clock, IndianRupee, ListChecks, Package, ShoppingBag, Truck, Wallet } from 'lucide-react';
import ErrorState from '../../components/ui/ErrorState.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { errorText } from '../../features/auth/helpers.js';
import { SellerPage, StatusTag } from '../../features/catalogue/PortalShell.jsx';
import { ORDER_STATUS, TODO_TEXT } from '../../features/seller/portalLabels.js';
import { useDashboard, useSellerInbox, useSellerMarkAllRead } from '../../features/seller/portalApi.js';
import SalesChart from '../../features/seller/SalesChart.jsx';
import { formatDateTime, formatINR } from '../../lib/format.js';

/** One figure with a plain label and, optionally, where to go to act on it. */
function Stat({ icon: Icon, label, value, hint, to }) {
  const body = (
    <>
      <span className="flex items-center gap-2 text-small text-brown-muted"><Icon className="size-4" aria-hidden="true" />{label}</span>
      <span className="mt-1 block text-h3 tabular-nums">{value}</span>
      {hint && <span className="mt-1 block text-caption text-brown-muted">{hint}</span>}
    </>
  );
  const cls = 'block rounded-lg border border-line bg-white p-4 shadow-card';
  return to ? <Link to={to} className={`${cls} transition-colors hover:border-pink focus-visible:outline-2 focus-visible:outline-pink`}>{body}</Link> : <div className={cls}>{body}</div>;
}

function Section({ title, link, children }) {
  return (
    <section aria-label={title} className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-h4">{title}</h2>
        {link && <Link to={link.to} className="inline-flex items-center gap-1 text-small text-pink underline underline-offset-4">{link.text}<ChevronRight className="size-4" aria-hidden="true" /></Link>}
      </div>
      {children}
    </section>
  );
}

/** Recent in-app messages: new orders, product decisions, settlements and payouts. */
function Messages() {
  const inbox = useSellerInbox();
  const markAll = useSellerMarkAllRead();
  if (inbox.isPending || inbox.isError || !inbox.data.items.length) return null;
  const { items, unread } = inbox.data;
  return (
    <Section title={unread ? `Messages (${unread} new)` : 'Messages'}>
      <ul className="divide-y divide-line rounded-lg border border-line bg-white shadow-card">
        {items.map((n) => (
          <li key={n.id} className={`p-4 ${n.read ? '' : 'bg-pink-50/60'}`}>
            <p className="flex items-start justify-between gap-3 text-small"><span className="font-medium text-brown">{n.title}</span><span className="shrink-0 text-caption text-brown-muted">{formatDateTime(n.createdAt)}</span></p>
            <p className="mt-0.5 text-small text-brown-muted">{n.body}</p>
          </li>
        ))}
      </ul>
      {unread > 0 && <button type="button" onClick={() => markAll.mutate()} disabled={markAll.isPending} className="text-small text-pink underline underline-offset-4">Mark all as read</button>}
    </Section>
  );
}

function Dashboard() {
  const query = useDashboard();
  if (query.isPending) return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-28 rounded-lg" />)}</div>;
  if (query.isError) return <ErrorState title="We could not load your dashboard" description={errorText(query.error)} onRetry={() => query.refetch()} />;
  const { seller, orders, products, stock, sales, todo } = query.data;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-4">
        {seller.logoUrl && <img src={seller.logoUrl} alt="" className="size-14 rounded-full border border-line object-cover" />}
        <div>
          <h2 className="text-h3">Namaste, {seller.displayName}</h2>
          <p className="text-small text-brown-muted">Here is how your shop is doing today. <Link to={`/sellers/${seller.slug}`} className="text-pink underline underline-offset-4">See your public page</Link></p>
        </div>
      </div>

      <Section title="What needs your attention">
        {todo.length ? (
          <ul className="divide-y divide-line rounded-lg border border-line bg-white shadow-card">
            {todo.map((t) => (
              <li key={t.key}>
                <Link to={t.to} className="flex items-center justify-between gap-3 p-4 hover:bg-brown-50 focus-visible:outline-2 focus-visible:outline-pink">
                  <span className="flex items-center gap-3"><Bell className="size-5 shrink-0 text-pink" aria-hidden="true" />{TODO_TEXT[t.key]?.(t.count) ?? t.key}</span>
                  <ChevronRight className="size-4 shrink-0 text-brown-muted" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="flex items-center gap-3 rounded-lg border border-line bg-white p-4 text-brown shadow-card">
            <CircleCheck className="size-5 text-leaf" aria-hidden="true" />You are all caught up. New orders and returns will show here.
          </p>
        )}
      </Section>

      <Messages />

      {orders && (
        <Section title="Orders" link={{ to: '/seller/orders', text: 'All orders' }}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat icon={ShoppingBag} label="Total orders" value={orders.total} />
            <Stat icon={Clock} label="To do" value={orders.pending} hint={`${orders.new} new, ${orders.confirmed} confirmed, ${orders.readyToShip} ready to ship`} to="/seller/orders?status=OPEN" />
            <Stat icon={Truck} label="On the way" value={orders.dispatched} to="/seller/orders?status=SHIPPED" />
            <Stat icon={CircleCheck} label="Completed" value={orders.completed} hint={orders.cancelled ? `${orders.cancelled} cancelled` : null} to="/seller/orders?status=DELIVERED" />
          </div>
          {orders.recent.length > 0 && (
            <ul className="divide-y divide-line rounded-lg border border-line bg-white shadow-card">
              {orders.recent.map((o) => (
                <li key={o.id}>
                  <Link to={`/seller/orders/${o.id}`} className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-brown-50">
                    <span>
                      <span className="font-medium">{o.orderNumber}</span>
                      <span className="block text-caption text-brown-muted">{o.firstItem}{o.itemCount > 1 ? ` and ${o.itemCount - 1} more` : ''} · {formatDateTime(o.placedAt)}</span>
                    </span>
                    <span className="flex items-center gap-3"><span className="tabular-nums">{formatINR(o.totalMinor)}</span><StatusTag meta={ORDER_STATUS[o.status]} fallback={o.status} size="sm" /></span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      {sales && (
        <Section title="Sales" link={{ to: '/seller/earnings', text: 'Earnings and payouts' }}>
          <div className="grid gap-4 sm:grid-cols-3">
            <Stat icon={IndianRupee} label="Total sales" value={formatINR(sales.totalSalesMinor)} hint="After cancellations and refunded returns" />
            <Stat icon={Clock} label="Pending payouts" value={formatINR(sales.pendingPayoutMinor)} hint="Earned, not paid to your bank yet" to="/seller/earnings" />
            <Stat icon={Wallet} label="Paid to you" value={formatINR(sales.paidOutMinor)} to="/seller/earnings" />
          </div>
          <div className="rounded-lg border border-line bg-white p-4 shadow-card md:p-6">
            <SalesChart days={sales.last30Days.days} totalMinor={sales.last30Days.totalMinor} orders={sales.last30Days.orders} />
          </div>
        </Section>
      )}

      {(products || stock) && (
        <Section title="Products and stock" link={products ? { to: '/seller/products', text: 'All products' } : { to: '/seller/inventory', text: 'Stock' }}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {products && <Stat icon={Package} label="On sale" value={products.active} hint={`${products.total} products in total`} to="/seller/products?status=ACTIVE" />}
            {products && <Stat icon={ListChecks} label="Waiting or needing changes" value={products.inReview + products.changesNeeded} hint={`${products.inReview} in review, ${products.changesNeeded} need changes`} to="/seller/products?status=REJECTED" />}
            {stock && <Stat icon={Boxes} label="Low on stock" value={stock.lowStockCount} to="/seller/inventory?lowStock=true" />}
            {products && <Stat icon={Boxes} label="Out of stock" value={products.outOfStock} to="/seller/products?status=OUT_OF_STOCK" />}
          </div>
          {stock?.lowStock?.length > 0 && (
            <ul className="divide-y divide-line rounded-lg border border-line bg-white shadow-card">
              {stock.lowStock.map((row) => (
                <li key={row.variantId} className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <span>{row.product?.title}<span className="block text-caption text-brown-muted">{row.sku}</span></span>
                  <span className="text-small"><strong className="tabular-nums">{row.available}</strong> left</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}
    </div>
  );
}

export default function SellerDashboardPage() {
  return (
    <SellerPage title="Your shop" description="Orders, sales and stock at a glance.">
      <Dashboard />
    </SellerPage>
  );
}
