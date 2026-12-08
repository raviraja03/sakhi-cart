import { useState } from 'react';
import { Link } from 'react-router-dom';
import InfoPage from '../../components/info/InfoPage.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { useAdminAuthStore } from '../../features/auth/authStore.js';
import { errorText } from '../../features/auth/helpers.js';
import RequireAuth from '../../features/auth/RequireAuth.jsx';
import { useApplications } from '../../features/admin/adminApi.js';
import { SELLER_TYPE_LABELS, STATUS_INFO } from '../../features/seller/labels.js';
import { formatDateTime } from '../../lib/format.js';

function List() {
  const signOut = useAdminAuthStore((s) => s.signOut);
  const user = useAdminAuthStore((s) => s.user);
  const [filters, setFilters] = useState({ applicationStatus: 'SUBMITTED', q: '', page: 1, pageSize: 20 });
  const query = useApplications(filters);
  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value, page: 1 }));
  const pagination = query.data?.meta?.pagination;

  return (
    <div className="container-page py-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-brown-muted">Signed in as <strong className="text-brown">{user?.fullName}</strong> ({user?.roles?.join(', ')})</p>
        <Button variant="neutral" onClick={() => signOut()}>Sign out</Button>
      </div>
      <form className="mb-6 grid gap-4 sm:grid-cols-3" role="search" aria-label="Filter applications" onSubmit={(e) => e.preventDefault()}>
        <FormField label="Status">
          {(f) => (
            <Select value={filters.applicationStatus} onChange={set('applicationStatus')} {...f}>
              <option value="">All submitted</option>
              {Object.entries(STATUS_INFO).map(([value, info]) => <option key={value} value={value}>{info.label}</option>)}
            </Select>
          )}
        </FormField>
        <FormField label="Search by name, contact or district">{(f) => <Input value={filters.q} onChange={set('q')} {...f} />}</FormField>
      </form>

      {query.isPending && <Skeleton className="h-48 rounded-lg" />}
      {query.isError && <ErrorState title="We could not load applications" description={errorText(query.error)} onRetry={() => query.refetch()} />}
      {query.data && (
        query.data.data.length === 0 ? <p className="rounded-lg border border-line bg-white p-5 text-brown-muted">No applications match.</p> : (
          <div className="overflow-x-auto rounded-lg border border-line bg-white shadow-card">
            <table className="w-full text-left text-small">
              <caption className="sr-only">Seller applications, oldest submission first</caption>
              <thead className="border-b border-line bg-brown-50 text-brown">
                <tr><th scope="col" className="p-3">Group</th><th scope="col" className="p-3">Type</th><th scope="col" className="p-3">Place</th><th scope="col" className="p-3">Status</th><th scope="col" className="p-3">Submitted</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {query.data.data.map((s) => (
                  <tr key={s.id}>
                    <th scope="row" className="p-3 font-medium"><Link className="text-pink underline underline-offset-4" to={`/admin/sellers/${s.id}`}>{s.displayName}</Link><span className="block text-caption font-normal text-brown-muted">{s.contactPerson}</span></th>
                    <td className="p-3">{SELLER_TYPE_LABELS[s.sellerType] ?? s.sellerType}</td>
                    <td className="p-3">{[s.district, s.state].filter(Boolean).join(', ') || '—'}</td>
                    <td className="p-3"><Badge size="sm" tone={STATUS_INFO[s.applicationStatus]?.tone}>{STATUS_INFO[s.applicationStatus]?.label ?? s.applicationStatus}</Badge></td>
                    <td className="p-3">{s.submittedAt ? formatDateTime(s.submittedAt) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
      {pagination && pagination.totalPages > 1 && (
        <div className="mt-4 flex items-center gap-3 text-small">
          <Button size="sm" variant="neutral" disabled={filters.page <= 1} onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}>Previous</Button>
          <span>Page {pagination.page} of {pagination.totalPages}</span>
          <Button size="sm" variant="neutral" disabled={filters.page >= pagination.totalPages} onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}>Next</Button>
        </div>
      )}
    </div>
  );
}

export default function AdminSellersPage() {
  return (
    <InfoPage noindex eyebrow="Staff only" title="Seller applications" description="Review, request information, approve or reject.">
      {() => <RequireAuth useStore={useAdminAuthStore} signInPath="/admin/sign-in"><List /></RequireAuth>}
    </InfoPage>
  );
}
