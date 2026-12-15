import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../auth/authStore.js';
import { Button } from '../../components/ui/controls.jsx';
import { DataTable, DetailList, PageHeader, Section } from '../../components/ui/data.jsx';
import { ConfirmDialog, ErrorState, Skeleton } from '../../components/ui/feedback.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAction, useAdminGet, useAdminList } from '../../hooks/useList.js';
import { errorText, request } from '../../lib/api.js';
import { count, formatDate, formatDateTime, label, money } from '../../lib/format.js';

export default function CustomerDetailPage() {
  const { id } = useParams();
  const query = useAdminGet(['customer', id], `/admin/customers/${id}`);
  const [page, setPage] = useState(1);
  const orders = useAdminList(['customer-orders', id], `/admin/customers/${id}/orders`, { page, pageSize: 10 });
  const canManage = useAuth((s) => s.user?.permissions?.includes('customers.manage'));
  const [confirm, setConfirm] = useState(false);
  const c = query.data;
  const next = c?.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED';
  const change = useAction((reason) => request(`/admin/customers/${id}/status`, { method: 'POST', body: { status: next, reason } }), {
    success: next === 'SUSPENDED' ? 'Account suspended and signed out everywhere.' : 'Account reactivated.',
    invalidate: [['customer', id], 'customers'],
    onSuccess: () => setConfirm(false),
  });

  if (query.isPending) return <Skeleton className="h-64 rounded-lg" />;
  if (query.isError) return <ErrorState title="We could not load this customer" description={errorText(query.error)} onRetry={() => query.refetch()} />;

  return (
    <>
      <p className="mb-3 text-small"><Link to="/customers" className="text-pink underline underline-offset-4">← Customers</Link></p>
      <PageHeader
        title={c.fullName}
        description={`Customer since ${formatDate(c.createdAt)}`}
        actions={canManage && <Button variant={next === 'SUSPENDED' ? 'danger' : 'green'} onClick={() => setConfirm(true)}>{next === 'SUSPENDED' ? 'Suspend account' : 'Reactivate account'}</Button>}
      >
        <div className="mt-2"><StatusBadge status={c.status} /></div>
      </PageHeader>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <Section title="Order history">
            <DataTable
              caption="Orders, newest first"
              query={orders}
              onPage={setPage}
              emptyTitle="No orders yet"
              emptyDescription="This customer has not placed an order."
              columns={[
                { key: 'n', header: 'Order', render: (o) => <Link to={`/orders/${o.id}`} className="font-medium text-pink underline underline-offset-4">{o.orderNumber}</Link> },
                { key: 'd', header: 'Placed', render: (o) => formatDateTime(o.placedAt) },
                { key: 's', header: 'Status', render: (o) => <StatusBadge status={o.status} /> },
                { key: 'p', header: 'Payment', render: (o) => <StatusBadge status={o.paymentStatus} /> },
                { key: 't', header: 'Total', render: (o) => money(o.totalMinor) },
              ]}
            />
          </Section>
          <Section title="Addresses">
            {c.addresses.length === 0 ? <p className="text-small text-brown-muted">No saved addresses.</p> : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {c.addresses.map((a) => (
                  <li key={a.id} className="rounded-md border border-line p-3 text-small">
                    <p className="font-medium text-brown">{a.label ?? a.fullName}{a.isDefault && <span className="ml-2 text-caption text-leaf">Default</span>}</p>
                    <p>{[a.line1, a.line2, a.landmark].filter(Boolean).join(', ')}</p>
                    <p>{a.city}, {a.state} {a.pincode}</p>
                    <p className="text-brown-muted">{a.phone}</p>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
        <div className="space-y-5">
          <Section title="Profile">
            <DetailList items={[
              ['E-mail', c.email && `${c.email}${c.emailVerified ? ' (verified)' : ''}`],
              ['Mobile', c.phone && `${c.phone}${c.phoneVerified ? ' (verified)' : ''}`],
              ['Last sign-in', formatDateTime(c.lastLoginAt)],
              ['Marketing e-mails', c.marketingConsent ? 'Agreed' : 'No'],
              ['WhatsApp updates', c.whatsappConsent ? 'Agreed' : 'No'],
            ]} />
          </Section>
          <Section title="Summary">
            <DetailList items={[
              ['Orders', count(c.orderCount)],
              ['Spent', money(c.totalSpentMinor)],
              ['Last order', formatDate(c.lastOrderAt)],
              ...Object.entries(c.ordersByStatus).map(([s, n]) => [label(s), count(n)]),
              ['Returns', count(c.returns)],
              ['Support tickets', `${count(c.tickets.open)} open of ${count(c.tickets.total)}`],
            ]} />
          </Section>
        </div>
      </div>
      <ConfirmDialog
        open={confirm}
        title={next === 'SUSPENDED' ? `Suspend ${c.fullName}?` : `Reactivate ${c.fullName}?`}
        message={next === 'SUSPENDED' ? 'They will be signed out everywhere and cannot sign in or order until reactivated.' : 'They will be able to sign in and order again.'}
        reasonLabel="Reason (kept in the audit log)"
        confirmLabel={next === 'SUSPENDED' ? 'Suspend' : 'Reactivate'}
        tone={next === 'SUSPENDED' ? 'danger' : 'green'}
        loading={change.isPending}
        onConfirm={(reason) => change.mutate(reason)}
        onCancel={() => setConfirm(false)}
      />
    </>
  );
}
