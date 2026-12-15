import { useState } from 'react';
import { Link } from 'react-router-dom';
import Badge from '../../components/ui/Badge.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { errorText } from '../../features/auth/helpers.js';
import { useModerationList } from '../../features/catalogue/catalogueApi.js';
import { PRODUCT_STATUS } from '../../features/catalogue/labels.js';
import { AdminPage, Pager } from '../../features/catalogue/PortalShell.jsx';
import { formatDateTime, formatINR } from '../../lib/format.js';

const VIEWS = {
  queue: { label: 'Waiting for review', params: { status: 'PENDING_REVIEW' } },
  claims: { label: 'Claims to verify', params: { claims: 'PENDING' } },
  live: { label: 'On sale', params: { status: 'ACTIVE' } },
  featured: { label: 'Featured', params: { featured: 'true' } },
  all: { label: 'All products', params: {} },
};

function List() {
  const [view, setView] = useState('queue');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const params = { ...VIEWS[view].params, ...(view === 'all' && status && { status }), ...(q && { q }), page };
  const query = useModerationList(params);
  const queue = query.data?.meta?.queue;

  return (
    <div className="space-y-6">
      {queue && (
        <p className="text-small text-brown-muted">
          <strong className="text-brown">{queue.pendingReview}</strong> products waiting for review · <strong className="text-brown">{queue.pendingClaims}</strong> claims waiting for verification
        </p>
      )}
      <form role="search" aria-label="Filter products" className="grid gap-4 sm:grid-cols-3" onSubmit={(e) => e.preventDefault()}>
        <FormField label="Show">
          {(f) => <Select value={view} onChange={(e) => { setView(e.target.value); setPage(1); }} {...f}>{Object.entries(VIEWS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>}
        </FormField>
        {view === 'all' && (
          <FormField label="Status">
            {(f) => (
              <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} {...f}>
                <option value="">Any</option>
                {Object.entries(PRODUCT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </Select>
            )}
          </FormField>
        )}
        <FormField label="Search by product or seller">{(f) => <Input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} {...f} />}</FormField>
      </form>

      {query.isPending && <Skeleton className="h-48 rounded-lg" />}
      {query.isError && <ErrorState title="We could not load products" description={errorText(query.error)} onRetry={() => query.refetch()} />}
      {query.data && (query.data.data.length === 0 ? <p className="rounded-lg border border-line bg-white p-5 text-brown-muted">Nothing here.</p> : (
        <div className="overflow-x-auto rounded-lg border border-line bg-white shadow-card">
          <table className="w-full text-left text-small">
            <caption className="sr-only">{VIEWS[view].label}{view === 'queue' ? ', oldest submission first' : ''}</caption>
            <thead className="border-b border-line bg-brown-50 text-brown">
              <tr><th scope="col" className="p-3">Product</th><th scope="col" className="p-3">Seller</th><th scope="col" className="p-3">Status</th><th scope="col" className="p-3">Price</th><th scope="col" className="p-3">Claims</th><th scope="col" className="p-3">Submitted</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {query.data.data.map((p) => (
                <tr key={p.id}>
                  <th scope="row" className="p-3 font-medium">
                    <div className="flex items-center gap-3">
                      {p.imageUrl ? <img src={p.imageUrl} alt="" className="size-12 shrink-0 rounded object-cover" loading="lazy" /> : <span className="size-12 shrink-0 rounded bg-brown-50" aria-hidden="true" />}
                      <span><Link className="text-pink underline underline-offset-4" to={`/admin/products/${p.id}`}>{p.title}</Link>{p.isFeatured && <span className="ml-2"><Badge size="sm" tone="gold">Featured</Badge></span>}</span>
                    </div>
                  </th>
                  <td className="p-3">{p.seller.displayName}{p.seller.status !== 'ACTIVE' && <span className="block text-caption text-pink-600">Seller {p.seller.status.toLowerCase()}</span>}</td>
                  <td className="p-3"><Badge size="sm" tone={PRODUCT_STATUS[p.status]?.tone}>{PRODUCT_STATUS[p.status]?.label ?? p.status}</Badge></td>
                  <td className="p-3">{formatINR(p.priceMinor)}</td>
                  <td className="p-3">{p.pendingClaims ? <Badge size="sm" tone="gold">{p.pendingClaims} to verify</Badge> : '—'}</td>
                  <td className="p-3 text-brown-muted">{p.submittedAt ? formatDateTime(p.submittedAt) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <Pager pagination={query.data?.meta?.pagination} page={page} onPage={setPage} />
    </div>
  );
}

export default function AdminProductsPage() {
  return (
    <AdminPage title="Product review" description="Approve or reject products, verify GI, ODOP, SHG and Handmade claims, and choose featured products.">
      <List />
    </AdminPage>
  );
}
