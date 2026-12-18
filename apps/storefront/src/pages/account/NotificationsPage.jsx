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

/** Where a notification leads, from the record it is about. */
const LINK = { order: (id) => `/account/orders/${id}`, support_ticket: (id) => `/account/support/${id}` };
const target = (n) => (n.entityId && LINK[n.entityType] ? LINK[n.entityType](n.entityId) : null);

function Inbox() {
  const inbox = useInbox();
  const read = useMarkRead();
  return (
    <div className="container-page max-w-3xl py-10">
      <QueryBoundary query={inbox} errorTitle="We could not load your notifications" skeleton={<TextSkeleton lines={5} />}>
        {({ items, unread }) => (items.length === 0 ? (
          <EmptyState icon={Bell} title="No notifications yet" description="Updates about your orders, deliveries, refunds and requests appear here." />
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <p role="status" className="text-small text-brown-muted">{unread === 0 ? 'All read.' : unread === 1 ? '1 unread notification' : `${unread} unread notifications`}</p>
              {unread > 0 && <Button size="sm" variant="secondary" loading={read.all.isPending} onClick={() => read.all.mutate()}>Mark all as read</Button>}
            </div>
            <ul className="divide-y divide-line rounded-lg border border-line bg-white shadow-card">
              {items.map((n) => {
                const to = target(n);
                const open = () => { if (!n.read) read.one.mutate(n.id); };
                return (
                  <li key={n.id} className={`px-5 py-4 ${n.read ? '' : 'bg-pink-50/60'}`}>
                    <p className="flex items-start justify-between gap-3">
                      <span className="font-medium text-brown">
                        {!n.read && <span className="mr-2 inline-block size-2 rounded-full bg-pink align-middle" aria-label="Unread" />}
                        {to ? <Link to={to} onClick={open} className="hover:text-pink">{n.title}</Link> : n.title}
                      </span>
                      <span className="shrink-0 text-caption text-brown-muted">{formatDateTime(n.createdAt)}</span>
                    </p>
                    <p className="mt-1 text-small text-brown-muted">{n.body}</p>
                    {!n.read && !to && <button type="button" onClick={open} className="mt-1 text-caption text-pink underline-offset-4 hover:underline">Mark as read</button>}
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
  const prefs = usePreferences();
  const save = useSavePreferences();
  return (
    <QueryBoundary query={prefs} errorTitle="We could not load your choices" skeleton={<TextSkeleton lines={3} />}>
      {(p) => (
        <fieldset className="space-y-3" aria-describedby="prefs-note">
          <legend className="sr-only">How we may contact you</legend>
          <Checkbox label="Updates by e-mail" description="Delivery, return and account updates." checked={p.email} disabled={save.isPending} onChange={(e) => save.mutate({ email: e.target.checked })} />
          <Checkbox label="Updates by SMS" description="Delivery and refund updates to your mobile number." checked={p.sms} disabled={save.isPending} onChange={(e) => save.mutate({ sms: e.target.checked })} />
          <Checkbox label="Updates on WhatsApp" description="Only if you turn this on. You can turn it off at any time." checked={p.whatsapp} disabled={save.isPending} onChange={(e) => save.mutate({ whatsapp: e.target.checked })} />
          <p id="prefs-note" className="text-caption text-brown-muted">{p.essentialNote}</p>
          {save.isError && <p role="alert" className="text-caption text-pink-600">{errorText(save.error)}</p>}
          {save.isSuccess && <p role="status" className="text-caption text-leaf-700">Saved.</p>}
        </fieldset>
      )}
    </QueryBoundary>
  );
}

export default function NotificationsPage() {
  return (
    <InfoPage noindex eyebrow="Your space" title="Notifications" description="Updates about your orders, refunds and requests." crumbs={[{ to: '/account', label: 'Your Account' }]}>
      {() => <RequireAuth><Inbox /></RequireAuth>}
    </InfoPage>
  );
}
