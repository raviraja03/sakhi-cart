import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button, Field, Input, Select, Textarea } from '../../components/ui/controls.jsx';
import { DetailList, PageHeader, Section } from '../../components/ui/data.jsx';
import { ErrorState, Skeleton } from '../../components/ui/feedback.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAction, useAdminGet } from '../../hooks/useList.js';
import { errorText, request } from '../../lib/api.js';
import { count, formatDate, formatDateTime, label } from '../../lib/format.js';
import Assignee from './Assignee.jsx';
import Quotations from './Quotations.jsx';

const STATUSES = ['NEW', 'IN_PROGRESS', 'QUOTED', 'WON', 'LOST', 'CLOSED', 'SPAM'];
const local = (iso) => (iso ? new Date(new Date(iso).getTime() + 5.5 * 3_600_000).toISOString().slice(0, 16) : '');

export default function EnquiryPage() {
  const { id } = useParams();
  const query = useAdminGet(['enquiry', id], `/admin/enquiries/${id}`);
  const [note, setNote] = useState('');
  const [followUp, setFollowUp] = useState(null);
  const invalidate = [['enquiry', id], 'enquiries', 'dashboard'];
  const update = useAction((body) => request(`/admin/enquiries/${id}`, { method: 'PATCH', body }), { success: 'Saved.', invalidate });
  const addNote = useAction((kind) => request(`/admin/enquiries/${id}/notes`, { method: 'POST', body: { body: note.trim(), kind } }), { success: (_r, k) => (k === 'CONTACT' ? 'Contact recorded.' : 'Note added.'), invalidate, onSuccess: () => setNote('') });
  if (query.isPending) return <Skeleton className="h-64 rounded-lg" />;
  if (query.isError) return <ErrorState title="We could not load this enquiry" description={errorText(query.error)} onRetry={() => query.refetch()} />;
  const e = query.data;
  const followValue = followUp ?? local(e.followUpAt);
  return (
    <>
      <p className="mb-3 text-small"><Link to="/enquiries" className="text-pink underline underline-offset-4">← Enquiries</Link></p>
      <PageHeader title={e.company ?? e.name} description={`${e.reference} · received ${formatDateTime(e.createdAt)}`}><div className="mt-2"><StatusBadge status={e.status} /></div></PageHeader>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <Section title="Enquiry">
            <DetailList items={[['Contact', e.name], ['E-mail', <a key="e" href={`mailto:${e.email}`} className="text-pink underline">{e.email}</a>], ['Mobile', e.phone && <a key="p" href={`tel:${e.phone}`} className="text-pink underline">{e.phone}</a>],
              ['Interested in', e.productInterest], ['Quantity', e.quantity && count(e.quantity)], ['Budget', e.budgetRange], ['Needed by', formatDate(e.requiredBy)], ['Deliver to', e.deliveryLocation], ['Customisation', e.customisation], ['Message', e.message]]} />
          </Section>
          <Quotations enquiry={e} />
          <Section title="Timeline">
            <Field label="Add to the timeline">{(f) => <Textarea rows={3} value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="What happened or what was agreed" {...f} />}</Field>
            <div className="mt-2 flex gap-2">
              <Button size="sm" disabled={note.trim().length < 2} loading={addNote.isPending && addNote.variables === 'CONTACT'} onClick={() => addNote.mutate('CONTACT')}>Record contact with customer</Button>
              <Button size="sm" variant="neutral" disabled={note.trim().length < 2} loading={addNote.isPending && addNote.variables === 'NOTE'} onClick={() => addNote.mutate('NOTE')}>Internal note</Button>
            </div>
            <ol className="mt-4 space-y-3 text-small">{e.notes.map((n) => <li key={n.id} className="border-l-2 border-line pl-3"><p className="text-caption font-medium uppercase tracking-wide text-brown-muted">{label(n.kind)}</p><p className="whitespace-pre-line">{n.body}</p><p className="text-caption text-brown-muted">{n.author} · {formatDateTime(n.at)}</p></li>)}</ol>
          </Section>
        </div>
        <Section title="Handling">
          <div className="space-y-4">
            <Field label="Status">{(f) => <Select value={e.status} onChange={(ev) => update.mutate({ status: ev.target.value })} {...f}>{STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select>}</Field>
            <Field label="Owner">{(f) => <Assignee forWhat="enquiries" value={e.assignedTo?.id} onChange={(v) => update.mutate({ assignedTo: v })} id={f.id} />}</Field>
            <Field label="Follow up on" hint="India time">{(f) => <Input type="datetime-local" value={followValue} onChange={(ev) => setFollowUp(ev.target.value)} {...f} />}</Field>
            <div className="flex gap-2">
              <Button size="sm" disabled={followValue === local(e.followUpAt)} onClick={() => update.mutate({ followUpAt: followValue ? new Date(`${followValue}:00+05:30`).toISOString() : null }, { onSuccess: () => setFollowUp(null) })}>Save follow-up</Button>
              {e.followUpAt && <Button size="sm" variant="ghost" onClick={() => update.mutate({ followUpAt: null }, { onSuccess: () => setFollowUp(null) })}>Clear</Button>}
            </div>
            <DetailList items={[['Last contacted', formatDateTime(e.lastContactedAt)]]} />
          </div>
        </Section>
      </div>
    </>
  );
}
