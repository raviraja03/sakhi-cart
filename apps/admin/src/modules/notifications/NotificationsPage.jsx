import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCan } from '../../auth/authStore.js';
import { Badge, Button, Checkbox } from '../../components/ui/controls.jsx';
import { DataTable, DetailList, FilterBar, FilterSelect, PageHeader, SearchInput, Section, StatCard, Tabs } from '../../components/ui/data.jsx';
import { ErrorState, Modal, Skeleton, TableSkeleton } from '../../components/ui/feedback.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAction, useAdminGet, useAdminList, useUrlFilters } from '../../hooks/useList.js';
import { errorText, request } from '../../lib/api.js';
import { count, formatDateTime, label } from '../../lib/format.js';
import { AUDIENCE, CHANNEL, SKIP_REASON } from './labels.js';

/**
 * Customer communication: which events send messages and on which channels, the approved wording of each message, and a
 * log of every e-mail, SMS and WhatsApp message with its delivery attempts. Provider credentials are configured on the
 * server only; this page sees provider names and state.
 */

function Overview() {
  const query = useAdminGet('notifications-overview', '/admin/notifications/overview');
  if (query.isPending) return <Skeleton className="h-48 rounded-lg" />;
  if (query.isError) return <ErrorState description={errorText(query.error)} onRetry={() => query.refetch()} />;
  const o = query.data;
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Sent (7 days)" value={count(o.lastSevenDays.sent)} />
        <StatCard label="Failed (7 days)" value={count(o.lastSevenDays.failed)} tone={o.lastSevenDays.failed ? 'alert' : undefined} to="?tab=log&status=FAILED" />
        <StatCard label="Skipped (7 days)" value={count(o.lastSevenDays.skipped)} hint="No consent, no address or channel off" to="?tab=log&status=SKIPPED" />
        <StatCard label="Waiting to send" value={count(o.queue.queued + o.queue.sending)} hint={o.queue.oldest ? `Oldest due ${formatDateTime(o.queue.oldest)}` : 'Queue is empty'} />
        <StatCard label="Wording awaiting approval" value={count(o.templatesAwaitingApproval)} to="?tab=templates&status=PENDING_APPROVAL" />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Channels">
          <ul className="divide-y divide-line text-small">
            {o.providers.map((p) => (
              <li key={p.channel} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span><strong className="text-brown">{CHANNEL[p.channel]}</strong> <span className="text-brown-muted">· {p.provider}</span></span>
                <Badge tone={!p.enabled ? 'pink' : p.live ? 'green' : 'gold'}>{!p.enabled ? 'Off' : p.live ? 'Live' : 'Development outbox'}</Badge>
                <span className="w-full text-caption text-brown-muted">{p.note}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-caption text-brown-muted">Providers and their credentials are set on the server (NOTIFY_*_PROVIDER). They are never shown here.</p>
        </Section>
        <Section title="Why messages were skipped (7 days)">
          {o.skippedReasons.length === 0 ? <p className="text-small text-brown-muted">Nothing skipped.</p> : (
            <DetailList items={o.skippedReasons.map((r) => [SKIP_REASON[r.reason] ?? r.reason, count(r.count)])} />
          )}
        </Section>
      </div>
    </div>
  );
}

function Events() {
  const can = useCan();
  const manage = can('notifications.manage');
  const query = useAdminGet('notification-events', '/admin/notifications/events');
  const update = useAction(({ code, body }) => request(`/admin/notifications/events/${code}`, { method: 'PATCH', body }), { success: 'Saved.', invalidate: ['notification-events', 'notifications-overview'] });
  if (query.isPending) return <TableSkeleton />;
  if (query.isError) return <ErrorState description={errorText(query.error)} onRetry={() => query.refetch()} />;
  const toggleChannel = (e, channel, on) => update.mutate({ code: e.code, body: { channels: on ? [...e.channels, channel] : e.channels.filter((c) => c !== channel) } });
  return (
    <>
      <p className="mb-3 text-small text-brown-muted">
        Essential messages (sign-in codes, order, payment and refund confirmations, replies to requests) are sent even to people who opted out of updates. WhatsApp always needs the person&apos;s opt-in.
      </p>
      <div className="card overflow-x-auto">
        <table className="table-base">
          <caption className="sr-only">Notification events</caption>
          <thead><tr><th scope="col">Event</th><th scope="col">For</th><th scope="col">Channels and wording</th><th scope="col">On</th></tr></thead>
          <tbody>
            {query.data.map((e) => (
              <tr key={e.code}>
                <th scope="row" className="font-normal">
                  <span className="font-medium text-brown">{e.name}</span>{e.essential && <Badge className="ml-2">Essential</Badge>}
                  <span className="block text-caption text-brown-muted">{e.code}</span>
                </th>
                <td>{AUDIENCE[e.audience] ?? e.audience}</td>
                <td>
                  <ul className="space-y-1">
                    {e.templates.map((t) => (
                      <li key={t.channel} className="flex flex-wrap items-center gap-2 text-small">
                        <Checkbox label={CHANNEL[t.channel]} checked={e.channels.includes(t.channel)} disabled={!manage || update.isPending || (e.locked && e.channels.length === 1 && e.channels.includes(t.channel))}
                          onChange={(ev) => toggleChannel(e, t.channel, ev.target.checked)} />
                        {t.approved ? <Link to={`/notifications/templates/${t.approved.id}`} className="text-caption text-pink underline">v{t.approved.version}</Link> : <span className="text-caption text-pink-600">no approved wording</span>}
                        {t.open && <Link to={`/notifications/templates/${t.open.id}`} className="text-caption text-brown-muted underline">v{t.open.version} {label(t.open.status).toLowerCase()}</Link>}
                      </li>
                    ))}
                  </ul>
                </td>
                <td>
                  <Checkbox label={<span className="sr-only">Send {e.name}</span>} checked={e.isEnabled} disabled={!manage || e.locked || update.isPending} onChange={(ev) => update.mutate({ code: e.code, body: { isEnabled: ev.target.checked } })} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const TEMPLATE_STATUSES = [['', 'Any'], ['PENDING_APPROVAL', 'Awaiting approval'], ['DRAFT', 'Draft'], ['APPROVED', 'Approved'], ['REJECTED', 'Rejected'], ['RETIRED', 'Retired']];

function Templates({ f, set }) {
  const query = useAdminList('notification-templates', '/admin/notifications/templates', { status: f.status, channel: f.channel, page: f.page, pageSize: 50 });
  return (
    <>
      <FilterBar>
        <FilterSelect label="Status" value={f.status} onChange={(v) => set('status', v)} options={TEMPLATE_STATUSES} />
        <FilterSelect label="Channel" value={f.channel} onChange={(v) => set('channel', v)} options={[['', 'Any'], ...Object.entries(CHANNEL)]} />
      </FilterBar>
      <DataTable caption="Message templates" query={query} onPage={(p) => set('page', p)} emptyTitle="No templates match"
        columns={[
          { key: 'e', header: 'Message', render: (t) => <><Link to={`/notifications/templates/${t.id}`} className="font-medium text-pink underline underline-offset-4">{t.event}</Link><span className="block text-caption text-brown-muted">{t.subject ?? t.body.slice(0, 80)}</span></> },
          { key: 'c', header: 'Channel', render: (t) => CHANNEL[t.channel] },
          { key: 'v', header: 'Version', render: (t) => `v${t.version}` },
          { key: 's', header: 'Status', render: (t) => <StatusBadge status={t.status} /> },
          { key: 'b', header: 'Written by', render: (t) => (t.builtIn ? <span className="text-brown-muted">Built in</span> : t.createdBy?.name) },
          { key: 'u', header: 'Updated', render: (t) => formatDateTime(t.updatedAt) },
        ]} />
    </>
  );
}

function LogEntry({ id, onClose }) {
  const can = useCan();
  const query = useAdminGet(['notification-log', id], `/admin/notifications/log/${id}`);
  const invalidate = [['notification-log', id], 'notification-log-list', 'notifications-overview'];
  const retry = useAction(() => request(`/admin/notifications/log/${id}/retry`, { method: 'POST' }), { success: 'Queued to send again.', invalidate });
  const cancel = useAction(() => request(`/admin/notifications/log/${id}/cancel`, { method: 'POST' }), { success: 'Cancelled.', invalidate });
  const n = query.data;
  return (
    <Modal open onClose={onClose} size="lg" title="Message"
      footer={n && can('notifications.manage') && (
        <>
          {n.status === 'QUEUED' && <Button variant="neutral" loading={cancel.isPending} onClick={() => cancel.mutate()}>Cancel sending</Button>}
          {['FAILED', 'CANCELLED'].includes(n.status) && n.event !== 'auth.otp' && <Button loading={retry.isPending} onClick={() => retry.mutate()}>Send again</Button>}
        </>
      )}>
      {query.isPending && <Skeleton className="h-40 rounded" />}
      {query.isError && <ErrorState description={errorText(query.error)} onRetry={() => query.refetch()} />}
      {n && (
        <div className="space-y-4 text-small">
          <DetailList items={[
            ['Status', <StatusBadge key="s" status={n.status} />], ['Event', n.event], ['Channel', CHANNEL[n.channel]], ['To', n.recipient], ['Person', n.person?.name], ['Provider', n.provider],
            ['Attempts', `${n.attempts} of ${n.maxAttempts}`], ['Skipped because', n.skipReason && (SKIP_REASON[n.skipReason] ?? n.skipReason)], ['Last error', n.lastError],
            ['Next attempt', n.nextAttemptAt && formatDateTime(n.nextAttemptAt)], ['Created', formatDateTime(n.createdAt)], ['Sent', n.sentAt && formatDateTime(n.sentAt)],
            ['Wording', n.template && <Link key="t" to={`/notifications/templates/${n.template.id}`} className="text-pink underline">version {n.template.version}</Link>],
          ]} />
          {n.subject && <p className="font-medium text-brown">{n.subject}</p>}
          <pre className="whitespace-pre-wrap rounded bg-brown-50 p-3 font-sans text-small text-ink">{n.body}</pre>
          {n.attemptsLog.length > 0 && (
            <table className="table-base">
              <caption className="text-left text-small font-medium text-brown">Delivery attempts</caption>
              <thead><tr><th scope="col">#</th><th scope="col">Outcome</th><th scope="col">Provider</th><th scope="col">Detail</th><th scope="col">When</th></tr></thead>
              <tbody>{n.attemptsLog.map((a) => <tr key={a.attempt}><td>{a.attempt}</td><td><StatusBadge status={a.outcome} /></td><td>{a.provider}</td><td>{a.error ?? a.providerMessageId ?? '—'}</td><td>{formatDateTime(a.at)}</td></tr>)}</tbody>
            </table>
          )}
        </div>
      )}
    </Modal>
  );
}

function Log({ f, set }) {
  const [open, setOpen] = useState(null);
  const query = useAdminList('notification-log-list', '/admin/notifications/log', { status: f.status, channel: f.channel, q: f.q, page: f.page, pageSize: 50 });
  return (
    <>
      <FilterBar>
        <SearchInput label="Search by recipient, subject or name" value={f.q} onChange={(v) => set('q', v)} />
        <FilterSelect label="Status" value={f.status} onChange={(v) => set('status', v)} options={[['', 'Any'], ['QUEUED', 'Waiting'], ['SENDING', 'Sending'], ['SENT', 'Sent'], ['FAILED', 'Failed'], ['SKIPPED', 'Skipped'], ['CANCELLED', 'Cancelled']]} />
        <FilterSelect label="Channel" value={f.channel} onChange={(v) => set('channel', v)} options={[['', 'Any'], ['EMAIL', 'E-mail'], ['SMS', 'SMS'], ['WHATSAPP', 'WhatsApp']]} />
      </FilterBar>
      <DataTable caption="Delivery log" query={query} onPage={(p) => set('page', p)} emptyTitle="No messages"
        columns={[
          { key: 'e', header: 'Message', render: (n) => <><button type="button" onClick={() => setOpen(n.id)} className="text-left font-medium text-pink underline underline-offset-4">{n.subject ?? n.event}</button><span className="block text-caption text-brown-muted">{n.event}</span></> },
          { key: 'c', header: 'Channel', render: (n) => CHANNEL[n.channel] },
          { key: 'r', header: 'To', render: (n) => <>{n.recipient ?? '—'}{n.person && <span className="block text-caption text-brown-muted">{n.person.name}</span>}</> },
          { key: 's', header: 'Status', render: (n) => <><StatusBadge status={n.status} />{n.skipReason && <span className="block text-caption text-brown-muted">{SKIP_REASON[n.skipReason] ?? n.skipReason}</span>}{n.status === 'FAILED' && <span className="block text-caption text-pink-600">{n.lastError}</span>}</> },
          { key: 'a', header: 'Tries', render: (n) => `${n.attempts}/${n.maxAttempts}` },
          { key: 'd', header: 'Created', render: (n) => formatDateTime(n.createdAt) },
        ]} />
      {open && <LogEntry id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

const TABS = [['overview', 'Overview', Overview], ['events', 'Events and channels', Events], ['templates', 'Message wording', Templates], ['log', 'Delivery log', Log]];

export default function NotificationsPage() {
  const [f, set] = useUrlFilters({ tab: 'overview', status: '', channel: '', q: '', page: '1' });
  const active = TABS.find(([k]) => k === f.tab) ?? TABS[0];
  const View = active[2];
  return (
    <>
      <PageHeader title="Notifications" description="E-mail, SMS, WhatsApp and in-app messages: when they are sent, their approved wording, and whether they were delivered." />
      <Tabs label="Notification areas" value={active[0]} onChange={(v) => set({ tab: v, status: '', channel: '', q: '' })} tabs={TABS.map(([k, l]) => [k, l])} />
      <View key={active[0]} f={f} set={set} />
    </>
  );
}
