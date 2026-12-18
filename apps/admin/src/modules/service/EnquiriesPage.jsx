import { Link } from 'react-router-dom';
import { DataTable, FilterBar, FilterSelect, PageHeader, SearchInput, Tabs } from '../../components/ui/data.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAdminList, useUrlFilters } from '../../hooks/useList.js';
import { count, formatDate, formatDateTime, money } from '../../lib/format.js';

const QUOTATION = [['', 'Any'], ['NONE', 'Not quoted yet'], ['DRAFT', 'Draft'], ['SENT', 'Sent'], ['ACCEPTED', 'Accepted'], ['DECLINED', 'Declined'], ['EXPIRED', 'Expired'], ['WITHDRAWN', 'Withdrawn']];

const VIEWS = { open: { status: 'OPEN' }, due: { followUp: 'due' }, mine: { assigned: 'me', status: 'OPEN' }, unassigned: { assigned: 'unassigned', status: 'OPEN' }, closed: { status: '' } };

export default function EnquiriesPage() {
  const [f, set] = useUrlFilters({ view: 'open', q: '', quotation: '', page: '1' });
  const query = useAdminList('enquiries', '/admin/enquiries', { ...(VIEWS[f.view] ?? VIEWS.open), q: f.q, quotation: f.quotation, page: f.page, pageSize: 25 });
  return (
    <>
      <PageHeader title="Corporate enquiries" description="Bulk and corporate gifting enquiries from the storefront. Assign them, follow up and record every contact." />
      <Tabs label="Enquiry views" value={f.view} onChange={(v) => set('view', v)} tabs={[['open', 'Open'], ['due', 'Follow-ups due'], ['mine', 'Mine'], ['unassigned', 'Unassigned'], ['closed', 'All']]} />
      <FilterBar>
        <SearchInput label="Search by name, company or e-mail" value={f.q} onChange={(v) => set('q', v)} />
        <FilterSelect label="Quotation" value={f.quotation} onChange={(v) => set('quotation', v)} options={QUOTATION} />
      </FilterBar>
      <DataTable caption="Enquiries" query={query} onPage={(p) => set('page', p)} emptyTitle={f.view === 'due' ? 'No follow-ups due' : 'No enquiries here'}
        columns={[
          { key: 'c', header: 'From', render: (e) => <><Link to={`/enquiries/${e.id}`} className="font-medium text-pink underline underline-offset-4">{e.company ?? e.name}</Link><span className="block text-caption text-brown-muted">{e.name} · {e.reference}</span></> },
          { key: 'n', header: 'Need', render: (e) => <>{e.productInterest ?? '—'}{e.quantity && <span className="block text-caption text-brown-muted">{count(e.quantity)} units · by {formatDate(e.requiredBy)}</span>}</> },
          { key: 's', header: 'Status', render: (e) => <StatusBadge status={e.status} /> },
          { key: 'q', header: 'Quotation', render: (e) => (e.quotation ? <><StatusBadge status={e.quotation.status} /><span className="block text-caption text-brown-muted">{e.quotation.number} · {money(e.quotation.amountMinor)}</span></> : '—') },
          { key: 'a', header: 'Owner', render: (e) => e.assignedTo?.name ?? <span className="text-brown-muted">Unassigned</span> },
          { key: 'f', header: 'Follow up', render: (e) => (e.followUpAt ? <span className={new Date(e.followUpAt) <= new Date() ? 'font-medium text-pink-600' : ''}>{formatDateTime(e.followUpAt)}</span> : '—') },
          { key: 'd', header: 'Received', render: (e) => formatDateTime(e.createdAt) },
        ]} />
    </>
  );
}
