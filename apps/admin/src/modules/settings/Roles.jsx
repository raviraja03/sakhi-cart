import { useState } from 'react';
import { useAuth } from '../../auth/authStore.js';
import { Badge, Button, Checkbox } from '../../components/ui/controls.jsx';
import { ErrorState, Modal, TableSkeleton } from '../../components/ui/feedback.jsx';
import { useAction, useAdminGet } from '../../hooks/useList.js';
import { errorText, request } from '../../lib/api.js';
import { label } from '../../lib/format.js';

/** Permissions grouped by module ("orders.view" → Orders: view). */
const group = (codes) => codes.reduce((m, c) => { const [mod, action] = c.split('.'); (m[mod] ??= []).push(action); return m; }, {});

function Edit({ role, permissions, onClose }) {
  const [picked, setPicked] = useState(role.permissions);
  const save = useAction(() => request(`/admin/roles/${role.code}/permissions`, { method: 'PUT', body: { permissions: picked } }), {
    success: `${role.name} updated. It applies on everyone’s next action.`, invalidate: ['roles'], onSuccess: onClose,
  });
  const modules = group(permissions.map((p) => p.code));
  return (
    <Modal open onClose={onClose} size="lg" title={`What ${role.name} can do`}
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button></div>}>
      <p className="mb-3 text-small text-brown-muted">Changes apply to everyone with this role straight away and are recorded in the audit log. Give each role only what the job needs.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {Object.entries(modules).map(([mod, actions]) => (
          <fieldset key={mod} className="rounded-md border border-line p-3">
            <legend className="px-1 text-small font-medium text-brown">{label(mod)}</legend>
            {actions.map((a) => {
              const code = `${mod}.${a}`;
              return <Checkbox key={code} label={label(a)} checked={picked.includes(code)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, code] : p.filter((x) => x !== code)))} />;
            })}
          </fieldset>
        ))}
      </div>
      {save.error && <p role="alert" className="mt-2 text-small text-pink-600">{errorText(save.error)}</p>}
    </Modal>
  );
}

export default function Roles() {
  const isSuper = useAuth((s) => s.user?.roles?.includes('SUPER_ADMIN'));
  const roles = useAdminGet('roles', '/admin/roles');
  const permissions = useAdminGet('permissions', '/admin/permissions');
  const [editing, setEditing] = useState(null);
  if (roles.isPending || permissions.isPending) return <TableSkeleton />;
  if (roles.isError || permissions.isError) return <ErrorState description={errorText(roles.error ?? permissions.error)} onRetry={() => { roles.refetch(); permissions.refetch(); }} />;
  return (
    <>
      <p className="mb-3 text-small text-brown-muted">Staff roles and what each allows. {isSuper ? 'Customer and seller roles are fixed.' : 'Only a super admin can change them.'}</p>
      <div className="space-y-3">
        {roles.data.map((r) => (
          <section key={r.code} className="card p-4 text-small" aria-label={r.name}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p><strong className="text-brown">{r.name}</strong> <Badge>{label(r.scope)}</Badge><span className="block text-brown-muted">{r.description}</span></p>
              {isSuper && r.scope === 'PLATFORM' && r.code !== 'SUPER_ADMIN' && <Button size="sm" variant="neutral" onClick={() => setEditing(r)}>Edit permissions</Button>}
            </div>
            <p className="mt-2 text-caption text-brown-muted">{r.permissions.length ? Object.entries(group(r.permissions)).map(([m, a]) => `${label(m)}: ${a.join(', ')}`).join(' · ') : 'No staff permissions'}</p>
          </section>
        ))}
      </div>
      {editing && <Edit role={editing} permissions={permissions.data} onClose={() => setEditing(null)} />}
    </>
  );
}
