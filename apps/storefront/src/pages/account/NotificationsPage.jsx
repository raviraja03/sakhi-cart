import { Link } from 'react-router-dom';
import { Bell } from 'lucide-react';
import InfoPage from '../../components/info/InfoPage.jsx';
import Button from '../../components/ui/Button.jsx';
import Checkbox from '../../components/ui/Checkbox.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import QueryBoundary from '../../components/ui/QueryBoundary.jsx';
import { TextSkeleton } from '../../components/ui/Skeleton.jsx';
import { useInbox, useMarkRead, usePreferences, useSavePreferences } from '../../features/account/accountApi.js';
import { errorText } from '../../features/auth/helpers.js';
import RequireAuth from '../../features/auth/RequireAuth.jsx';
import { formatDateTime } from '../../lib/format.js';
import { useT } from '../../i18n/useT.js';

/** Where a notification leads, from the record it is about. */
const LINK = { order: (id) => `/account/orders/${id}`, support_ticket: (id) => `/account/support/${id}` };
const target = (n) => (n.entityId && LINK[n.entityType] ? LINK[n.entityType](n.entityId) : null);

function Inbox() {
  const t = useT();
  const inbox = useInbox();
  const read = useMarkRead();
  return (
    <div className="container-page max-w-3xl py-10">
      <QueryBoundary query={inbox} errorTitle={t('support.notifications.loadError')} skeleton={<TextSkeleton lines={5} />}>
        {({ items, unread }) => (items.length === 0 ? (
          <EmptyState icon={Bell} title={t('support.notifications.emptyTitle')} description={t('support.notifications.emptyBody')} />
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <p role="status" className="text-small text-brown-muted">{unread === 0 ? t('support.notifications.allRead') : t('support.notifications.unread', { count: unread })}</p>
              {unread > 0 && <Button size="sm" variant="secondary" loading={read.all.isPending} onClick={() => read.all.mutate()}>{t('support.notifications.markAll')}</Button>}
            </div>
            <ul className="divide-y divide-line rounded-lg border border-line bg-white shadow-card">
              {items.map((n) => {
                const to = target(n);
                const open = () => { if (!n.read) read.one.mutate(n.id); };
                return (
                  <li key={n.id} className={`px-5 py-4 ${n.read ? '' : 'bg-pink-50/60'}`}>
                    <p className="flex items-start justify-between gap-3">
                      <span className="font-medium text-brown">
                        {!n.read && <span className="mr-2 inline-block size-2 rounded-full bg-pink align-middle" aria-label={t('support.notifications.unreadDot')} />}
                        {to ? <Link to={to} onClick={open} className="hover:text-pink">{n.title}</Link> : n.title}
                      </span>
                      <span className="shrink-0 text-caption text-brown-muted">{formatDateTime(n.createdAt)}</span>
                    </p>
                    <p className="mt-1 text-small text-brown-muted">{n.body}</p>
                    {!n.read && !to && <button type="button" onClick={open} className="mt-1 text-caption text-pink underline-offset-4 hover:underline">{t('support.notifications.markRead')}</button>}
                  </li>
                );
              })}
            </ul>
          </>
        ))}
      </QueryBoundary>
    </div>
  );
}

/** E-mail, SMS and WhatsApp choices (Profile page). WhatsApp is opt-in; essential messages are always sent. */
export function CommunicationPreferences() {
  const t = useT();
  const prefs = usePreferences();
  const save = useSavePreferences();
  return (
    <QueryBoundary query={prefs} errorTitle={t('support.prefs.loadError')} skeleton={<TextSkeleton lines={3} />}>
      {(p) => (
        <fieldset className="space-y-3" aria-describedby="prefs-note">
          <legend className="sr-only">{t('support.prefs.legend')}</legend>
          <Checkbox label={t('support.prefs.email')} description={t('support.prefs.emailHint')} checked={p.email} disabled={save.isPending} onChange={(e) => save.mutate({ email: e.target.checked })} />
          <Checkbox label={t('support.prefs.sms')} description={t('support.prefs.smsHint')} checked={p.sms} disabled={save.isPending} onChange={(e) => save.mutate({ sms: e.target.checked })} />
          <Checkbox label={t('support.prefs.whatsapp')} description={t('support.prefs.whatsappHint')} checked={p.whatsapp} disabled={save.isPending} onChange={(e) => save.mutate({ whatsapp: e.target.checked })} />
          <p id="prefs-note" className="text-caption text-brown-muted">{p.essentialNote}</p>
          {save.isError && <p role="alert" className="text-caption text-pink-600">{errorText(save.error)}</p>}
          {save.isSuccess && <p role="status" className="text-caption text-leaf-700">{t('support.prefs.saved')}</p>}
        </fieldset>
      )}
    </QueryBoundary>
  );
}

export default function NotificationsPage() {
  const t = useT();
  return (
    <InfoPage noindex eyebrow={t('support.notifications.eyebrow')} title={t('support.notifications.title')} description={t('support.notifications.description')} crumbs={[{ to: '/account', label: t('support.yourAccount') }]}>
      {() => <RequireAuth><Inbox /></RequireAuth>}
    </InfoPage>
  );
}
