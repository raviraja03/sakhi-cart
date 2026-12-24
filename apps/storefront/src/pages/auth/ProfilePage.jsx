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
import { useT } from '../../i18n/useT.js';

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
  const t = useT();
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const [fullName, setFullName] = useState(user.fullName);
  const save = useMutation({
    mutationFn: () => authedRequest('/me', { method: 'PATCH', body: { fullName: fullName.trim() } }),
    onSuccess: (me) => setUser({ ...user, fullName: me.fullName }),
  });
  return (
    <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} aria-label={t('account.profile.formLabel')} className="max-w-md space-y-4">
      <FormProblem>{save.isError ? errorText(save.error) : ''}</FormProblem>
      <FormField label={t('account.signUp.fullName')} required>{(f) => <Input autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} {...f} />}</FormField>
      <p className="text-small text-brown-muted">
        {user.email && <>{t('account.profile.email', { value: user.email })}{user.emailVerified ? '' : t('account.profile.notVerified')}<br /></>}
        {user.phone && <>{t('account.profile.mobile', { value: user.phone })}{user.phoneVerified ? '' : t('account.profile.notVerified')}</>}
      </p>
      <Button type="submit" loading={save.isPending} disabled={fullName.trim().length < 2 || fullName.trim() === user.fullName}>{t('account.profile.save')}</Button>
      {save.isSuccess && <p role="status" className="text-small text-leaf-700">{t('account.profile.saved')}</p>}
    </form>
  );
}

const EMPTY_ADDRESS = { fullName: '', phone: '', line1: '', city: '', state: '', pincode: '' };

function Addresses() {
  const t = useT();
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: key('addresses'), queryFn: () => get('/me/addresses') });
  const [draft, setDraft] = useState(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: key('addresses') });
  const add = useMutation({ mutationFn: (body) => authedRequest('/me/addresses', { method: 'POST', body }), onSuccess: () => { setDraft(null); refresh(); } });
  const remove = useMutation({ mutationFn: (id) => authedRequest(`/me/addresses/${id}`, { method: 'DELETE' }), onSuccess: refresh });
  const set = (name) => (e) => setDraft((d) => ({ ...d, [name]: e.target.value }));

  if (list.isPending) return <p role="status" className="text-small text-brown-muted">{t('account.profile.loadingAddresses')}</p>;
  if (list.isError) return <p role="alert" className="text-small text-pink-600">{errorText(list.error)}</p>;

  return (
    <div className="space-y-4">
      {list.data.length === 0 && !draft && <p className="text-brown-muted">{t('account.profile.noAddress')}</p>}
      <ul className="grid gap-3 sm:grid-cols-2">
        {list.data.map((a) => (
          <li key={a.id} className="rounded-md border border-line p-4 text-small">
            <p className="font-medium text-brown">{a.fullName}{a.isDefault && <span className="ml-2 rounded bg-leaf/10 px-1.5 py-0.5 text-caption text-leaf-700">{t('account.profile.default')}</span>}</p>
            <p className="text-brown-muted">{a.line1}, {a.city}, {a.state} {a.pincode}</p>
            <p className="text-brown-muted">{a.phone}</p>
            <Button variant="link" className="mt-2" onClick={() => remove.mutate(a.id)} aria-label={t('account.profile.deleteAddress', { name: a.fullName })}>{t('account.profile.delete')}</Button>
          </li>
        ))}
      </ul>
      {draft ? (
        <form onSubmit={(e) => { e.preventDefault(); add.mutate({ ...draft, isDefault: list.data.length === 0 }); }} aria-label={t('account.profile.newAddress')} className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><FormProblem>{add.isError ? errorText(add.error) : ''}</FormProblem></div>
          <FormField label={t('account.signUp.fullName')} required>{(f) => <Input value={draft.fullName} onChange={set('fullName')} {...f} />}</FormField>
          <FormField label={t('account.profile.mobileLabel')} required>{(f) => <Input type="tel" value={draft.phone} onChange={set('phone')} {...f} />}</FormField>
          <FormField label={t('account.profile.address')} required className="sm:col-span-2">{(f) => <Input value={draft.line1} onChange={set('line1')} {...f} />}</FormField>
          <FormField label={t('account.profile.city')} required>{(f) => <Input value={draft.city} onChange={set('city')} {...f} />}</FormField>
          <FormField label={t('account.profile.state')} required>{(f) => <Input value={draft.state} onChange={set('state')} {...f} />}</FormField>
          <FormField label={t('account.profile.pin')} required>{(f) => <Input inputMode="numeric" maxLength={6} value={draft.pincode} onChange={set('pincode')} {...f} />}</FormField>
          <div className="flex gap-3 sm:col-span-2">
            <Button type="submit" loading={add.isPending}>{t('account.profile.saveAddress')}</Button>
            <Button type="button" variant="ghost" onClick={() => setDraft(null)}>{t('common.cancel')}</Button>
          </div>
        </form>
      ) : (
        <Button variant="secondary" onClick={() => { add.reset(); setDraft({ ...EMPTY_ADDRESS }); }}>{t('account.profile.addAddress')}</Button>
      )}
    </div>
  );
}

function Orders() {
  const t = useT();
  const list = useQuery({ queryKey: key('orders'), queryFn: () => get('/me/orders') });
  if (list.isPending) return <p role="status" className="text-small text-brown-muted">{t('account.profile.loadingOrders')}</p>;
  if (list.isError) return <p role="alert" className="text-small text-pink-600">{errorText(list.error)}</p>;
  if (list.data.length === 0) return <p className="text-brown-muted">{t('account.profile.noOrders')}</p>;
  return (
    <ul className="divide-y divide-line rounded-md border border-line">
      {list.data.map((o) => (
        <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-small">
          <span className="font-medium text-brown">{o.orderNumber ?? o.id}</span>
          <span className="text-brown-muted">{t.or(`account.order.status.${o.status}`, o.status)} · {formatINR(o.totalMinor)} · {o.placedAt ? formatDateTime(o.placedAt) : ''}</span>
        </li>
      ))}
    </ul>
  );
}

function Sessions() {
  const t = useT();
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: key('sessions'), queryFn: () => get('/me/sessions') });
  const revoke = useMutation({ mutationFn: (id) => authedRequest(`/me/sessions/${id}`, { method: 'DELETE' }), onSuccess: () => queryClient.invalidateQueries({ queryKey: key('sessions') }) });
  if (list.isPending) return <p role="status" className="text-small text-brown-muted">{t('account.profile.loadingSessions')}</p>;
  if (list.isError) return <p role="alert" className="text-small text-pink-600">{errorText(list.error)}</p>;
  return (
    <ul className="divide-y divide-line rounded-md border border-line">
      {list.data.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-small">
          <span className="text-brown-muted">{s.current ? t('account.profile.thisDevice') : ''}{s.userAgent ?? t('account.profile.unknownDevice')} · {t('account.profile.lastUsed', { when: s.lastUsedAt ? formatDateTime(s.lastUsedAt) : t('account.profile.recently') })}</span>
          {!s.current && <Button variant="link" onClick={() => revoke.mutate(s.id)}>{t('account.profile.signOutDevice')}</Button>}
        </li>
      ))}
    </ul>
  );
}

function Account() {
  const t = useT();
  const signOut = useAuthStore((s) => s.signOut);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  return (
    <div className="container-page space-y-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-brown-muted">{t.rich('account.profile.signedInAs', { b: (s) => <strong className="text-brown">{s}</strong> }, { name: user.fullName })}</p>
        <Button variant="neutral" onClick={async () => { await signOut(); queryClient.clear(); navigate('/', { replace: true }); }}>{t('account.profile.signOut')}</Button>
      </div>
      <Section id="profile-title" title={t('account.profile.details')}><ProfileForm /></Section>
      <Section id="addresses-title" title={t('account.profile.addresses')}><Addresses /></Section>
      <Section id="messages-title" title={t('account.profile.contactPrefs')}><CommunicationPreferences /></Section>
      <Section id="orders-title" title={t('account.profile.orders')}><Orders /></Section>
      <Section id="sessions-title" title={t('account.profile.sessions')}><Sessions /></Section>
    </div>
  );
}

export default function ProfilePage() {
  const t = useT();
  return (
    <InfoPage noindex eyebrow={t('account.profile.eyebrow')} title={t('account.profile.title')} description={t('account.profile.description')}>
      {() => <RequireAuth><Account /></RequireAuth>}
    </InfoPage>
  );
}
