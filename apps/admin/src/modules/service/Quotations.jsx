import { useState } from 'react';
import { Button, Field, Input, Textarea } from '../../components/ui/controls.jsx';
import { DetailList, Section } from '../../components/ui/data.jsx';
import { ConfirmDialog, Modal } from '../../components/ui/feedback.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAction } from '../../hooks/useList.js';
import { fieldErrors, request } from '../../lib/api.js';
import { formatDate, formatDateTime, money, toPaise } from '../../lib/format.js';

/**
 * Quotations for a corporate enquiry. The team prepares the quotation document and e-mails it; this records its amount,
 * validity and terms, and its outcome. One quotation is open at a time: to revise, withdraw it and draft a new version.
 */

const todayIst = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const inDays = (n) => new Date(Date.now() + 5.5 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);

function QuotationForm({ enquiryId, quotation, onClose, invalidate }) {
  const [v, setV] = useState({
    amount: quotation ? String(quotation.amountMinor / 100) : '', validUntil: quotation?.validUntil ?? inDays(14), summary: quotation?.summary ?? '', terms: quotation?.terms ?? '',
  });
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  const amountMinor = toPaise(v.amount);
  const save = useAction(() => {
    const body = { amountMinor, validUntil: v.validUntil, summary: v.summary.trim(), terms: v.terms.trim() || null };
    return quotation ? request(`/admin/quotations/${quotation.id}`, { method: 'PATCH', body }) : request(`/admin/enquiries/${enquiryId}/quotations`, { method: 'POST', body });
  }, { success: quotation ? 'Quotation updated.' : 'Quotation drafted.', invalidate, onSuccess: onClose });
  const errors = fieldErrors(save.error);
  const ready = amountMinor >= 100 && v.validUntil >= todayIst() && v.summary.trim().length >= 5;
  return (
    <Modal open onClose={onClose} title={quotation ? `Edit ${quotation.number}` : 'Draft a quotation'}
      footer={<><Button variant="neutral" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!ready} onClick={() => save.mutate()}>Save draft</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Amount (₹, including GST)" required error={errors.amountMinor}>{(f) => <Input inputMode="decimal" value={v.amount} onChange={set('amount')} {...f} />}</Field>
        <Field label="Valid until" required error={errors.validUntil}>{(f) => <Input type="date" min={todayIst()} value={v.validUntil} onChange={set('validUntil')} {...f} />}</Field>
        <Field label="What is quoted" required className="sm:col-span-2" error={errors.summary} hint="Products, quantity, customisation, delivery.">{(f) => <Textarea rows={3} value={v.summary} onChange={set('summary')} {...f} />}</Field>
        <Field label="Terms" className="sm:col-span-2" error={errors.terms} hint="Payment, delivery and cancellation terms, if any.">{(f) => <Textarea rows={3} value={v.terms} onChange={set('terms')} {...f} />}</Field>
      </div>
    </Modal>
  );
}

const ACTIONS = {
  send: { label: 'Mark as sent', title: 'Mark this quotation as sent?', message: 'Do this after e-mailing the quotation to the customer. The enquiry becomes Quoted.' },
  accept: { label: 'Accepted', title: 'Record acceptance?', message: 'The enquiry is marked Won.' },
  decline: { label: 'Declined', title: 'Record that the customer declined?', reason: 'Their reason' },
  withdraw: { label: 'Withdraw', title: 'Withdraw this quotation?', message: 'Withdraw it to prepare a revised version.', tone: 'danger' },
};
const ALLOWED = { DRAFT: ['send', 'withdraw'], SENT: ['accept', 'decline', 'withdraw'] };

export default function Quotations({ enquiry }) {
  const [editing, setEditing] = useState(null);
  const [acting, setActing] = useState(null); // { quotation, action }
  const invalidate = [['enquiry', enquiry.id], 'enquiries'];
  const act = useAction(({ quotation, action, note }) => request(`/admin/quotations/${quotation.id}/${action}`, { method: 'POST', body: note ? { note } : {} }), {
    success: (_r, { action }) => ({ send: 'Marked as sent.', accept: 'Acceptance recorded.', decline: 'Decline recorded.', withdraw: 'Quotation withdrawn.' }[action]), invalidate, onSuccess: () => setActing(null),
  });
  const list = enquiry.quotations ?? [];
  const open = list.find((q) => q.status === 'DRAFT' || q.status === 'SENT');
  const closed = ['WON', 'LOST', 'CLOSED', 'SPAM'].includes(enquiry.status);
  const a = acting && ACTIONS[acting.action];
  return (
    <Section title="Quotations" actions={!open && !closed && <Button size="sm" onClick={() => setEditing({})}>Draft a quotation</Button>}>
      {list.length === 0 ? <p className="text-small text-brown-muted">No quotation yet.</p> : (
        <ol className="space-y-3">
          {list.map((q) => (
            <li key={q.id} className="rounded-lg border border-line p-3 text-small">
              <p className="flex flex-wrap items-center gap-2"><strong className="text-brown">{q.number}</strong> <span className="text-brown-muted">version {q.version}</span> <StatusBadge status={q.expired ? 'EXPIRED' : q.status} /></p>
              <DetailList className="mt-2" items={[['Amount', money(q.amountMinor)], ['Valid until', formatDate(q.validUntil)], ['Quoted', q.summary], ['Terms', q.terms], ['Sent', q.sentAt && formatDateTime(q.sentAt)], ['Decided', q.decidedAt && formatDateTime(q.decidedAt)], ['Note', q.decisionNote], ['Prepared by', q.createdBy]]} />
              {ALLOWED[q.status] && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {q.status === 'DRAFT' && <Button size="sm" variant="neutral" onClick={() => setEditing(q)}>Edit</Button>}
                  {ALLOWED[q.status].map((action) => (
                    <Button key={action} size="sm" variant={action === 'withdraw' ? 'ghost' : action === 'send' || action === 'accept' ? 'primary' : 'neutral'} onClick={() => setActing({ quotation: q, action })}>{ACTIONS[action].label}</Button>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {editing && <QuotationForm enquiryId={enquiry.id} quotation={editing.id ? editing : null} invalidate={invalidate} onClose={() => setEditing(null)} />}
      {acting && (
        <ConfirmDialog open title={a.title} message={a.message} confirmLabel={a.label} tone={a.tone} reasonLabel={a.reason} minReason={3} loading={act.isPending}
          onConfirm={(note) => act.mutate({ ...acting, note })} onCancel={() => setActing(null)} />
      )}
    </Section>
  );
}
