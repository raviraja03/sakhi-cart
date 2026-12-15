import { Link } from 'react-router-dom';
import { DataTable, FilterBar, FilterSelect, PageHeader, SearchInput, Tabs } from '../../components/ui/data.jsx';
import { Input } from '../../components/ui/controls.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAdminList, useUrlFilters } from '../../hooks/useList.js';
import { formatDateTime, money } from '../../lib/format.js';
import { ORDER_STATUSES, PAYMENT_STATUSES, REFUND_STATUSES, RETURN_REASONS, RETURN_STATUSES, text } from './labels.js';
import RefundActions from './RefundActions.jsx';

const DEFAULTS = { view: 'orders', q: '', status: '', paymentStatus: '', paymentMethod: '', from: '', to: '', page: '1' };
const orderLink = (id, n) => <Link to={`/orders/${id}`} className="font-medium text-pink underline underline-offset-4">{n}</Link>;

function Orders({ f, set }) {
  const status = f.status === 'TO_FULFIL' ? ['CONFIRMED', 'PROCESSING'] : f.status || undefined;
  const query = useAdminList('orders', '/admin/orders', { q: f.q, status, paymentStatus: f.paymentStatus, paymentMethod: f.paymentMethod, from: f.from, to: f.to, page: f.page, pageSize: 25 });
  return (
    <>
      <FilterBar>
        <SearchInput label="Search by order number or customer" value={f.q} onChange={(v) => set('q', v)} />
        <FilterSelect label="Status" value={f.status} onChange={(v) => set('status', v)} options={[['', 'All'], ['TO_FULFIL', 'To fulfil'], ...ORDER_STATUSES]} />
        <FilterSelect label="Payment" value={f.paymentStatus} onChange={(v) => set('paymentStatus', v)} options={[['', 'All'], ...PAYMENT_STATUSES]} />
        <FilterSelect label="Method" value={f.paymentMethod} onChange={(v) => set('paymentMethod', v)} options={[['', 'All'], ['ONLINE', 'Online'], ['COD', 'Cash on delivery']]} />
        <label className="flex items-center gap-2 text-small text-brown">From<Input type="date" value={f.from} onChange={(e) => set('from', e.target.value)} className="min-h-9 w-auto" /></label>
        <label className="flex items-center gap-2 text-small text-brown">To<Input type="date" value={f.to} onChange={(e) => set('to', e.target.value)} className="min-h-9 w-auto" /></label>
      </FilterBar>
      <DataTable caption="Orders, newest first" query={query} onPage={(p) => set('page', p)} emptyTitle="No orders match" emptyDescription="Orders appear here once customers check out."
        columns={[
          { key: 'n', header: 'Order', render: (o) => <>{orderLink(o.id, o.orderNumber)}{o.openReturns > 0 && <span className="block text-caption text-marigold-text">{o.openReturns} open return{o.openReturns > 1 ? 's' : ''}</span>}</> },
          { key: 'd', header: 'Placed', render: (o) => formatDateTime(o.placedAt) },
          { key: 'c', header: 'Customer', render: (o) => (o.customer.id ? <Link to={`/customers/${o.customer.id}`} className="underline underline-offset-4">{o.customer.name}</Link> : o.customer.name ?? 'Guest') },
          { key: 's', header: 'Status', render: (o) => <StatusBadge status={o.status} text={text(ORDER_STATUSES, o.status)} /> },
          { key: 'p', header: 'Payment', render: (o) => <><StatusBadge status={o.paymentStatus} text={text(PAYMENT_STATUSES, o.paymentStatus)} /><span className="block text-caption text-brown-muted">{o.paymentMethod === 'COD' ? 'Cash on delivery' : 'Online'}</span></> },
          { key: 'i', header: 'Items', render: (o) => `${o.items} from ${o.sellers} seller${o.sellers === 1 ? '' : 's'}` },
          { key: 't', header: 'Total', render: (o) => money(o.totalMinor) },
        ]} />
    </>
  );
}

function Returns({ f, set }) {
  const query = useAdminList('returns', '/admin/returns', { q: f.q, status: f.status || 'OPEN', page: f.page, pageSize: 25 });
  return (
    <>
      <FilterBar>
        <SearchInput label="Search by return, order or customer" value={f.q} onChange={(v) => set('q', v)} />
        <FilterSelect label="Status" value={f.status || 'OPEN'} onChange={(v) => set('status', v)} options={RETURN_STATUSES} />
      </FilterBar>
      <DataTable caption="Returns" query={query} onPage={(p) => set('page', p)} emptyTitle="No returns here"
        columns={[
          { key: 'n', header: 'Return', render: (r) => <><span className="font-medium text-brown">{r.returnNumber}</span><span className="block text-caption">Order {orderLink(r.orderId, r.orderNumber)}</span></> },
          { key: 'i', header: 'Item', render: (r) => `${r.quantity} × ${r.item}` },
          { key: 'r', header: 'Reason', render: (r) => text(RETURN_REASONS, r.reasonCode) },
          { key: 's', header: 'Seller', render: (r) => r.seller },
          { key: 'st', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          { key: 'v', header: 'Value', render: (r) => money(r.valueMinor) },
          { key: 'd', header: 'Requested', render: (r) => formatDateTime(r.createdAt) },
        ]} />
    </>
  );
}

function Refunds({ f, set }) {
  const query = useAdminList('refunds', '/admin/refunds', { q: f.q, status: f.status || 'OPEN', page: f.page, pageSize: 25 });
  return (
    <>
      <FilterBar>
        <SearchInput label="Search by order or reference" value={f.q} onChange={(v) => set('q', v)} />
        <FilterSelect label="Status" value={f.status || 'OPEN'} onChange={(v) => set('status', v)} options={REFUND_STATUSES} />
      </FilterBar>
      <DataTable caption="Refunds" query={query} onPage={(p) => set('page', p)} emptyTitle="No refunds here"
        columns={[
          { key: 'o', header: 'Order', render: (r) => orderLink(r.orderId, r.orderNumber) },
          { key: 'a', header: 'Amount', render: (r) => money(r.amountMinor) },
          { key: 'r', header: 'Reason', render: (r) => r.reason },
          { key: 's', header: 'Status', render: (r) => <><StatusBadge status={r.status} />{r.reference && <span className="block text-caption text-brown-muted">Ref {r.reference}</span>}</> },
          { key: 'b', header: 'Requested by', render: (r) => <>{r.requestedBy ?? '—'}<span className="block text-caption text-brown-muted">{formatDateTime(r.createdAt)}</span></> },
          { key: 'x', header: <span className="sr-only">Actions</span>, render: (r) => <RefundActions refund={r} invalidate={['refunds', 'orders', 'order']} /> },
        ]} />
    </>
  );
}

export default function OrdersPage() {
  const [f, set] = useUrlFilters(DEFAULTS);
  const View = { orders: Orders, returns: Returns, refunds: Refunds }[f.view] ?? Orders;
  return (
    <>
      <PageHeader title="Orders" description="Orders across all sellers, returns and the refund workflow. Times are India time." />
      <Tabs label="Order views" value={f.view} onChange={(v) => set({ status: '', view: v })} tabs={[['orders', 'Orders'], ['returns', 'Returns'], ['refunds', 'Refunds']]} />
      <View key={f.view} f={f} set={set} />
    </>
  );
}
