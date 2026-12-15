import { Fragment, useState } from 'react';
import { DataTable, FilterBar, FilterSelect } from '../../components/ui/data.jsx';
import { Input } from '../../components/ui/controls.jsx';
import { useAdminList } from '../../hooks/useList.js';
import { formatDateTime, label } from '../../lib/format.js';

const AREAS = [['', 'All'], ['product', 'Products'], ['seller', 'Sellers'], ['order', 'Orders'], ['refund', 'Refunds'], ['return_request', 'Returns'], ['seller_settlement', 'Settlements'], ['user', 'Users'], ['role', 'Roles'], ['system_setting', 'Settings'], ['cms_page', 'Content pages'], ['report', 'Report exports']];

function Change({ before, after }) {
  const [open, setOpen] = useState(false);
  if (!before && !after) return '—';
  return (
    <Fragment>
      <button type="button" className="text-small text-pink underline underline-offset-4" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? 'Hide' : 'Details'}</button>
      {open && <pre className="mt-1 max-w-md overflow-x-auto whitespace-pre-wrap rounded bg-brown-50 p-2 text-caption">{JSON.stringify({ before, after }, null, 2)}</pre>}
    </Fragment>
  );
}

/** Read-only, newest first. The log cannot be edited or deleted, by anyone. */
export default function Audit({ f, set }) {
  const query = useAdminList('audit', '/admin/audit-logs', { entityType: f.entityType, action: f.action, page: f.page, pageSize: 50 });
  return (
    <>
      <p className="mb-3 text-small text-brown-muted">Every sensitive action, who did it and when. The log is append-only: nobody can change or delete it.</p>
      <FilterBar>
        <FilterSelect label="Area" value={f.entityType} onChange={(v) => set('entityType', v)} options={AREAS} />
        <label className="flex items-center gap-2 text-small">Action<Input value={f.action} onChange={(e) => set('action', e.target.value.trim())} placeholder="e.g. refund.approve" className="min-h-9 w-48" /></label>
      </FilterBar>
      <DataTable caption="Audit log" query={query} onPage={(p) => set('page', p)} emptyTitle="Nothing recorded for these filters"
        columns={[
          { key: 't', header: 'When', render: (a) => formatDateTime(a.at) },
          { key: 'w', header: 'Who', render: (a) => <>{a.actorName ?? 'System'}<span className="block text-caption text-brown-muted">{a.actorRoles?.map(label).join(', ')}</span></> },
          { key: 'a', header: 'Action', render: (a) => <code className="text-caption">{a.action}</code> },
          { key: 'e', header: 'Record', render: (a) => <>{label(a.entityType)}{a.entityId && <span className="block text-caption text-brown-muted">{a.entityId.slice(0, 8)}</span>}</> },
          { key: 'c', header: 'Change', render: (a) => <Change before={a.before} after={a.after} /> },
          { key: 'i', header: 'From', render: (a) => <span className="text-caption text-brown-muted">{a.ipAddress ?? '—'}</span> },
        ]} />
    </>
  );
}
