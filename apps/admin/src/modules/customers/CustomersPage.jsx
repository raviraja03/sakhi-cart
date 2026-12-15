import { Link } from 'react-router-dom';
import { DataTable, FilterBar, FilterSelect, PageHeader, SearchInput } from '../../components/ui/data.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAdminList, useUrlFilters } from '../../hooks/useList.js';
import { count, formatDate, money } from '../../lib/format.js';

const DEFAULTS = { q: '', status: '', hasOrders: '', sort: 'newest', page: '1' };

export default function CustomersPage() {
  const [f, set] = useUrlFilters(DEFAULTS);
  const query = useAdminList('customers', '/admin/customers', { ...f, pageSize: 25 });
  return (
    <>
      <PageHeader title="Customers" description="Customer accounts, their orders and status. Opening a profile is recorded in the audit log." />
      <FilterBar>
        <SearchInput label="Search by name, e-mail or mobile" value={f.q} onChange={(v) => set('q', v)} />
        <FilterSelect label="Status" value={f.status} onChange={(v) => set('status', v)} options={[['', 'All'], ['ACTIVE', 'Active'], ['SUSPENDED', 'Suspended'], ['PENDING', 'Not verified']]} />
        <FilterSelect label="Orders" value={f.hasOrders} onChange={(v) => set('hasOrders', v)} options={[['', 'Any'], ['true', 'Has ordered'], ['false', 'Never ordered']]} />
        <FilterSelect label="Sort" value={f.sort} onChange={(v) => set('sort', v)} options={[['newest', 'Newest'], ['recent', 'Recent order'], ['orders', 'Most orders'], ['spend', 'Highest spend']]} />
      </FilterBar>
      <DataTable
        caption="Customers"
        query={query}
        onPage={(p) => set('page', p)}
        emptyTitle="No customers match"
        columns={[
          { key: 'name', header: 'Customer', render: (c) => <><Link to={`/customers/${c.id}`} className="font-medium text-pink underline underline-offset-4">{c.fullName}</Link><span className="block text-caption text-brown-muted">{c.email ?? c.phone}</span></> },
          { key: 'status', header: 'Status', render: (c) => <StatusBadge status={c.status} /> },
          { key: 'orders', header: 'Orders', render: (c) => count(c.orderCount) },
          { key: 'spent', header: 'Spent', render: (c) => money(c.totalSpentMinor) },
          { key: 'last', header: 'Last order', render: (c) => formatDate(c.lastOrderAt) },
          { key: 'joined', header: 'Joined', render: (c) => formatDate(c.createdAt) },
        ]}
      />
    </>
  );
}
