import { Link } from 'react-router-dom';
import { DataTable, FilterBar, FilterSelect, PageHeader, SearchInput, Tabs } from '../../components/ui/data.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAdminList, useUrlFilters } from '../../hooks/useList.js';
import { formatDateTime, label } from '../../lib/format.js';
import { CATEGORIES } from './labels.js';

const VIEWS = { open: { status: 'OPEN' }, mine: { assigned: 'me', status: 'OPEN' }, unassigned: { assigned: 'unassigned', status: 'OPEN' }, resolved: { status: 'RESOLVED' }, all: {} };

export default function SupportPage() {
  const [f, set] = useUrlFilters({ view: 'open', q: '', priority: '', category: '', page: '1' });
  const query = useAdminList('tickets', '/admin/support/tickets', { ...(VIEWS[f.view] ?? VIEWS.open), q: f.q, priority: f.priority, category: f.category, page: f.page, pageSize: 25 });
  return (
    <>
      <PageHeader title="Support" description="Customer messages from the contact form. Urgent and oldest first." />
      <Tabs label="Ticket views" value={f.view} onChange={(v) => set('view', v)} tabs={[['open', 'Open'], ['mine', 'Mine'], ['unassigned', 'Unassigned'], ['resolved', 'Resolved'], ['all', 'All']]} />
      <FilterBar>
        <SearchInput label="Search by ticket, order, name or e-mail" value={f.q} onChange={(v) => set('q', v)} />
        <FilterSelect label="Priority" value={f.priority} onChange={(v) => set('priority', v)} options={[['', 'Any'], ['URGENT', 'Urgent'], ['HIGH', 'High'], ['NORMAL', 'Normal'], ['LOW', 'Low']]} />
        <FilterSelect label="Topic" value={f.category} onChange={(v) => set('category', v)} options={[['', 'Any'], ...CATEGORIES.map((c) => [c, label(c)])]} />
      </FilterBar>
      <DataTable caption="Support tickets" query={query} onPage={(p) => set('page', p)} emptyTitle="No tickets here"
        columns={[
          { key: 't', header: 'Ticket', render: (t) => <><Link to={`/support/${t.id}`} className="font-medium text-pink underline underline-offset-4">{t.subject}</Link><span className="block text-caption text-brown-muted">{t.ticketNumber}{t.orderNumber && ` · order ${t.orderNumber}`}</span></> },
          { key: 'r', header: 'Customer', render: (t) => <>{t.requester.name}<span className="block text-caption text-brown-muted">{t.requester.email}</span></> },
          { key: 'p', header: 'Priority', render: (t) => <StatusBadge status={t.priority} /> },
          { key: 's', header: 'Status', render: (t) => <StatusBadge status={t.status} /> },
          { key: 'a', header: 'Owner', render: (t) => t.assignedTo?.name ?? <span className="text-brown-muted">Unassigned</span> },
          { key: 'd', header: 'Opened', render: (t) => formatDateTime(t.createdAt) },
        ]} />
    </>
  );
}
