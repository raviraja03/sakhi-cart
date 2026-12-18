import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { FormProblem } from '../../components/forms/FormParts.jsx';
import InfoPage from '../../components/info/InfoPage.jsx';
import Button from '../../components/ui/Button.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import { authedRequest } from '../../data/auth/authClient.js';
import { useAuthStore } from '../../features/auth/authStore.js';
import { errorText } from '../../features/auth/helpers.js';
import RequireAuth from '../../features/auth/RequireAuth.jsx';
import { CommunicationPreferences } from '../account/NotificationsPage.jsx';
import { formatDateTime, formatINR } from '../../lib/format.js';

const key = (name) => ['me', name];
const get = (path) => authedRequest(path);

function Section({ id, title, children }) {
  return (
    <section aria-labelledby={id} className="rounded-lg border border-line bg-white p-5 shadow-card md:p-6">
      <h2 id={id} className="text-h3">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function ProfileForm() {
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const [fullName, setFullName] = useState(user.fullName);
  const save = useMutation({
    mutationFn: () => authedRequest('/me', { method: 'PATCH', body: { fullName: fullName.trim() } }),
    onSuccess: (me) => setUser({ ...user, fullName: me.fullName }),
  });
  return (
    <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} aria-label="Profile" className="max-w-md space-y-4">
      <FormProblem>{save.isError ? errorText(save.error) : ''}</FormProblem>
      <FormField label="Full name" required>{(f) => <Input autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} {...f} />}</FormField>
      <p className="text-small text-brown-muted">
        {user.email && <>Email: {user.email}{user.emailVerified ? '' : ' (not verified)'}<br /></>}
        {user.phone && <>Mobile: {user.phone}{user.phoneVerified ? '' : ' (not verified)'}</>}
      </p>
      <Button type="submit" loading={save.isPending} disabled={fullName.trim().length < 2 || fullName.trim() === user.fullName}>Save changes</Button>
      {save.isSuccess && <p role="status" className="text-small text-leaf-700">Saved.</p>}
    </form>
  );
}

const EMPTY_ADDRESS = { fullName: '', phone: '', line1: '', city: '', state: '', pincode: '' };

function Addresses() {
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: key('addresses'), queryFn: () => get('/me/addresses') });
  const [draft, setDraft] = useState(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: key('addresses') });
  const add = useMutation({ mutationFn: (body) => authedRequest('/me/addresses', { method: 'POST', body }), onSuccess: () => { setDraft(null); refresh(); } });
  const remove = useMutation({ mutationFn: (id) => authedRequest(`/me/addresses/${id}`, { method: 'DELETE' }), onSuccess: refresh });
  const set = (name) => (e) => setDraft((d) => ({ ...d, [name]: e.target.value }));

  if (list.isPending) return <p role="status" className="text-small text-brown-muted">Loading addresses…</p>;
  if (list.isError) return <p role="alert" className="text-small text-pink-600">{errorText(list.error)}</p>;

  return (
    <div className="space-y-4">
      {list.data.length === 0 && !draft && <p className="text-brown-muted">You have not saved an address yet.</p>}
      <ul className="grid gap-3 sm:grid-cols-2">
        {list.data.map((a) => (
          <li key={a.id} className="rounded-md border border-line p-4 text-small">
            <p className="font-medium text-brown">{a.fullName}{a.isDefault && <span className="ml-2 rounded bg-leaf/10 px-1.5 py-0.5 text-caption text-leaf-700">Default</span>}</p>
            <p className="text-brown-muted">{a.line1}, {a.city}, {a.state} {a.pincode}</p>
            <p className="text-brown-muted">{a.phone}</p>
            <Button variant="link" className="mt-2" onClick={() => remove.mutate(a.id)} aria-label={`Delete address for ${a.fullName}`}>Delete</Button>
          </li>
        ))}
      </ul>
      {draft ? (
        <form onSubmit={(e) => { e.preventDefault(); add.mutate({ ...draft, isDefault: list.data.length === 0 }); }} aria-label="New address" className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><FormProblem>{add.isError ? errorText(add.error) : ''}</FormProblem></div>
          <FormField label="Full name" required>{(f) => <Input value={draft.fullName} onChange={set('fullName')} {...f} />}</FormField>
          <FormField label="Mobile number" required>{(f) => <Input type="tel" value={draft.phone} onChange={set('phone')} {...f} />}</FormField>
          <FormField label="Address" required className="sm:col-span-2">{(f) => <Input value={draft.line1} onChange={set('line1')} {...f} />}</FormField>
          <FormField label="City" required>{(f) => <Input value={draft.city} onChange={set('city')} {...f} />}</FormField>
          <FormField label="State" required>{(f) => <Input value={draft.state} onChange={set('state')} {...f} />}</FormField>
          <FormField label="PIN code" required>{(f) => <Input inputMode="numeric" maxLength={6} value={draft.pincode} onChange={set('pincode')} {...f} />}</FormField>
          <div className="flex gap-3 sm:col-span-2">
            <Button type="submit" loading={add.isPending}>Save address</Button>
            <Button type="button" variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <Button variant="secondary" onClick={() => { add.reset(); setDraft({ ...EMPTY_ADDRESS }); }}>Add an address</Button>
      )}
    </div>
  );
}

function Orders() {
  const list = useQuery({ queryKey: key('orders'), queryFn: () => get('/me/orders') });
  if (list.isPending) return <p role="status" className="text-small text-brown-muted">Loading orders…</p>;
  if (list.isError) return <p role="alert" className="text-small text-pink-600">{errorText(list.error)}</p>;
  if (list.data.length === 0) return <p className="text-brown-muted">No orders on this account yet.</p>;
  return (
    <ul className="divide-y divide-line rounded-md border border-line">
      {list.data.map((o) => (
        <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-small">
          <span className="font-medium text-brown">{o.orderNumber ?? o.id}</span>
          <span className="text-brown-muted">{o.status} · {formatINR(o.totalMinor)} · {o.placedAt ? formatDateTime(o.placedAt) : ''}</span>
        </li>
      ))}
    </ul>
  );
}

function Sessions() {
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: key('sessions'), queryFn: () => get('/me/sessions') });
  const revoke = useMutation({ mutationFn: (id) => authedRequest(`/me/sessions/${id}`, { method: 'DELETE' }), onSuccess: () => queryClient.invalidateQueries({ queryKey: key('sessions') }) });
  if (list.isPending) return <p role="status" className="text-small text-brown-muted">Loading sessions…</p>;
  if (list.isError) return <p role="alert" className="text-small text-pink-600">{errorText(list.error)}</p>;
  return (
    <ul className="divide-y divide-line rounded-md border border-line">
      {list.data.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-small">
          <span className="text-brown-muted">{s.current ? 'This device · ' : ''}{s.userAgent ?? 'Unknown device'} · last used {s.lastUsedAt ? formatDateTime(s.lastUsedAt) : 'recently'}</span>
          {!s.current && <Button variant="link" onClick={() => revoke.mutate(s.id)}>Sign out this device</Button>}
        </li>
      ))}
    </ul>
  );
}

function Account() {
  const signOut = useAuthStore((s) => s.signOut);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  return (
    <div className="container-page space-y-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-brown-muted">Signed in as <strong className="text-brown">{user.fullName}</strong></p>
        <Button variant="neutral" onClick={async () => { await signOut(); queryClient.clear(); navigate('/', { replace: true }); }}>Sign out</Button>
      </div>
      <Section id="profile-title" title="Your details"><ProfileForm /></Section>
      <Section id="addresses-title" title="Saved addresses"><Addresses /></Section>
      <Section id="messages-title" title="How we contact you"><CommunicationPreferences /></Section>
      <Section id="orders-title" title="Your orders"><Orders /></Section>
      <Section id="sessions-title" title="Where you are signed in"><Sessions /></Section>
    </div>
  );
}

export default function ProfilePage() {
  return (
    <InfoPage noindex eyebrow="Your space" title="My profile" description="Your details, addresses and orders.">
      {() => <RequireAuth><Account /></RequireAuth>}
    </InfoPage>
  );
}
