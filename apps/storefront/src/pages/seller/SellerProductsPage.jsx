import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { errorText } from '../../features/auth/helpers.js';
import { useSellerProducts, useStockAlerts } from '../../features/catalogue/catalogueApi.js';
import { CLAIM_STATUS, PRODUCT_STATUS } from '../../features/catalogue/labels.js';
import { useSellerMembership } from '../../features/catalogue/helpers.js';
import { Pager, SellerPage } from '../../features/catalogue/PortalShell.jsx';
import { cn } from '../../lib/cn.js';
import { formatDateTime, formatINR } from '../../lib/format.js';

const TABS = [['', 'All'], ['DRAFT', 'Drafts'], ['PENDING_REVIEW', 'In review'], ['REJECTED', 'Changes needed'], ['APPROVED', 'Approved'], ['ACTIVE', 'On sale'], ['OUT_OF_STOCK', 'Out of stock'], ['INACTIVE', 'Off sale'], ['ARCHIVED', 'Archived']];

function Products() {
  const membership = useSellerMembership();
  const canStock = membership?.permissions?.includes('seller_inventory.manage');
  const [params] = useSearchParams();
  const [filters, setFilters] = useState(() => ({ status: params.get('status') ?? '', q: '', page: 1 }));
  const query = useSellerProducts(filters);
  const alerts = useStockAlerts(Boolean(canStock));
  const counts = query.data?.meta?.statusCounts ?? {};

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <form role="search" aria-label="Search your products" className="w-full max-w-sm" onSubmit={(e) => e.preventDefault()}>
          <FormField label="Search by title or SKU">{(f) => <Input value={filters.q} onChange={(e) => setFilters((x) => ({ ...x, q: e.target.value, page: 1 }))} {...f} />}</FormField>
        </form>
        <Button as={Link} to="/seller/products/new" leftIcon={Plus}>Add a product</Button>
      </div>

      {alerts.data?.lowStockCount > 0 && (
        <DemoNotice title={`${alerts.data.lowStockCount} ${alerts.data.lowStockCount === 1 ? 'item is' : 'items are'} low on stock`}>
          <Link to="/seller/inventory?lowStock=true" className="text-pink underline underline-offset-4">Review your stock</Link> so customers can keep buying.
        </DemoNotice>
      )}

      <div role="tablist" aria-label="Filter by status" className="flex flex-wrap gap-1.5">
        {TABS.map(([value, label]) => {
          const n = value ? counts[value] ?? 0 : Object.entries(counts).filter(([k]) => k !== 'ARCHIVED').reduce((a, [, c]) => a + c, 0);
          const selected = filters.status === value;
          return (
            <button key={value || 'all'} type="button" role="tab" aria-selected={selected}
              onClick={() => setFilters((x) => ({ ...x, status: value, page: 1 }))}
              className={cn('rounded-full border px-3 py-1.5 text-small', selected ? 'border-pink bg-pink-50 font-medium text-pink-600' : 'border-line bg-white text-brown hover:bg-brown-50')}>
              {label} <span className="text-brown-muted">({n})</span>
            </button>
          );
        })}
      </div>

      {query.isPending && <Skeleton className="h-48 rounded-lg" />}
      {query.isError && <ErrorState title="We could not load your products" description={errorText(query.error)} onRetry={() => query.refetch()} />}
      {query.data && (query.data.data.length === 0 ? (
        <div className="rounded-lg border border-line bg-white p-6 text-center">
          <p className="text-brown-muted">{filters.status || filters.q ? 'No products match.' : 'You have not added any products yet.'}</p>
          {!filters.status && !filters.q && <Button as={Link} to="/seller/products/new" className="mt-4" leftIcon={Plus}>Add your first product</Button>}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-white shadow-card">
          <table className="w-full text-left text-small">
            <caption className="sr-only">Your products, most recently changed first</caption>
            <thead className="border-b border-line bg-brown-50 text-brown">
              <tr><th scope="col" className="p-3">Product</th><th scope="col" className="p-3">Status</th><th scope="col" className="p-3">Price</th><th scope="col" className="p-3">Available</th><th scope="col" className="p-3">Claims</th><th scope="col" className="p-3">Updated</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {query.data.data.map((p) => (
                <tr key={p.id}>
                  <th scope="row" className="p-3 font-medium">
                    <div className="flex items-center gap-3">
                      {p.imageUrl ? <img src={p.imageUrl} alt="" className="size-12 shrink-0 rounded object-cover" loading="lazy" /> : <span className="size-12 shrink-0 rounded bg-brown-50" aria-hidden="true" />}
                      <span>
                        <Link className="text-pink underline underline-offset-4" to={`/seller/products/${p.id}`}>{p.title}</Link>
                        {p.status === 'REJECTED' && p.moderationNote && <span className="block text-caption font-normal text-pink-600">{p.moderationNote}</span>}
                      </span>
                    </div>
                  </th>
                  <td className="p-3"><Badge size="sm" tone={PRODUCT_STATUS[p.status]?.tone}>{PRODUCT_STATUS[p.status]?.label ?? p.status}</Badge></td>
                  <td className="p-3">{formatINR(p.priceMinor)}{p.compareAtPriceMinor ? <s className="ml-1 text-caption text-brown-muted">{formatINR(p.compareAtPriceMinor)}</s> : null}</td>
                  <td className="p-3">
                    {p.madeToOrder ? 'Made to order' : p.available}
                    {p.lowStockVariants > 0 && <span className="block text-caption font-medium text-marigold-text">Low stock</span>}
                  </td>
                  <td className="p-3">
                    {p.claims.length ? p.claims.map((c) => <span key={c.type} className="mr-1 inline-block"><Badge size="sm" tone={CLAIM_STATUS[c.status]?.tone}>{c.type}</Badge></span>) : <span className="text-brown-muted">None</span>}
                  </td>
                  <td className="p-3 text-brown-muted">{formatDateTime(p.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <Pager pagination={query.data?.meta?.pagination} page={filters.page} onPage={(page) => setFilters((x) => ({ ...x, page }))} />
    </div>
  );
}

export default function SellerProductsPage() {
  return (
    <SellerPage title="Your products" description="Add products, send them for review and see their status." permission="seller_products.manage">
      <Products />
    </SellerPage>
  );
}
