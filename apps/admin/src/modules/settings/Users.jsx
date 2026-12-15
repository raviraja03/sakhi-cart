import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Plus } from 'lucide-react';
import { useAuth } from '../../auth/authStore.js';
import { Button, Checkbox, Field, Input } from '../../components/ui/controls.jsx';
import { DataTable, FilterBar, FilterSelect, SearchInput } from '../../components/ui/data.jsx';
import { ConfirmDialog, Modal } from '../../components/ui/feedback.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAction, useAdminGet, useAdminList } from '../../hooks/useList.js';
import { errorText, fieldErrors, request } from '../../lib/api.js';
import { formatDateTime, label } from '../../lib/format.js';

function RolePicker({ roles, value, onChange, canGrantSuper }) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="mb-1 text-small font-medium text-brown">Roles</legend>
      {roles.filter((r) => r.scope === 'PLATFORM').map((r) => (
        <Checkbox key={r.code} label={r.name} description={r.description} disabled={r.code === 'SUPER_ADMIN' && !canGrantSuper}
          checked={value.includes(r.code)} onChange={(e) => onChange(e.target.checked ? [...value, r.code] : value.filter((c) => c !== r.code))} />
      ))}
    </fieldset>
  );
}

const newUser = z.object({ fullName: z.string().trim().min(2, 'At least 2 characters.').max(120), email: z.email('Enter a valid work e-mail.'), password: z.string().min(12, 'At least 12 characters.').max(200) });
function CreateUser({ roles, onClose, canGrantSuper }) {
  const [picked, setPicked] = useState([]);
  const { register, handleSubmit, formState: { errors } } = useForm({ resolver: zodResolver(newUser), defaultValues: { fullName: '', email: '', password: '' } });
  const save = useAction((body) => request('/admin/users', { method: 'POST', body }), { success: 'Account created. Share the password through a separate, secure channel.', invalidate: ['staff'], onSuccess: onClose });
  const server = fieldErrors(save.error);
  const submit = handleSubmit((v) => save.mutate({ ...v, roles: picked }));
  return (
    <Modal open onClose={onClose} title="New admin user" footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!picked.length} loading={save.isPending} onClick={submit}>Create account</Button></div>}>
      <form className="space-y-4" onSubmit={submit} noValidate>
        <Field label="Full name" required error={errors.fullName?.message ?? server.fullName}>{(f) => <Input {...register('fullName')} {...f} />}</Field>
        <Field label="Work e-mail" required error={errors.email?.message ?? server.email}>{(f) => <Input type="email" {...register('email')} {...f} />}</Field>
        <Field label="Temporary password" required error={errors.password?.message ?? server.password} hint="At least 12 characters, not easy to guess. Ask them to change it at first sign-in.">{(f) => <Input type="password" autoComplete="new-password" {...register('password')} {...f} />}</Field>
        <RolePicker roles={roles} value={picked} onChange={setPicked} canGrantSuper={canGrantSuper} />
        {server.roles && <p role="alert" className="text-small text-pink-600">{server.roles}</p>}
        {save.error && !Object.keys(server).length && <p role="alert" className="text-small text-pink-600">{errorText(save.error)}</p>}
      </form>
    </Modal>
  );
}

function EditRoles({ user, roles, onClose, canGrantSuper }) {
  const [picked, setPicked] = useState(user.roles.filter((c) => roles.find((r) => r.code === c)?.scope === 'PLATFORM'));
  const save = useAction(() => request(`/admin/users/${user.id}/roles`, { method: 'PUT', body: { roles: picked } }), { success: 'Roles saved. They must sign in to the admin panel again.', invalidate: ['staff'], onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={`Roles of ${user.fullName}`} footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!picked.length} loading={save.isPending} onClick={() => save.mutate()}>Save roles</Button></div>}>
      <RolePicker roles={roles} value={picked} onChange={setPicked} canGrantSuper={canGrantSuper} />
      {save.error && <p role="alert" className="mt-2 text-small text-pink-600">{errorText(save.error)}</p>}
    </Modal>
  );
}

export default function Users({ f, set }) {
  const me = useAuth((s) => s.user);
  const canGrantSuper = me?.roles?.includes('SUPER_ADMIN');
  const roles = useAdminGet('roles', '/admin/roles', { retry: false });
  const query = useAdminList('staff', '/admin/users', { staff: 'true', q: f.q, status: f.status, page: f.page, pageSize: 25 });
  const [dialog, setDialog] = useState(null);
  const status = useAction(({ user, to }) => request(`/admin/users/${user.id}`, { method: 'PATCH', body: { status: to } }), {
    success: (_r, { to }) => (to === 'SUSPENDED' ? 'Account suspended and signed out.' : 'Account reactivated.'), invalidate: ['staff'], onSuccess: () => setDialog(null),
  });
  const revoke = useAction((user) => request(`/admin/users/${user.id}/revoke-sessions`, { method: 'POST' }), { success: (r) => `${r.sessionsRevoked} sessions ended.`, onSuccess: () => setDialog(null) });
  const roleName = (code) => roles.data?.find((r) => r.code === code)?.name ?? label(code);
  return (
    <>
      <FilterBar>
        <SearchInput label="Search by name or e-mail" value={f.q} onChange={(v) => set('q', v)} />
        <FilterSelect label="Status" value={f.status} onChange={(v) => set('status', v)} options={[['', 'All'], ['ACTIVE', 'Active'], ['SUSPENDED', 'Suspended']]} />
        <Button leftIcon={Plus} disabled={!roles.data} onClick={() => setDialog({ kind: 'create' })}>New admin user</Button>
      </FilterBar>
      <DataTable caption="Admin users" query={query} onPage={(p) => set('page', p)} emptyTitle="No admin users match"
        columns={[
          { key: 'n', header: 'Name', render: (u) => <><span className="font-medium text-brown">{u.fullName}</span>{u.id === me?.id && <span className="ml-2 text-caption text-brown-muted">(you)</span>}<span className="block text-caption text-brown-muted">{u.email}</span></> },
          { key: 'r', header: 'Roles', render: (u) => u.roles.map(roleName).join(', ') },
          { key: 's', header: 'Status', render: (u) => <StatusBadge status={u.status} /> },
          { key: 'l', header: 'Last sign-in', render: (u) => formatDateTime(u.lastLoginAt) },
          { key: 'a', header: <span className="sr-only">Actions</span>, render: (u) => u.id === me?.id ? null : (
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" variant="neutral" disabled={!roles.data} onClick={() => setDialog({ kind: 'roles', user: u })}>Roles</Button>
              <Button size="sm" variant="neutral" onClick={() => setDialog({ kind: 'status', user: u })}>{u.status === 'SUSPENDED' ? 'Reactivate' : 'Suspend'}</Button>
              <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'revoke', user: u })}>Sign out everywhere</Button>
            </div>
          ) },
        ]} />
      {dialog?.kind === 'create' && <CreateUser roles={roles.data} canGrantSuper={canGrantSuper} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'roles' && <EditRoles user={dialog.user} roles={roles.data} canGrantSuper={canGrantSuper} onClose={() => setDialog(null)} />}
      <ConfirmDialog open={dialog?.kind === 'status'} title={dialog?.user?.status === 'SUSPENDED' ? `Reactivate ${dialog?.user?.fullName}?` : `Suspend ${dialog?.user?.fullName}?`}
        message={dialog?.user?.status === 'SUSPENDED' ? 'They can sign in again.' : 'They are signed out everywhere and cannot sign in until reactivated.'}
        confirmLabel={dialog?.user?.status === 'SUSPENDED' ? 'Reactivate' : 'Suspend'} tone={dialog?.user?.status === 'SUSPENDED' ? 'green' : 'danger'} loading={status.isPending}
        onConfirm={() => status.mutate({ user: dialog.user, to: dialog.user.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED' })} onCancel={() => setDialog(null)} />
      <ConfirmDialog open={dialog?.kind === 'revoke'} title={`Sign ${dialog?.user?.fullName} out everywhere?`} message="Use this if a device was lost or a password may be known to someone else."
        confirmLabel="Sign out everywhere" tone="danger" loading={revoke.isPending} onConfirm={() => revoke.mutate(dialog.user)} onCancel={() => setDialog(null)} />
    </>
  );
}
