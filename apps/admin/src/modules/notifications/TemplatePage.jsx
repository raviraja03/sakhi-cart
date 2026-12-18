import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth, useCan } from '../../auth/authStore.js';
import { Button, Field, Input, Textarea } from '../../components/ui/controls.jsx';
import { DetailList, PageHeader, Section } from '../../components/ui/data.jsx';
import { ConfirmDialog, ErrorState, Skeleton } from '../../components/ui/feedback.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAction, useAdminGet } from '../../hooks/useList.js';
import { errorText, fieldErrors, request } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { CHANNEL } from './labels.js';

/**
 * One version of a message's wording. Drafts are edited here and sent for approval; someone other than the author
 * approves (it then replaces the current version) or sends it back with a note. Approved wording never changes: a change
 * is a new version. SMS and WhatsApp wording must match what is registered with the provider (DLT template id for SMS,
 * Meta template name for WhatsApp), so the id is required before approval.
 */

const PROVIDER_ID = { SMS: ['DLT template id (MSG91)', 'The template id MSG91 shows for this DLT-approved message.'], WHATSAPP: ['Meta template name', 'The name of the approved template in WhatsApp Manager.'] };

function Preview({ preview, channel }) {
  return (
    <Section title="Preview with sample values">
      {channel === 'EMAIL' && preview.subject && <p className="mb-2 font-medium text-brown">{preview.subject}</p>}
      <pre className="whitespace-pre-wrap rounded bg-brown-50 p-3 font-sans text-small text-ink">{preview.body}</pre>
      <p className="mt-2 text-caption text-brown-muted">{preview.length} characters{preview.smsParts ? ` · ${preview.smsParts} SMS part${preview.smsParts > 1 ? 's' : ''}` : ''}</p>
      {Object.keys(preview.problems ?? {}).length > 0 && (
        <ul role="alert" className="mt-2 list-disc pl-5 text-caption text-pink-600">{Object.values(preview.problems).map((p) => <li key={p}>{p}</li>)}</ul>
      )}
    </Section>
  );
}

function DraftEditor({ t, onSaved }) {
  const [v, setV] = useState({ subject: t.subject ?? '', body: t.body, providerTemplateId: t.providerTemplateId ?? '' });
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  const save = useAction(() => request(`/admin/notifications/templates/${t.id}`, {
    method: 'PATCH', body: { ...(t.channel === 'EMAIL' || t.channel === 'IN_APP' ? { subject: v.subject.trim() || null } : {}), body: v.body.trim(), providerTemplateId: v.providerTemplateId.trim() || null },
  }), { success: 'Draft saved.', invalidate: [['notification-template', t.id]], onSuccess: onSaved });
  const errors = fieldErrors(save.error);
  const dirty = v.subject !== (t.subject ?? '') || v.body !== t.body || v.providerTemplateId !== (t.providerTemplateId ?? '');
  return (
    <Section title="Edit the draft">
      <div className="space-y-3">
        {(t.channel === 'EMAIL' || t.channel === 'IN_APP') && <Field label={t.channel === 'EMAIL' ? 'Subject' : 'Title'} error={errors.subject} required={t.channel === 'EMAIL'}>{(f) => <Input value={v.subject} onChange={set('subject')} maxLength={t.limits.subject} {...f} />}</Field>}
        <Field label="Message" error={errors.body} hint={`Plain text. Values in double braces are filled in when sending. Up to ${t.limits.body} characters.`} required>
          {(f) => <Textarea rows={10} value={v.body} onChange={set('body')} className="font-mono text-small" {...f} />}
        </Field>
        {PROVIDER_ID[t.channel] && <Field label={PROVIDER_ID[t.channel][0]} hint={PROVIDER_ID[t.channel][1]} error={errors.providerTemplateId}>{(f) => <Input value={v.providerTemplateId} onChange={set('providerTemplateId')} {...f} />}</Field>}
        <p className="text-caption text-brown-muted">Values you can use: {Object.keys(t.variables).map((k) => <code key={k} className="mr-1.5 rounded bg-brown-50 px-1">{`{{${k}}}`}</code>)}</p>
        <Button disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>Save draft</Button>
      </div>
    </Section>
  );
}

export default function TemplatePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const can = useCan();
  const me = useAuth((s) => s.user?.id);
  const query = useAdminGet(['notification-template', id], `/admin/notifications/templates/${id}`);
  const [rejecting, setRejecting] = useState(false);
  const invalidate = [['notification-template', id], 'notification-templates', 'notification-events', 'notifications-overview'];
  const act = useAction(({ action, note }) => request(`/admin/notifications/templates/${id}/${action}`, { method: 'POST', body: action === 'approve' || action === 'reject' ? (note ? { note } : {}) : undefined }), {
    success: (_r, { action }) => ({ submit: 'Sent for approval.', withdraw: 'Back to draft.', approve: 'Approved: this wording is now used.', reject: 'Sent back to the author.' }[action]), invalidate, onSuccess: () => setRejecting(false),
  });
  const newVersion = useAction((t) => request('/admin/notifications/templates', {
    method: 'POST', body: { event: t.event, channel: t.channel, subject: t.subject, body: t.body, providerTemplateId: t.providerTemplateId },
  }), { success: 'New draft started.', invalidate, onSuccess: (draft) => navigate(`/notifications/templates/${draft.id}`) });
  const remove = useAction(() => request(`/admin/notifications/templates/${id}`, { method: 'DELETE' }), { success: 'Draft deleted.', invalidate, onSuccess: () => navigate('/notifications?tab=templates') });

  if (query.isPending) return <Skeleton className="h-64 rounded-lg" />;
  if (query.isError) return <ErrorState title="We could not load this template" description={errorText(query.error)} onRetry={() => query.refetch()} />;
  const t = query.data;
  const mine = t.createdBy?.id === me;
  const manage = can('notifications.manage');
  const open = t.history.find((h) => h.status === 'DRAFT' || h.status === 'PENDING_APPROVAL');
  return (
    <>
      <p className="mb-3 text-small"><Link to="/notifications?tab=events" className="text-pink underline underline-offset-4">← Notifications</Link></p>
      <PageHeader title={`${t.event} · ${CHANNEL[t.channel]}`} description={`Version ${t.version}${t.builtIn ? ' · built-in wording' : ''}`}
        actions={(
          <>
            {manage && t.status === 'DRAFT' && <Button onClick={() => act.mutate({ action: 'submit' })} loading={act.isPending && act.variables?.action === 'submit'}>Send for approval</Button>}
            {manage && ['DRAFT', 'REJECTED'].includes(t.status) && <Button variant="ghost" onClick={() => remove.mutate()} loading={remove.isPending}>Delete</Button>}
            {manage && t.status === 'PENDING_APPROVAL' && mine && <Button variant="neutral" onClick={() => act.mutate({ action: 'withdraw' })}>Withdraw</Button>}
            {can('notifications.approve') && t.status === 'PENDING_APPROVAL' && !mine && (
              <>
                <Button onClick={() => act.mutate({ action: 'approve' })} loading={act.isPending && act.variables?.action === 'approve'}>Approve</Button>
                <Button variant="neutral" onClick={() => setRejecting(true)}>Send back</Button>
              </>
            )}
            {manage && ['APPROVED', 'RETIRED', 'REJECTED'].includes(t.status) && !open && <Button variant="neutral" onClick={() => newVersion.mutate(t)} loading={newVersion.isPending}>Start a new version from this</Button>}
          </>
        )}>
        <div className="mt-2"><StatusBadge status={t.status} /></div>
      </PageHeader>
      {t.status === 'PENDING_APPROVAL' && mine && <p className="mb-4 text-small text-brown-muted">You wrote this version, so someone else with approval rights must approve it.</p>}
      {open && open.id !== t.id && <p className="mb-4 text-small">Version {open.version} is {open.status === 'DRAFT' ? 'being drafted' : 'waiting for approval'}: <Link to={`/notifications/templates/${open.id}`} className="text-pink underline">open it</Link>.</p>}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-5">
          {manage && t.status === 'DRAFT' ? <DraftEditor key={t.updatedAt} t={t} /> : (
            <Section title="Wording">
              {t.subject && <p className="mb-2 font-medium text-brown">{t.subject}</p>}
              <pre className="whitespace-pre-wrap rounded bg-brown-50 p-3 font-mono text-small text-ink">{t.body}</pre>
              {t.providerTemplateId && <p className="mt-2 text-caption text-brown-muted">{PROVIDER_ID[t.channel]?.[0] ?? 'Provider id'}: {t.providerTemplateId}</p>}
            </Section>
          )}
          <Preview preview={t.preview} channel={t.channel} />
        </div>
        <div className="space-y-5">
          <Section title="Approval">
            <DetailList items={[
              ['Written by', t.builtIn ? 'Built in' : t.createdBy?.name], ['Sent for approval', t.submittedAt && formatDateTime(t.submittedAt)],
              ['Approved by', t.approvedBy?.name], ['Approved', t.approvedAt && formatDateTime(t.approvedAt)], ['Review note', t.reviewNote], ['Retired', t.retiredAt && formatDateTime(t.retiredAt)], ['Messages sent with it', String(t.used)],
            ]} />
          </Section>
          <Section title="Versions">
            <ol className="space-y-1.5 text-small">
              {t.history.map((h) => (
                <li key={h.id} className="flex items-center justify-between gap-2">
                  {h.id === t.id ? <strong>Version {h.version}</strong> : <Link to={`/notifications/templates/${h.id}`} className="text-pink underline">Version {h.version}</Link>}
                  <StatusBadge status={h.status} />
                </li>
              ))}
            </ol>
          </Section>
        </div>
      </div>
      <ConfirmDialog open={rejecting} title="Send this version back?" message="The author sees your note and can change the draft." confirmLabel="Send back" reasonLabel="What should change" minReason={5}
        loading={act.isPending} onConfirm={(note) => act.mutate({ action: 'reject', note })} onCancel={() => setRejecting(false)} />
    </>
  );
}
