import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Calculator, Plus, Undo2 } from 'lucide-react';
import { useCan } from '../../auth/authStore.js';
import { Button, Field, Input, Select, Textarea } from '../../components/ui/controls.jsx';
import { DataTable, FilterBar, FilterSelect, SearchInput, Section } from '../../components/ui/data.jsx';
import { ConfirmDialog, ErrorState, Modal, TableSkeleton } from '../../components/ui/feedback.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAction, useAdminGet, useAdminList } from '../../hooks/useList.js';
import { errorText, fieldErrors, request } from '../../lib/api.js';
import { formatDate, formatDateTime, money, toPaise } from '../../lib/format.js';
import { ADJUSTMENT_KIND, ENTRY_TYPE } from './labels.js';

const orderLink = (id, n) => (id ? <Link to={`/orders/${id}`} className="text-pink underline underline-offset-4">{n}</Link> : null);
const signed = (m) => (m < 0 ? `− ${money(-m)}` : money(m));
const invalidate = ['ledger', 'balances', 'finance-overview', 'refunds-not-charged', 'settlement-periods'];

function AdjustmentDialog({ refund, onClose }) {
  const sellers = useAdminList('sellers-approved', '/admin/sellers', { applicationStatus: 'APPROVED', pageSize: 100 });
  const [v, setV] = useState({ sellerId: '', direction: refund ? 'DEBIT' : 'CREDIT', amount: refund ? String(refund.notChargedMinor / 100) : '', kind: refund ? 'REFUND_RECOVERY' : 'CORRECTION', reason: refund ? `Order ${refund.orderNumber}: refund not charged to any item` : '' });
  const set = (k) => (e) => setV((s) => ({ ...s, [k]: e.target.value }));
  const save = useAction((body) => request('/admin/finance/adjustments', { method: 'POST', body }), {
    success: 'Adjustment recorded. It goes into the seller’s next settlement.', invalidate, onSuccess: onClose,
  });
  const errors = fieldErrors(save.error);
  const paise = toPaise(v.amount);
  const submit = () => save.mutate({
    sellerId: v.sellerId, amountMinor: (v.direction === 'DEBIT' ? -1 : 1) * (paise ?? 0), kind: v.kind, reason: v.reason.trim(),
    ...(refund ? { orderId: refund.orderId, refundId: refund.refundId } : {}),
  });
  return (
    <Modal open onClose={onClose} title={refund ? `Charge refund on ${refund.orderNumber}` : 'Record an adjustment'}
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button disabled={!v.sellerId || !paise || v.reason.trim().length < 10} loading={save.isPending} onClick={submit}>Record adjustment</Button></div>}>
      <p className="mb-4 rounded-md bg-gold-50 p-3 text-small">Adjustments never change past entries: each is a new ledger line with your name and reason, shown to the seller. A mistake is corrected by reversing it.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field className="sm:col-span-2" label="Seller" required error={errors.sellerId} hint={refund?.sellers ? `Sellers on this order: ${refund.sellers}` : undefined}>
          {(f) => <Select value={v.sellerId} onChange={set('sellerId')} {...f}><option value="">Choose…</option>{(sellers.data?.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.displayName}</option>)}</Select>}
        </Field>
        <Field label="Direction">{(f) => <Select value={v.direction} onChange={set('direction')} {...f}><option value="CREDIT">Pay the seller more</option><option value="DEBIT">Deduct from the seller</option></Select>}</Field>
        <Field label="Amount (₹)" required error={errors.amountMinor}>{(f) => <Input inputMode="decimal" value={v.amount} onChange={set('amount')} {...f} />}</Field>
        <Field label="Kind">{(f) => <Select value={v.kind} onChange={set('kind')} {...f}>{Object.entries(ADJUSTMENT_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}</Field>
        <Field className="sm:col-span-2" label="Reason" required error={errors.reason} hint="At least 10 characters. The seller sees it.">{(f) => <Textarea rows={3} value={v.reason} onChange={set('reason')} maxLength={500} {...f} />}</Field>
      </div>
      {save.error && !Object.keys(errors).length && <p role="alert" className="mt-3 text-small text-pink-600">{errorText(save.error)}</p>}
    </Modal>
  );
}

function RefundsNotCharged({ onCharge }) {
  const can = useCan();
  const query = useAdminGet('refunds-not-charged', '/admin/finance/refunds-not-charged');
  if (query.isPending) return <TableSkeleton rows={2} />;
  if (query.isError) return <ErrorState description={errorText(query.error)} onRetry={() => query.refetch()} />;
  if (!query.data.length) return <p className="text-small text-brown-muted">Every refund on a delivered order is charged to a seller.</p>;
  return (
    <table className="table-base">
      <caption className="sr-only">Refunds not charged to a seller</caption>
      <thead><tr><th scope="col">Order</th><th scope="col">Refunded</th><th scope="col">Not charged</th><th scope="col">Sellers</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead>
      <tbody>{query.data.map((r) => (
        <tr key={r.refundId}><th scope="row" className="font-normal">{orderLink(r.orderId, r.orderNumber)}<span className="block text-caption text-brown-muted">{formatDate(r.completedAt)}{r.reason ? ` · ${r.reason}` : ''}</span></th>
          <td>{money(r.amountMinor)}</td><td>{money(r.notChargedMinor)}</td><td>{r.sellers}</td>
          <td>{can('settlements.adjust') && <Button size="sm" variant="neutral" onClick={() => onCharge(r)}>Charge a seller</Button>}</td></tr>
      ))}</tbody>
    </table>
  );
}

function Balances() {
  const query = useAdminGet('balances', '/admin/finance/balances');
  if (query.isPending) return <TableSkeleton rows={3} />;
  if (query.isError) return <ErrorState description={errorText(query.error)} onRetry={() => query.refetch()} />;
  if (!query.data.length) return <p className="text-small text-brown-muted">No seller has ledger entries yet.</p>;
  return (
    <table className="table-base">
      <caption className="sr-only">What each seller is owed</caption>
      <thead><tr><th scope="col">Seller</th><th scope="col">In returns window</th><th scope="col">Ready to settle</th><th scope="col">In a settlement</th><th scope="col">Paid</th><th scope="col">Platform earned</th></tr></thead>
      <tbody>{query.data.map((b) => (
        <tr key={b.sellerId}><th scope="row" className="font-normal">{b.seller}</th><td>{signed(b.inHoldMinor)}</td><td>{signed(b.readyMinor)}</td><td>{signed(b.inSettlementMinor)}</td><td>{money(b.settledMinor)}</td><td>{signed(b.platformEarningMinor)}</td></tr>
      ))}</tbody>
    </table>
  );
}

export default function Ledger({ f, set }) {
  const can = useCan();
  const entries = useAdminList('ledger', '/admin/finance/ledger', { q: f.q, status: f.status, type: f.type, page: f.page, pageSize: 25 });
  const [adjusting, setAdjusting] = useState(null);
  const [reversing, setReversing] = useState(null);
  const post = useAction(() => request('/admin/finance/ledger/post', { method: 'POST' }), {
    success: (r) => {
      const made = r.created.earnings + r.created.shipping + r.created.refunds;
      return [`${made} new ledger line${made === 1 ? '' : 's'}, ${r.madeEligible} now ready to settle.`,
        r.unpriced ? `${r.unpriced} delivered item${r.unpriced === 1 ? ' has' : 's have'} no approved commission rule.` : '',
        r.refundsNotCharged ? `${r.refundsNotCharged} refund${r.refundsNotCharged === 1 ? ' is' : 's are'} not charged to any seller.` : ''].filter(Boolean).join(' ');
    },
    invalidate,
  });
  const reverse = useAction(({ id, reason }) => request(`/admin/finance/adjustments/${id}/reverse`, { method: 'POST', body: { reason } }), {
    success: 'Adjustment reversed.', invalidate, onSuccess: () => setReversing(null),
  });
  return (
    <div className="space-y-5">
      <Section title="Seller balances" actions={can('commissions.manage') && <Button size="sm" leftIcon={Calculator} loading={post.isPending} onClick={() => post.mutate()}>Update ledger now</Button>}>
        <p className="mb-3 text-small text-brown-muted">The ledger updates every hour: delivered items earn the seller their price minus commission, delivery charges pass through, refunds are deducted in proportion. Lines become ready to settle after the returns window.</p>
        <Balances />
      </Section>
      <Section title="Refunds not charged to a seller">
        <p className="mb-3 text-small text-brown-muted">Refunds of a whole order (not of an item), or beyond an item’s price, are not split between sellers automatically. Decide who bears each one.</p>
        <RefundsNotCharged onCharge={(r) => setAdjusting({ refund: r })} />
      </Section>
      <Section title="Ledger entries" actions={can('settlements.adjust') && <Button size="sm" leftIcon={Plus} onClick={() => setAdjusting({})}>Record adjustment</Button>}>
        <FilterBar>
          <SearchInput label="Search by order, item, seller or reason" value={f.q} onChange={(v) => set('q', v)} />
          <FilterSelect label="Type" value={f.type} onChange={(v) => set('type', v)} options={[['', 'All'], ...Object.entries(ENTRY_TYPE)]} />
          <FilterSelect label="Status" value={f.status} onChange={(v) => set('status', v)} options={[['', 'All'], ['PENDING', 'In returns window'], ['ELIGIBLE', 'Ready to settle'], ['SETTLED', 'Paid'], ['VOID', 'Void (before this phase)']]} />
        </FilterBar>
        <DataTable caption="Ledger entries" query={entries} onPage={(p) => set('page', p)} emptyTitle="No ledger entries"
          columns={[
            { key: 'd', header: 'Date', render: (e) => formatDateTime(e.createdAt) },
            { key: 'w', header: 'Entry', render: (e) => (
              <>{ENTRY_TYPE[e.type] ?? e.type}{e.adjustmentKind ? ` · ${ADJUSTMENT_KIND[e.adjustmentKind]}` : ''}
                <span className="block text-caption text-brown-muted">{e.item ? `${e.quantity} × ${e.item}` : e.reason}{e.createdBy ? ` · by ${e.createdBy}` : ''}</span>
                {e.orderNumber && <span className="block text-caption">{orderLink(e.orderId, e.orderNumber)}</span>}</>
            ) },
            { key: 's', header: 'Seller', render: (e) => e.seller },
            { key: 'g', header: 'Gross', render: (e) => signed(e.grossMinor - e.discountMinor) },
            { key: 'c', header: 'Commission', render: (e) => <>{signed(e.commissionMinor)}{e.rule && <span className="block text-caption text-brown-muted">{e.rule.name}</span>}</> },
            { key: 'n', header: 'Seller gets', render: (e) => signed(e.netMinor) },
            { key: 'st', header: 'Status', render: (e) => (
              <><StatusBadge status={e.status} />
                {e.status === 'PENDING' && <span className="block text-caption text-brown-muted">from {formatDate(e.eligibleAt)}</span>}
                {e.settlementNumber && <Link to={`/finance/settlements/${e.settlementId}`} className="block text-caption text-pink underline">{e.settlementNumber}</Link>}</>
            ) },
            { key: 'a', header: <span className="sr-only">Actions</span>, render: (e) => (e.type === 'ADJUSTMENT' && !e.reversedBy && can('settlements.adjust')
              ? <Button size="sm" variant="ghost" leftIcon={Undo2} onClick={() => setReversing(e)}>Reverse</Button>
              : e.type === 'ADJUSTMENT' && e.reversedBy ? <span className="text-caption text-brown-muted">Reversed</span> : null) },
          ]} />
      </Section>
      {adjusting && <AdjustmentDialog refund={adjusting.refund} onClose={() => setAdjusting(null)} />}
      <ConfirmDialog open={Boolean(reversing)} title="Reverse this adjustment?" message={reversing && `A new line of ${signed(-reversing.netMinor)} cancels it. The original stays in the ledger.`}
        reasonLabel="Reason" confirmLabel="Reverse" tone="danger" loading={reverse.isPending}
        onConfirm={(reason) => reverse.mutate({ id: reversing.id, reason })} onCancel={() => setReversing(null)} />
      {reverse.error && <p role="alert" className="text-small text-pink-600">{errorText(reverse.error)}</p>}
    </div>
  );
}
