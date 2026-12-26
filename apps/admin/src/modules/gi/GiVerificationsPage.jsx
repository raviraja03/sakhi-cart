import { Link } from 'react-router-dom';
import { DataTable, FilterBar, PageHeader, SearchInput, Tabs } from '../../components/ui/data.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAdminList, useUrlFilters } from '../../hooks/useList.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { GI_VIEWS, giStatusLabel } from './labels.js';

const DEFAULTS = { status: 'OPEN', q: '', page: '1' };

/** GI tag verification queue (client feedback, Phase 5). Needs products.verify_claims, as the API does. */
export default function GiVerificationsPage() {
  const [f, set] = useUrlFilters(DEFAULTS);
  const query = useAdminList('gi-verifications', '/admin/gi-verifications', { status: f.status === 'ALL' ? undefined : f.status, q: f.q, page: f.page, pageSize: 25 });
  const counts = query.data?.meta?.counts;
  return (
    <>
      <PageHeader
        title="GI verification"
        description="Check sellers' Geographical Indication applications and their documents. Only an approval here shows the Verified GI badge on the storefront."
      />
      <Tabs label="GI verification views" value={f.status} onChange={(v) => set({ status: v, page: '1' })}
        tabs={GI_VIEWS.map(([k, l]) => [k, l, counts && k !== 'ALL' ? counts[k] : undefined])} />
      <FilterBar>
        <SearchInput label="Search by product, seller or GI name" value={f.q} onChange={(v) => set({ q: v, page: '1' })} />
      </FilterBar>
      <DataTable
        caption="GI verification applications"
        query={query}
        onPage={(p) => set('page', p)}
        emptyTitle={f.status === 'OPEN' ? 'Nothing waiting for review' : 'No applications match'}
        columns={[
          { key: 'p', header: 'Product', render: (r) => (
            <div className="flex items-center gap-3">
              {r.product.imageUrl ? <img src={r.product.imageUrl} alt="" className="size-11 shrink-0 rounded object-cover" loading="lazy" /> : <span className="size-11 shrink-0 rounded bg-brown-50" aria-hidden="true" />}
              <span>
                <Link to={`/gi-verifications/${r.id}`} className="font-medium text-pink underline underline-offset-4">{r.product.title}</Link>
                <span className="block text-caption text-brown-muted">{r.giName ?? 'No GI name'}</span>
              </span>
            </div>
          ) },
          { key: 's', header: 'Seller', render: (r) => r.seller.name },
          { key: 'o', header: 'Origin', render: (r) => r.origin ?? '—' },
          { key: 'st', header: 'Status', render: (r) => <StatusBadge status={r.status === 'VERIFIED' && !r.badgeActive ? 'EXPIRED' : r.status} text={giStatusLabel(r.status, r.badgeActive, r.validUntil)} /> },
          { key: 'sub', header: 'Submitted', render: (r) => formatDateTime(r.submittedAt) },
          { key: 'v', header: 'Valid until', render: (r) => (r.validUntil ? formatDate(r.validUntil) : '—') },
        ]}
      />
    </>
  );
}
