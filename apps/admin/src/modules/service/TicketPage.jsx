import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Paperclip } from 'lucide-react';
import { Button, Checkbox, Field, Select, Textarea } from '../../components/ui/controls.jsx';
import { DetailList, PageHeader, Section } from '../../components/ui/data.jsx';
import { ErrorState, Skeleton } from '../../components/ui/feedback.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAction, useAdminGet } from '../../hooks/useList.js';
import { download, errorText, request, saveFile } from '../../lib/api.js';
import { useToast } from '../../components/ui/toastContext.js';
import { cn, formatDateTime, label } from '../../lib/format.js';
import Assignee from './Assignee.jsx';
import { CATEGORIES } from './labels.js';

const MAX_FILES = 3;

function Attachments({ list }) {
  const toast = useToast();
  if (!list?.length) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-2">
      {list.map((a) => (
        <li key={a.id}>
          <button type="button" onClick={() => download(`/admin/support/attachments/${a.id}`).then(saveFile).catch((e) => toast.error(errorText(e)))}
            className="inline-flex items-center gap-1 rounded border border-line bg-white px-2 py-1 text-caption text-brown hover:border-pink hover:text-pink">
            <Paperclip className="size-3.5" aria-hidden="true" /> {a.fileName}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** A reply or note, as JSON or (with files) as a multipart form. */
function messageBody(fields, files) {
  if (!files.length) return fields;
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, String(v));
  for (const f of files) form.append('files', f);
  return form;
}

export default function TicketPage() {
  const { id } = useParams();
  const query = useAdminGet(['ticket', id], `/admin/support/tickets/${id}`);
  const [body, setBody] = useState('');
  const [internal, setInternal] = useState(false);
  const [resolve, setResolve] = useState(false);
  const [files, setFiles] = useState([]);
  const [fileKey, setFileKey] = useState(0);
  const invalidate = [['ticket', id], 'tickets', 'dashboard'];
  const update = useAction((b) => request(`/admin/support/tickets/${id}`, { method: 'PATCH', body: b }), { success: 'Saved.', invalidate });
  const send = useAction(() => request(`/admin/support/tickets/${id}/messages`, { method: 'POST', body: messageBody({ body: body.trim(), internal, resolve: !internal && resolve }, files) }), {
    success: internal ? 'Internal note added.' : 'Reply sent to the customer.', invalidate, onSuccess: () => { setBody(''); setResolve(false); setFiles([]); setFileKey((k) => k + 1); },
  });
  if (query.isPending) return <Skeleton className="h-64 rounded-lg" />;
  if (query.isError) return <ErrorState title="We could not load this ticket" description={errorText(query.error)} onRetry={() => query.refetch()} />;
  const t = query.data;
  return (
    <>
      <p className="mb-3 text-small"><Link to="/support" className="text-pink underline underline-offset-4">← Support</Link></p>
      <PageHeader title={t.subject} description={`${t.ticketNumber} · opened ${formatDateTime(t.createdAt)}`}><div className="mt-2 flex gap-2"><StatusBadge status={t.status} /><StatusBadge status={t.priority} /></div></PageHeader>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Section title="Conversation">
          <ol className="space-y-3">
            {t.messages.map((m) => (
              <li key={m.id} className={cn('rounded-lg p-3 text-small', m.authorType === 'CUSTOMER' ? 'bg-brown-50' : m.internal ? 'border border-dashed border-gold bg-gold-50' : 'bg-pink-50', m.authorType === 'SYSTEM' && 'bg-white text-caption text-brown-muted')}>
                <p className="mb-1 text-caption font-medium text-brown">{m.author}{m.internal && m.authorType !== 'SYSTEM' ? ' · internal note' : ''} · {formatDateTime(m.at)}</p>
                <p className="whitespace-pre-line">{m.body}</p>
                <Attachments list={m.attachments} />
              </li>
            ))}
          </ol>
          {t.status !== 'CLOSED' ? (
            <div className="mt-4 space-y-2">
              <Field label={internal ? 'Internal note (the customer never sees it)' : 'Reply to the customer'}>{(f) => <Textarea rows={4} value={body} onChange={(e) => setBody(e.target.value)} {...f} />}</Field>
              <Field label="Attachments" hint={`Up to ${MAX_FILES} files: PDF, JPEG, PNG or WebP.`} error={files.length > MAX_FILES ? `Attach at most ${MAX_FILES} files.` : undefined}>
                {(f) => <input key={fileKey} type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setFiles([...e.target.files])} className="block text-small" {...f} />}
              </Field>
              <div className="flex flex-wrap items-center gap-4">
                <Checkbox label="Internal note" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
                {!internal && <Checkbox label="Mark resolved" checked={resolve} onChange={(e) => setResolve(e.target.checked)} />}
                <Button disabled={body.trim().length < 2 || files.length > MAX_FILES} loading={send.isPending} onClick={() => send.mutate()}>{internal ? 'Add note' : 'Send reply'}</Button>
              </div>
              {!internal && <p className="text-caption text-brown-muted">The customer sees the reply in their account and gets it by e-mail ({t.requester.email}), if e-mail delivery is switched on. Check Notifications for its delivery.</p>}
            </div>
          ) : <p className="mt-4 text-small text-brown-muted">This ticket is closed. Change its status to reopen it.</p>}
        </Section>
        <div className="space-y-5">
          <Section title="Handling">
            <div className="space-y-3">
              <Field label="Status">{(f) => <Select value={t.status} onChange={(e) => update.mutate({ status: e.target.value })} {...f}>{['OPEN', 'PENDING_INTERNAL', 'PENDING_CUSTOMER', 'RESOLVED', 'CLOSED'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select>}</Field>
              <Field label="Priority">{(f) => <Select value={t.priority} onChange={(e) => update.mutate({ priority: e.target.value })} {...f}>{['URGENT', 'HIGH', 'NORMAL', 'LOW'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select>}</Field>
              <Field label="Topic">{(f) => <Select value={t.category} onChange={(e) => update.mutate({ category: e.target.value })} {...f}>{CATEGORIES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select>}</Field>
              <Field label="Owner">{(f) => <Assignee forWhat="support" value={t.assignedTo?.id} onChange={(v) => update.mutate({ assignedTo: v })} id={f.id} />}</Field>
            </div>
          </Section>
          <Section title="Customer">
            <DetailList items={[['Name', t.requester.userId ? <Link key="c" to={`/customers/${t.requester.userId}`} className="text-pink underline">{t.requester.name}</Link> : t.requester.name], ['E-mail', t.requester.email], ['Mobile', t.requester.phone],
              ['Order', t.orderId && <Link key="o" to={`/orders/${t.orderId}`} className="text-pink underline">{t.orderNumber}</Link>], ['First response', formatDateTime(t.firstResponseAt)], ['Resolved', formatDateTime(t.resolvedAt)]]} />
          </Section>
        </div>
      </div>
    </>
  );
}
