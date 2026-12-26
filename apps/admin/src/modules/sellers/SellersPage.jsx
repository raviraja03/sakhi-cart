import { Link } from 'react-router-dom';
import { DataTable, FilterBar, FilterSelect, PageHeader, SearchInput, Tabs } from '../../components/ui/data.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAdminList, useUrlFilters } from '../../hooks/useList.js';
import { formatDate } from '../../lib/format.js';
import { APPLICATION_STATUS, INDIAN_STATES, SELLER_TYPES, sellerTypeLabel } from './labels.js';

const VIEWS = [
  ['queue', 'To review', 'SUBMITTED'], ['review', 'Under review', 'UNDER_REVIEW'], ['info', 'Waiting for seller', 'MORE_INFO_REQUIRED'],
  ['active', 'Approved', 'APPROVED'], ['suspended', 'Suspended', 'SUSPENDED'], ['rejected', 'Rejected', 'REJECTED'], ['all', 'All', ''],
];
const DEFAULTS = { view: 'queue', q: '', sellerType: '', state: '', page: '1' };

export default function SellersPage() {
  const [f, set] = useUrlFilters(DEFAULTS);
  const status = VIEWS.find(([k]) => k === f.view)?.[2] ?? '';
  const query = useAdminList('sellers', '/admin/sellers', { q: f.q, sellerType: f.sellerType, state: f.state, applicationStatus: status, page: f.page, pageSize: 25 });
  return (
    <>
      <PageHeader title="Sellers" description="Applications, the verification queue (oldest first) and seller accounts." />
      <Tabs label="Seller views" value={f.view} onChange={(v) => set('view', v)} tabs={VIEWS.map(([k, l]) => [k, l])} />
      <FilterBar>
        <SearchInput label="Search by name, contact or district" value={f.q} onChange={(v) => set('q', v)} />
        <FilterSelect label="Type" value={f.sellerType} onChange={(v) => set('sellerType', v)} options={[['', 'All'], ...Object.entries(SELLER_TYPES)]} />
        <FilterSelect label="State" value={f.state} onChange={(v) => set('state', v)} options={[['', 'All'], ...INDIAN_STATES.map((s) => [s, s])]} />
      </FilterBar>
      <DataTable
        caption="Sellers"
        query={query}
        onPage={(p) => set('page', p)}
        emptyTitle={f.view === 'queue' ? 'Nothing waiting for review' : 'No sellers match'}
        columns={[
          { key: 'n', header: 'Seller', render: (s) => <><Link to={`/sellers/${s.id}`} className="font-medium text-pink underline underline-offset-4">{s.displayName}</Link><span className="block text-caption text-brown-muted">{s.contactPerson}</span></> },
          { key: 't', header: 'Type', render: (s) => sellerTypeLabel(s.sellerType) },
          { key: 'p', header: 'Place', render: (s) => [s.district, s.state].filter(Boolean).join(', ') || '—' },
          { key: 's', header: 'Status', render: (s) => <StatusBadge status={s.applicationStatus} text={APPLICATION_STATUS[s.applicationStatus]} /> },
          { key: 'd', header: 'Submitted', render: (s) => formatDate(s.submittedAt) },
          { key: 'a', header: 'Approved', render: (s) => formatDate(s.approvedAt) },
        ]}
      />
    </>
  );
}
