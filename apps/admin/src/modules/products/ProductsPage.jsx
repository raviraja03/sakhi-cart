import { Link } from 'react-router-dom';
import { Badge } from '../../components/ui/controls.jsx';
import { DataTable, FilterBar, FilterSelect, PageHeader, SearchInput, Tabs } from '../../components/ui/data.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAdminList, useUrlFilters } from '../../hooks/useList.js';
import { formatDateTime, money } from '../../lib/format.js';
import { PRODUCT_STATUSES } from './labels.js';

const VIEWS = [['queue', 'Waiting for review'], ['claims', 'Claims to verify'], ['featured', 'Featured'], ['all', 'All products']];
const DEFAULTS = { view: 'queue', status: '', q: '', sellerId: '', page: '1' };

export default function ProductsPage() {
  const [f, set] = useUrlFilters(DEFAULTS);
  const view = f.status ? 'all' : f.view;
  const params = {
    q: f.q, sellerId: f.sellerId, page: f.page, pageSize: 25,
    ...(view === 'queue' && { status: 'PENDING_REVIEW' }), ...(view === 'claims' && { claims: 'PENDING' }), ...(view === 'featured' && { featured: 'true' }), ...(view === 'all' && f.status && { status: f.status }),
  };
  const query = useAdminList('products', '/admin/products', params);
  const queue = query.data?.meta?.queue;
  return (
    <>
      <PageHeader title="Products" description="Review new and changed listings, verify GI, ODOP, SHG and Handmade claims, and choose featured products." />
      <Tabs label="Product views" value={view} onChange={(v) => { set('status', ''); set('view', v); }}
        tabs={VIEWS.map(([k, l]) => [k, l, k === 'queue' ? queue?.pendingReview : k === 'claims' ? queue?.pendingClaims : undefined])} />
      <FilterBar>
        <SearchInput label="Search by product or seller" value={f.q} onChange={(v) => set('q', v)} />
        {view === 'all' && <FilterSelect label="Status" value={f.status} onChange={(v) => set('status', v)} options={[['', 'Any'], ...PRODUCT_STATUSES]} />}
        {f.sellerId && <button type="button" className="text-small text-pink underline underline-offset-4" onClick={() => set('sellerId', '')}>Showing one seller · show all</button>}
      </FilterBar>
      <DataTable
        caption="Products"
        query={query}
        onPage={(p) => set('page', p)}
        emptyTitle={view === 'queue' ? 'Nothing waiting for review' : view === 'claims' ? 'No claims to verify' : 'No products match'}
        columns={[
          { key: 'p', header: 'Product', render: (p) => (
            <div className="flex items-center gap-3">
              {p.imageUrl ? <img src={p.imageUrl} alt="" className="size-11 shrink-0 rounded object-cover" loading="lazy" /> : <span className="size-11 shrink-0 rounded bg-brown-50" aria-hidden="true" />}
              <span><Link to={`/products/${p.id}`} className="font-medium text-pink underline underline-offset-4">{p.title}</Link>{p.isFeatured && <Badge tone="gold" className="ml-2">Featured</Badge>}</span>
            </div>
          ) },
          { key: 's', header: 'Seller', render: (p) => <><Link to={`/sellers/${p.seller.id}`} className="underline underline-offset-4">{p.seller.displayName}</Link>{p.seller.status !== 'ACTIVE' && <span className="block text-caption text-pink-600">Seller {p.seller.status.toLowerCase()}</span>}</> },
          { key: 'st', header: 'Status', render: (p) => <StatusBadge status={p.status} text={PRODUCT_STATUSES.find(([v]) => v === p.status)?.[1]} /> },
          { key: 'pr', header: 'Price', render: (p) => money(p.priceMinor) },
          { key: 'c', header: 'Claims', render: (p) => (p.pendingClaims ? <Badge tone="gold">{p.pendingClaims} to verify</Badge> : '—') },
          { key: 'd', header: 'Submitted', render: (p) => formatDateTime(p.submittedAt) },
        ]}
      />
    </>
  );
}
