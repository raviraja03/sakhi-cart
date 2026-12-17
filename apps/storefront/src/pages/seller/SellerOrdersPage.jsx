import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronRight, RotateCcw, ShoppingBag } from 'lucide-react';
import EmptyState from '../../components/ui/EmptyState.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { errorText } from '../../features/auth/helpers.js';
import { FilterTabs, Pager, SellerPage, StatusTag } from '../../features/catalogue/PortalShell.jsx';
import { ORDER_STATUS, ORDER_TABS } from '../../features/seller/portalLabels.js';
import { useSellerOrders } from '../../features/seller/portalApi.js';
import { formatDateTime, formatINR } from '../../lib/format.js';

const EMPTY = {
  OPEN: 'Nothing to do right now. New orders appear here as soon as a customer pays.',
  PENDING: 'No new orders. You will see them here when customers buy your products.',
  ACCEPTED: 'No confirmed orders waiting to be packed.',
  PACKED: 'No parcels waiting for the courier.',
  SHIPPED: 'No parcels on the way.',
  DELIVERED: 'No delivered orders yet.',
  CANCELLED: 'No cancelled orders.',
  '': 'No orders yet. When a customer buys from you, the order appears here.',
};

function Orders() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'OPEN';
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const query = useSellerOrders({ status, q: q.trim(), page });
  const counts = query.data?.meta?.statusCounts ?? {};
  const count = (key) => {
    if (key === '') return Object.values(counts).reduce((a, b) => a + b, 0);
    if (key === 'OPEN') return (counts.PENDING ?? 0) + (counts.ACCEPTED ?? 0) + (counts.PACKED ?? 0);
    return counts[key] ?? 0;
  };

  return (
    <div className="space-y-5">
      <p className="text-small text-brown-muted">
        Work through orders from left to right: <strong>New</strong> → <strong>Confirmed</strong> → <strong>Ready to ship</strong> → <strong>Dispatched</strong> → <strong>Delivered</strong>.
      </p>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <form role="search" aria-label="Find an order" className="w-full max-w-xs" onSubmit={(e) => e.preventDefault()}>
          <FormField label="Order number">{(f) => <Input value={q} placeholder="SC100123" onChange={(e) => { setQ(e.target.value); setPage(1); }} {...f} />}</FormField>
        </form>
        <Link to="/seller/returns" className="inline-flex items-center gap-2 text-small text-pink underline underline-offset-4"><RotateCcw className="size-4" aria-hidden="true" />Return requests</Link>
      </div>
      <FilterTabs tabs={ORDER_TABS} value={status} counts={count} label="Filter orders" onChange={(v) => { setParams(v === 'OPEN' ? {} : { status: v }); setPage(1); }} />

      {query.isPending && <Skeleton className="h-48 rounded-lg" />}
      {query.isError && <ErrorState title="We could not load your orders" description={errorText(query.error)} onRetry={() => query.refetch()} />}
      {query.data && (query.data.data.length === 0 ? (
        <div className="rounded-lg border border-line bg-white"><EmptyState icon={ShoppingBag} title={q ? 'No order with that number' : 'Nothing here'} description={q ? 'Check the number and try again.' : EMPTY[status]} /></div>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-white shadow-card">
          {query.data.data.map((o) => (
            <li key={o.id}>
              <Link to={`/seller/orders/${o.id}`} className="flex gap-4 p-4 hover:bg-brown-50 focus-visible:outline-2 focus-visible:outline-pink">
                {o.imageUrl ? <img src={o.imageUrl} alt="" className="size-16 shrink-0 rounded object-cover" loading="lazy" /> : <span className="size-16 shrink-0 rounded bg-brown-50" aria-hidden="true" />}
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{o.orderNumber}</span>
                    <StatusTag meta={ORDER_STATUS[o.status]} fallback={o.status} size="sm" />
                  </span>
                  <span className="mt-1 block truncate text-small">{o.firstItem}{o.itemCount > 1 ? ` and ${o.itemCount - 1} more` : ''}</span>
                  <span className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-caption text-brown-muted">
                    <span>{formatDateTime(o.placedAt)}</span>
                    <span>{o.units} {o.units === 1 ? 'item' : 'items'} · {formatINR(o.totalMinor)}</span>
                    {o.city && <span>To {o.city}, {o.state}</span>}
                    {o.openReturns > 0 && <span className="font-medium text-pink-600">Return requested</span>}
                  </span>
                </span>
                <ChevronRight className="size-5 shrink-0 self-center text-brown-muted" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      ))}
      <Pager pagination={query.data?.meta?.pagination} page={page} onPage={setPage} />
    </div>
  );
}

export default function SellerOrdersPage() {
  return (
    <SellerPage title="Orders" description="Confirm, pack and ship your orders." permission="seller_orders.manage">
      <Orders />
    </SellerPage>
  );
}
