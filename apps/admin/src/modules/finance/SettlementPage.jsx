import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Download } from 'lucide-react';
import { useAuth, useCan } from '../../auth/authStore.js';
import { Button, Field, Input } from '../../components/ui/controls.jsx';
import { DetailList, PageHeader, Section } from '../../components/ui/data.jsx';
import { ConfirmDialog, ErrorState, Modal, Skeleton } from '../../components/ui/feedback.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAction, useAdminGet } from '../../hooks/useList.js';
import { download, errorText, fieldErrors, request, saveFile } from '../../lib/api.js';
import { formatDate, formatDateTime, label, money } from '../../lib/format.js';
import { ADJUSTMENT_KIND } from './labels.js';

const signed = (m) => (m < 0 ? `− ${money(-m)}` : money(m));
const newKey = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');
const HISTORY = {
  'settlement.approve': 'Approved', 'settlement.reject': 'Rejected', 'settlement.cancel': 'Cancelled', 'settlement.statement_export': 'Statement downloaded',
  'payout.initiate': 'Payout started', 'payout.complete': 'Payout completed', 'payout.fail': 'Payout failed', 'payout.reconcile': 'Matched to bank statement',
};

function Lines({ title, lines, empty, render }) {
  if (!lines.length) return empty ? <Section title={title}><p className="text-small text-brown-muted">{empty}</p></Section> : null;
  return (
    <Section title={`${title} (${lines.length})`}>
      <table className="table-base">
        <caption className="sr-only">{title}</caption>
        <thead><tr><th scope="col">Line</th><th scope="col">Order</th><th scope="col">Amount</th><th scope="col">Commission</th><th scope="col">Seller gets</th></tr></thead>
        <tbody>{lines.map((l) => (
          <tr key={l.id} className={l.lineActive === false ? 'opacity-60' : undefined}>
            <th scope="row" className="font-normal">{render(l)}<span className="block text-caption text-brown-muted">{formatDate(l.earnedAt ?? l.createdAt)}</span></th>
            <td>{l.orderId ? <Link to={`/orders/${l.orderId}`} className="text-pink underline">{l.orderNumber}</Link> : '—'}</td>
            <td>{signed(l.grossMinor - l.discountMinor + l.adjustmentMinor)}{l.discountMinor !== 0 && <span className="block text-caption text-brown-muted">seller discount {signed(-l.discountMinor)}</span>}</td>
            <td>{l.commissionMinor ? signed(l.commissionMinor) : '—'}{l.rule && <span className="block text-caption text-brown-muted">{l.rule.name} · {l.rule.rateBps / 100}%</span>}</td>
            <td>{signed(l.netMinor)}</td>
          </tr>
        ))}</tbody>
      </table>
    </Section>
  );
}

export default function SettlementPage() {
  const { id } = useParams();
  const can = useCan();
  const me = useAuth((s) => s.user?.id);
  const query = useAdminGet(['settlement', id], `/admin/finance/settlements/${id}`);
  const [dialog, setDialog] = useState(null);
  const [utr, setUtr] = useState('');
  const [key, setKey] = useState(newKey);
  const invalidate = [['settlement', id], 'settlements', 'settlement-periods', 'payouts', 'payout-exceptions', 'ledger', 'balances', 'finance-overview'];
  const done = () => { setDialog(null); setUtr(''); setKey(newKey()); };
  const act = useAction(({ path, body, idempotent }) => request(path, { method: 'POST', body: body ?? {}, headers: idempotent ? { 'Idempotency-Key': key } : undefined }), {
    success: (_r, { message }) => message, invalidate, onSuccess: done,
  });
  const exportCsv = useAction(async () => saveFile(await download(`/admin/finance/settlements/${id}/statement`)));
  if (query.isPending) return <Skeleton className="h-64 rounded-lg" />;
  if (query.isError) return <ErrorState title="We could not load this settlement" description={errorText(query.error)} onRetry={() => query.refetch()} />;
  const s = query.data;
  const mine = s.createdById === me;
  const live = s.payouts.find((p) => ['INITIATED', 'PROCESSING'].includes(p.status));
  const errors = fieldErrors(act.error);
  const base = `/admin/finance/settlements/${id}`;
  const run = (path, message, extra = {}) => act.mutate({ path, message, ...extra });
  const bankOk = s.bank?.verificationStatus === 'VERIFIED';
  const payable = ['APPROVED', 'FAILED'].includes(s.status) && can('settlements.mark_paid');
  return (
    <>
      <p className="mb-3 text-small"><Link to="/finance?tab=settlements" className="text-pink underline underline-offset-4">← Settlements</Link></p>
      <PageHeader title={`Settlement ${s.settlementNumber}`} description={`${s.seller} · ${formatDate(s.periodStart)} to ${formatDate(s.periodEnd)}`}
        actions={<>
          <Button variant="neutral" leftIcon={Download} loading={exportCsv.isPending} onClick={() => exportCsv.mutate()}>Statement (CSV)</Button>
          {['DRAFT', 'PENDING_APPROVAL'].includes(s.status) && can('settlements.approve') && <>
            <Button variant="green" disabled={mine} title={mine ? 'Someone else must approve a settlement you generated.' : undefined} loading={act.isPending && act.variables?.path.endsWith('approve')} onClick={() => run(`${base}/approve`, 'Settlement approved. It can now be paid.')}>Approve</Button>
            <Button variant="ghost" onClick={() => setDialog('reject')}>Reject</Button>
          </>}
          {payable && <Button disabled={!bankOk} title={bankOk ? undefined : 'The seller’s bank account must be verified first.'} onClick={() => setDialog('initiate')}>{s.status === 'FAILED' ? 'Send payout again' : 'Start payout'}</Button>}
          {payable && <Button variant="neutral" disabled={!bankOk} onClick={() => setDialog('manual')}>Record a transfer already made</Button>}
          {live && can('settlements.mark_paid') && <>
            <Button variant="green" onClick={() => setDialog('complete')}>Confirm paid</Button>
            <Button variant="ghost" onClick={() => setDialog('fail')}>Mark failed</Button>
          </>}
          {['APPROVED', 'FAILED'].includes(s.status) && can('settlements.approve') && <Button variant="ghost" onClick={() => setDialog('cancel')}>Cancel</Button>}
        </>}>
        <div className="mt-2 flex flex-wrap items-center gap-3"><StatusBadge status={s.status} />{mine && ['DRAFT', 'PENDING_APPROVAL'].includes(s.status) && <span className="text-small text-brown-muted">You generated this settlement, so someone else must approve it.</span>}</div>
      </PageHeader>
      {act.error && !dialog && <p role="alert" className="mb-4 text-small text-pink-600">{errorText(act.error)}</p>}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <Lines title="Sales" lines={s.sections.sales} empty="No sales in this settlement." render={(l) => `${l.quantity} × ${l.item}`} />
          <Lines title="Delivery charges" lines={s.sections.shipping} render={() => 'Delivery charge'} />
          <Lines title="Refunds deducted" lines={s.sections.refunds} render={(l) => `Refund · ${l.item ?? 'order'}`} />
          <Lines title="Adjustments" lines={s.sections.adjustments} render={(l) => <>{l.type === 'REVERSAL' ? 'Reversal' : ADJUSTMENT_KIND[l.adjustmentKind] ?? 'Adjustment'}: {l.reason}{l.createdBy && <span className="block text-caption text-brown-muted">by {l.createdBy}</span>}</>} />
          {['REJECTED', 'CANCELLED'].includes(s.status) && <p className="text-small text-brown-muted">This settlement was {s.status === 'REJECTED' ? 'rejected' : 'cancelled'}: its lines were released and go into the seller’s next settlement.</p>}
        </div>
        <div className="space-y-5">
          <Section title="Statement">
            <DetailList items={[
              ['Gross sales', money(s.grossMinor)], ['Seller-funded discounts', `− ${money(s.discountMinor)}`], ['Commission', `− ${money(s.commissionMinor)}`],
              ['Refunds', s.refundMinor ? `− ${money(s.refundMinor)}` : null], ['Adjustments', s.adjustmentMinor ? signed(s.adjustmentMinor) : null],
              ['To pay', <strong key="n">{money(s.netMinor)}</strong>], ['Platform earns', signed(s.platformEarningMinor)], ['Lines', s.entryCount],
            ]} />
          </Section>
          <Section title="Decisions">
            <DetailList items={[
              ['Generated', `${s.createdBy ?? 'System'} · ${formatDateTime(s.createdAt)}`], ['Approved', s.approvedBy && `${s.approvedBy} · ${formatDateTime(s.approvedAt)}`],
              ['Rejected', s.rejectedBy && `${s.rejectedBy} · ${formatDateTime(s.rejectedAt)} · ${s.rejectionReason}`], ['Cancelled', s.cancelledBy && `${s.cancelledBy} · ${formatDateTime(s.cancelledAt)}`],
              ['Paid', s.paidAt && `${formatDateTime(s.paidAt)} · UTR ${s.payoutReference}`], ['Note', s.note],
              ['Terms', s.terms && `${label(s.terms.cycle)} cycle · ${s.terms.holdDays}-day hold · refunds: commission ${s.terms.refundCommission === 'RETAIN' ? 'kept' : 'given back'}`],
            ]} />
          </Section>
          <Section title="Seller bank account">
            {s.bank ? <DetailList items={[['Bank', s.bank.bankName], ['Account holder', s.bank.accountHolderName], ['Account', `•••• ${s.bank.accountLast4}`], ['IFSC', s.bank.ifsc], ['Verification', label(s.bank.verificationStatus)]]} />
              : <p className="text-small text-brown-muted">No bank account on file. The seller must add one before they can be paid.</p>}
          </Section>
          <Section title="Payouts">
            {s.payouts.length === 0 ? <p className="text-small text-brown-muted">No payout yet.</p> : (
              <ol className="space-y-3 text-small">{s.payouts.map((p) => (
                <li key={p.id} className="border-b border-line pb-2">
                  <div className="flex items-center justify-between gap-2"><span>Attempt {p.attempt} · {money(p.amountMinor)}</span><StatusBadge status={p.status} /></div>
                  <p className="text-caption text-brown-muted">Reference {p.reference ?? '—'}{p.utr ? ` · UTR ${p.utr}` : ''}{p.bank ? ` · to ${p.bank.bankName} •••• ${p.bank.accountLast4}` : ''}</p>
                  <p className="text-caption text-brown-muted">Started by {p.initiatedBy ?? '—'} {formatDateTime(p.initiatedAt)}{p.completedAt ? ` · confirmed by ${p.completedBy ?? '—'} ${formatDateTime(p.completedAt)}` : ''}</p>
                  {p.failureReason && <p className="text-caption text-pink-600">Failed: {p.failureReason}</p>}
                  {p.reconciledAt && <p className="text-caption text-green-700">Matched to {p.reconciliationRef} by {p.reconciledBy}</p>}
                </li>
              ))}</ol>
            )}
          </Section>
          {s.history.length > 0 && (
            <Section title="History">
              <ol className="space-y-1 text-small">{s.history.map((h, i) => <li key={i}><strong>{HISTORY[h.action] ?? label(h.action)}</strong> · {h.by ?? 'System'} · {formatDateTime(h.at)}{h.detail?.note ? ` — ${h.detail.note}` : h.detail?.reason ? ` — ${h.detail.reason}` : ''}</li>)}</ol>
            </Section>
          )}
        </div>
      </div>

      <Modal open={dialog === 'initiate'} onClose={() => setDialog(null)} size="sm" title="Start the payout"
        footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setDialog(null)}>Cancel</Button><Button loading={act.isPending} onClick={() => run(`${base}/payout`, 'Payout started. Confirm it with the UTR once the bank has made the transfer.', { idempotent: true })}>Start payout</Button></div>}>
        <p className="text-small">Pay <strong>{money(s.netMinor)}</strong> to {s.bank?.bankName} •••• {s.bank?.accountLast4}.</p>
        <p className="mt-2 text-small text-brown-muted">No payout provider is approved yet, so this is a manual transfer: make it from the bank, then confirm it here with the UTR. The settlement is locked while the payout is in progress, so it cannot be paid twice.</p>
        {act.error && <p role="alert" className="mt-2 text-small text-pink-600">{errorText(act.error)}</p>}
      </Modal>
      <Modal open={dialog === 'complete' || dialog === 'manual'} onClose={() => setDialog(null)} size="sm" title={dialog === 'manual' ? 'Record a transfer already made' : 'Confirm the payout'}
        footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setDialog(null)}>Cancel</Button>
          <Button disabled={utr.trim().length < 6} loading={act.isPending} onClick={() => (dialog === 'manual'
            ? run(`${base}/pay`, 'Payout recorded. The settlement is paid.', { body: { utr: utr.trim() }, idempotent: true })
            : run(`/admin/finance/payouts/${live.id}/complete`, 'Payout confirmed. The settlement is paid.', { body: { utr: utr.trim() } }))}>Mark paid</Button></div>}>
        <p className="mb-3 text-small text-brown-muted">{dialog === 'manual' ? `Only if ${money(s.netMinor)} has already reached the seller’s verified account.` : `Once the bank confirms the transfer of ${money(s.netMinor)}.`} Each UTR can be used once.</p>
        <Field label="UTR (bank transfer reference)" required error={errors.utr}>{(f) => <Input value={utr} onChange={(e) => setUtr(e.target.value)} maxLength={40} autoComplete="off" {...f} />}</Field>
        {act.error && !errors.utr && <p role="alert" className="mt-2 text-small text-pink-600">{errorText(act.error)}</p>}
      </Modal>
      <ConfirmDialog open={dialog === 'reject'} title="Reject this settlement?" message="Its lines are released and go into the seller’s next settlement. The settlement stays as history."
        reasonLabel="Reason" confirmLabel="Reject" tone="danger" loading={act.isPending} onConfirm={(note) => run(`${base}/reject`, 'Settlement rejected.', { body: { note } })} onCancel={() => setDialog(null)} />
      <ConfirmDialog open={dialog === 'cancel'} title="Cancel this settlement?" message="Its lines are released and go into the seller’s next settlement."
        reasonLabel="Reason" confirmLabel="Cancel settlement" tone="danger" loading={act.isPending} onConfirm={(note) => run(`${base}/cancel`, 'Settlement cancelled.', { body: { note } })} onCancel={() => setDialog(null)} />
      <ConfirmDialog open={dialog === 'fail'} title="Mark the payout as failed?" message="For a transfer the bank returned or refused. You can then send it again or cancel the settlement."
        reasonLabel="What happened" confirmLabel="Mark failed" tone="danger" loading={act.isPending} onConfirm={(reason) => run(`/admin/finance/payouts/${live.id}/fail`, 'Payout marked as failed.', { body: { reason } })} onCancel={() => setDialog(null)} />
    </>
  );
}
