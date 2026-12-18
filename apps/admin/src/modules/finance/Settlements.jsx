import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FileUp, Plus } from 'lucide-react';
import { useCan } from '../../auth/authStore.js';
import { Button, Field, Input, Textarea } from '../../components/ui/controls.jsx';
import { DataTable, FilterBar, FilterSelect, SearchInput, Section } from '../../components/ui/data.jsx';
import { ErrorState, Modal, TableSkeleton } from '../../components/ui/feedback.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAction, useAdminGet, useAdminList } from '../../hooks/useList.js';
import { errorText, fieldErrors, request } from '../../lib/api.js';
import { count, formatDate, formatDateTime, label, money } from '../../lib/format.js';
import { parseStatement } from './labels.js';

const settlementLink = (id, n) => <Link to={`/finance/settlements/${id}`} className="font-medium text-pink underline underline-offset-4">{n}</Link>;
const CYCLE = { WEEKLY: 'Weekly (Monday to Sunday)', FORTNIGHTLY: 'Fortnightly (1st–15th, 16th–end)', MONTHLY: 'Monthly' };
const SKIP = { ALREADY_GENERATED: 'Already has a settlement for this period', NOTHING_TO_PAY: 'Nothing to pay (refunds or deductions cover the sales)', BELOW_MINIMUM: 'Below the minimum payout: carried forward' };
const invalidate = ['settlements', 'settlement-periods', 'finance-overview', 'balances', 'ledger'];

function Generate({ periods, onClose }) {
  const [custom, setCustom] = useState(false);
  const [range, setRange] = useState({ periodStart: periods.due.periodStart, periodEnd: periods.due.periodEnd });
  const generate = useAction(() => request('/admin/finance/settlements/generate', { method: 'POST', body: custom ? range : {} }), { invalidate });
  const errors = fieldErrors(generate.error);
  const r = generate.data;
  return (
    <Modal open onClose={onClose} title="Generate settlements"
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>{r ? 'Close' : 'Cancel'}</Button>{!r && <Button loading={generate.isPending} onClick={() => generate.mutate()}>Generate</Button>}</div>}>
      {!r && (
        <>
          <p className="mb-3 text-small text-brown-muted">One settlement per seller, with every ledger line ready to settle by the end of the period. Someone other than you must approve each one before it can be paid. Running it again does not duplicate anything.</p>
          <p className="mb-3 text-small">Period due: <strong>{formatDate(periods.due.periodStart)} – {formatDate(periods.due.periodEnd)}</strong></p>
          <label className="mb-3 flex items-center gap-2 text-small"><input type="checkbox" checked={custom} onChange={(e) => setCustom(e.target.checked)} />Choose other dates</label>
          {custom && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="From" error={errors.periodStart}>{(fp) => <Input type="date" value={range.periodStart} onChange={(e) => setRange((x) => ({ ...x, periodStart: e.target.value }))} {...fp} />}</Field>
              <Field label="To" error={errors.periodEnd}>{(fp) => <Input type="date" value={range.periodEnd} onChange={(e) => setRange((x) => ({ ...x, periodEnd: e.target.value }))} {...fp} />}</Field>
            </div>
          )}
          {generate.error && !Object.keys(errors).length && <p role="alert" className="mt-2 text-small text-pink-600">{errorText(generate.error)}</p>}
        </>
      )}
      {r && (
        <div role="status" className="space-y-3 text-small">
          <p><strong>{r.created ? `${r.created} settlement${r.created > 1 ? 's' : ''} created` : 'No new settlements'}</strong> for {formatDate(r.period.periodStart)} – {formatDate(r.period.periodEnd)}. {r.created ? 'They are waiting for approval.' : ''}</p>
          {r.skipped.length > 0 && (
            <ul className="space-y-1">{r.skipped.map((s) => <li key={s.sellerId}>{s.seller}: {SKIP[s.reason] ?? label(s.reason)} ({money(s.netMinor)})</li>)}</ul>
          )}
        </div>
      )}
    </Modal>
  );
}

function Calendar({ onGenerate }) {
  const can = useCan();
  const query = useAdminGet('settlement-periods', '/admin/finance/settlement-periods');
  if (query.isPending) return <TableSkeleton rows={3} />;
  if (query.isError) return <ErrorState description={errorText(query.error)} onRetry={() => query.refetch()} />;
  const p = query.data;
  return (
    <Section title="Settlement calendar" actions={can('settlements.approve') && <Button size="sm" leftIcon={Plus} onClick={() => onGenerate(p)}>Generate settlements</Button>}>
      <p className="mb-3 text-small text-brown-muted">
        {CYCLE[p.cycle] ?? p.cycle} · lines are ready {p.holdDays} days after delivery · minimum payout {money(p.minimumPayoutMinor)}. These are proposals until the business confirms them (Settings › Marketplace).
      </p>
      <p className="mb-3 text-small">Ready to settle now: <strong>{money(p.ready.netMinor)}</strong> for {count(p.ready.sellers)} seller{p.ready.sellers === 1 ? '' : 's'} · waiting for approval {p.open.toApprove} · to pay {p.open.toPay} · being paid {p.open.processing} · failed {p.open.failed}</p>
      <table className="table-base">
        <caption className="sr-only">Recent settlement periods</caption>
        <thead><tr><th scope="col">Period</th><th scope="col">Settlements</th><th scope="col">Paid</th><th scope="col">Amount</th></tr></thead>
        <tbody>{p.periods.map((x) => (
          <tr key={x.periodStart}><th scope="row" className="font-normal">{formatDate(x.periodStart)} – {formatDate(x.periodEnd)}{x.periodStart === p.due.periodStart && <span className="ml-2 text-caption text-pink-600">due</span>}</th>
            <td>{x.settlements}</td><td>{x.paid}</td><td>{money(x.netMinor)}</td></tr>
        ))}</tbody>
      </table>
    </Section>
  );
}

export function Settlements({ f, set }) {
  const query = useAdminList('settlements', '/admin/finance/settlements', { status: f.status, page: f.page, pageSize: 25 });
  const [generating, setGenerating] = useState(null);
  return (
    <div className="space-y-5">
      <Calendar onGenerate={setGenerating} />
      <Section title="Settlements">
        <FilterBar>
          <FilterSelect label="Status" value={f.status} onChange={(v) => set('status', v)} options={[['', 'All'], ['OPEN', 'Not finished'], ['PENDING_APPROVAL', 'Waiting for approval'], ['APPROVED', 'Approved, to pay'], ['PROCESSING', 'Payout in progress'], ['PAID', 'Paid'], ['FAILED', 'Payout failed'], ['REJECTED', 'Rejected'], ['CANCELLED', 'Cancelled']]} />
        </FilterBar>
        <DataTable caption="Seller settlements" query={query} onPage={(p) => set('page', p)} emptyTitle="No settlements yet"
          columns={[
            { key: 'n', header: 'Settlement', render: (s) => settlementLink(s.id, s.settlementNumber) },
            { key: 's', header: 'Seller', render: (s) => s.seller },
            { key: 'p', header: 'Period', render: (s) => `${formatDate(s.periodStart)} – ${formatDate(s.periodEnd)}` },
            { key: 'i', header: 'Lines', render: (s) => count(s.entryCount) },
            { key: 'c', header: 'Commission', render: (s) => money(s.commissionMinor) },
            { key: 'a', header: 'To pay', render: (s) => money(s.netMinor) },
            { key: 'st', header: 'Status', render: (s) => <StatusBadge status={s.status} /> },
          ]} />
      </Section>
      {generating && <Generate periods={generating} onClose={() => setGenerating(null)} />}
    </div>
  );
}

const OUTCOME = {
  RECONCILED: 'Matched', COMPLETED_AND_RECONCILED: 'Matched, payout marked paid', ALREADY_RECONCILED: 'Already matched', NOT_FOUND: 'No payout with this reference',
  PAYOUT_NOT_LIVE: 'Payout failed or reversed', AMOUNT_MISMATCH: 'Amount differs from the payout', UTR_MISMATCH: 'A different UTR is recorded', DUPLICATE_UTR: 'UTR already used by another payout',
};
const GOOD = new Set(['RECONCILED', 'COMPLETED_AND_RECONCILED', 'ALREADY_RECONCILED']);

function Reconcile({ onClose }) {
  const [statementRef, setRef] = useState('');
  const [text, setText] = useState('');
  const parsed = parseStatement(text);
  const run = useAction(() => request('/admin/finance/payouts/reconcile', { method: 'POST', body: { statementRef: statementRef.trim(), lines: parsed.lines } }), { invalidate: ['payouts', 'payout-exceptions', 'settlements', ...invalidate] });
  const r = run.data;
  return (
    <Modal open onClose={onClose} size="lg" title="Reconcile payouts with a bank statement"
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>{r ? 'Close' : 'Cancel'}</Button>
        {!r && <Button disabled={statementRef.trim().length < 3 || !parsed.lines.length || parsed.problems.length > 0} loading={run.isPending} onClick={() => run.mutate()}>Match {parsed.lines.length || ''} line{parsed.lines.length === 1 ? '' : 's'}</Button>}</div>}>
      {!r && (
        <div className="space-y-4">
          <p className="text-small text-brown-muted">Paste the debit lines from the bank statement: the payout reference or settlement number, the UTR, the amount in rupees and, optionally, the date (YYYY-MM-DD), separated by commas or tabs. A payout still in progress is marked paid when the amount matches. Nothing changes for a line that does not match.</p>
          <Field label="Statement name" required hint="For example HDFC-2026-12-15">{(fp) => <Input value={statementRef} onChange={(e) => setRef(e.target.value)} maxLength={80} {...fp} />}</Field>
          <Field label="Statement lines" required>{(fp) => <Textarea rows={8} className="font-mono text-small" value={text} onChange={(e) => setText(e.target.value)} placeholder="ST-20261215-1001-P1, HDFC26350012345, 9000.00, 2026-12-16" {...fp} />}</Field>
          {parsed.problems.length > 0 && <ul role="alert" className="text-small text-pink-600">{parsed.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
          {run.error && <p role="alert" className="text-small text-pink-600">{errorText(run.error)}</p>}
        </div>
      )}
      {r && (
        <table className="table-base">
          <caption className="text-left text-small">{r.statementRef}: {Object.entries(r.summary).map(([k, v]) => `${v} ${(OUTCOME[k] ?? label(k)).toLowerCase()}`).join(' · ')}</caption>
          <thead><tr><th scope="col">Reference</th><th scope="col">UTR</th><th scope="col">Amount</th><th scope="col">Result</th></tr></thead>
          <tbody>{r.results.map((x, i) => (
            <tr key={i}><th scope="row" className="font-normal">{x.reference}</th><td>{x.utr}</td><td>{money(x.amountMinor)}{x.expectedMinor !== undefined && x.expectedMinor !== x.amountMinor && <span className="block text-caption">payout {money(x.expectedMinor)}</span>}</td>
              <td className={GOOD.has(x.outcome) ? 'text-green-700' : 'text-pink-600'}>{OUTCOME[x.outcome] ?? label(x.outcome)}{x.recordedUtr ? ` (${x.recordedUtr})` : ''}</td></tr>
          ))}</tbody>
        </table>
      )}
    </Modal>
  );
}

const PAYOUT_EXCEPTION = {
  PAID_WITHOUT_PAYOUT: 'Settlement paid, but no completed payout', PAYOUT_AMOUNT_MISMATCH: 'Payout amount differs from the settlement', PAYOUT_STUCK: 'Payout in progress for more than 3 days',
  NOT_RECONCILED: 'Paid more than 7 days ago, not matched to a bank statement', PAYOUT_FAILED: 'Payout failed: send again or cancel',
};
export function PayoutExceptions({ list }) {
  if (!list.length) return <p className="text-small text-brown-muted">No payout problems.</p>;
  return (
    <table className="table-base">
      <caption className="sr-only">Payout exceptions</caption>
      <thead><tr><th scope="col">Settlement</th><th scope="col">Problem</th><th scope="col">Expected</th><th scope="col">Actual</th><th scope="col">Since</th></tr></thead>
      <tbody>{list.map((e, i) => (
        <tr key={`${e.kind}-${e.settlementId}-${i}`}><th scope="row" className="font-normal">{settlementLink(e.settlementId, e.settlementNumber)}<span className="block text-caption">{e.seller}</span></th>
          <td>{PAYOUT_EXCEPTION[e.kind] ?? label(e.kind)}</td><td>{money(e.expectedMinor)}</td><td>{money(e.actualMinor)}</td><td>{e.at ? formatDate(e.at) : '—'}</td></tr>
      ))}</tbody>
    </table>
  );
}

export function Payouts({ f, set }) {
  const can = useCan();
  const query = useAdminList('payouts', '/admin/finance/payouts', { q: f.q, status: f.status, reconciled: f.reconciled, page: f.page, pageSize: 25 });
  const exceptions = useAdminGet('payout-exceptions', '/admin/finance/payouts/exceptions');
  const [reconciling, setReconciling] = useState(false);
  return (
    <div className="space-y-5">
      <Section title="Needs attention">
        {exceptions.isPending && <TableSkeleton rows={2} />}
        {exceptions.isError && <ErrorState description={errorText(exceptions.error)} onRetry={() => exceptions.refetch()} />}
        {exceptions.data && <PayoutExceptions list={exceptions.data} />}
      </Section>
      <Section title="Payouts" actions={can('payments.reconcile') && <Button size="sm" leftIcon={FileUp} onClick={() => setReconciling(true)}>Reconcile with bank statement</Button>}>
        <FilterBar>
          <SearchInput label="Search by settlement, seller, UTR or reference" value={f.q} onChange={(v) => set('q', v)} />
          <FilterSelect label="Status" value={f.status} onChange={(v) => set('status', v)} options={[['', 'All'], ['PROCESSING', 'In progress'], ['COMPLETED', 'Paid'], ['FAILED', 'Failed']]} />
          <FilterSelect label="Bank statement" value={f.reconciled} onChange={(v) => set('reconciled', v)} options={[['', 'All'], ['no', 'Not matched'], ['yes', 'Matched']]} />
        </FilterBar>
        <DataTable caption="Payout history" query={query} onPage={(p) => set('page', p)} emptyTitle="No payouts yet"
          columns={[
            { key: 'd', header: 'Date', render: (p) => formatDateTime(p.completedAt ?? p.failedAt ?? p.initiatedAt) },
            { key: 'n', header: 'Settlement', render: (p) => <>{settlementLink(p.settlementId, p.settlementNumber)}<span className="block text-caption">{p.seller}</span></> },
            { key: 'r', header: 'Reference', render: (p) => <>{p.reference ?? '—'}<span className="block text-caption text-brown-muted">attempt {p.attempt} · {p.provider}</span></> },
            { key: 'u', header: 'UTR', render: (p) => p.utr ?? '—' },
            { key: 'st', header: 'Status', render: (p) => <><StatusBadge status={p.status} />{p.failureReason && <span className="block text-caption text-pink-600">{p.failureReason}</span>}</> },
            { key: 'rc', header: 'Bank statement', render: (p) => (p.reconciledAt ? <span title={p.reconciliationRef}>Matched {formatDate(p.reconciledAt)}</span> : p.status === 'COMPLETED' ? 'Not matched' : '—') },
            { key: 'a', header: 'Amount', render: (p) => money(p.amountMinor) },
          ]} />
      </Section>
      {reconciling && <Reconcile onClose={() => setReconciling(false)} />}
    </div>
  );
}
