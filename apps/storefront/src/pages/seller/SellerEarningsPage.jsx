import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Wallet } from 'lucide-react';
import Button from '../../components/ui/Button.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import Modal from '../../components/ui/Modal.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { useToast } from '../../components/ui/toast/useToast.js';
import { errorText } from '../../features/auth/helpers.js';
import { FilterTabs, Pager, SellerPage, StatusTag } from '../../features/catalogue/PortalShell.jsx';
import { saveDownload } from '../../features/catalogue/catalogueApi.js';
import { ADJUSTMENT_KIND, COMMISSION_BASIS, ENTRY_STATUS, ENTRY_TYPE, PAYOUT_STATUS, SETTLEMENT_STATUS } from '../../features/seller/portalLabels.js';
import { downloadStatement, useCommissions, useEarningEntries, useEarnings, usePayouts, useSettlement, useSettlements } from '../../features/seller/portalApi.js';
import { formatDate, formatDateTime, formatINR } from '../../lib/format.js';

const card = 'rounded-lg border border-line bg-white p-5 shadow-card';
const signed = (m) => (m < 0 ? `−${formatINR(-m)}` : formatINR(m));
const lineLabel = (l) => (l.type === 'EARNING' ? `${l.quantity} × ${l.item}` : l.type === 'SHIPPING' ? 'Delivery charge'
  : l.type === 'REFUND' ? `Refund${l.item ? `: ${l.item}` : ''}` : `${l.type === 'REVERSAL' ? 'Reversal' : ADJUSTMENT_KIND[l.kind ?? l.adjustmentKind] ?? 'Adjustment'}: ${l.reason ?? ''}`);

function StatementButton({ id, number }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Button size="sm" variant="neutral" leftIcon={Download} loading={busy} onClick={async () => {
      setBusy(true);
      try { saveDownload(await downloadStatement(id, number)); } catch (e) { toast.error(errorText(e)); } finally { setBusy(false); }
    }}>Statement (CSV)</Button>
  );
}

function Figure({ label, value, hint, strong }) {
  return (
    <div className={`${card} ${strong ? 'border-pink' : ''}`}>
      <span className="block text-small text-brown-muted">{label}</span>
      <span className="mt-1 block text-h3 tabular-nums">{value}</span>
      {hint && <span className="mt-1 block text-caption text-brown-muted">{hint}</span>}
    </div>
  );
}

function SettlementDialog({ id, onClose }) {
  const query = useSettlement(id);
  const s = query.data;
  return (
    <Modal open onClose={onClose} title={s ? `Statement ${s.settlementNumber}` : 'Statement'}>
      {query.isPending && <Skeleton className="h-40 rounded-lg" />}
      {query.isError && <p role="alert" className="text-small text-pink-600">{errorText(query.error)}</p>}
      {s && (
        <div className="space-y-4 text-small">
          <div className="flex flex-wrap items-center gap-3"><StatusTag meta={SETTLEMENT_STATUS[s.status]} fallback={s.status} /><span>For sales from {formatDate(s.periodStart)} to {formatDate(s.periodEnd)}</span></div>
          <dl className="space-y-1">
            <div className="flex justify-between"><dt>Sales</dt><dd className="tabular-nums">{formatINR(s.grossMinor)}</dd></div>
            {s.discountMinor !== 0 && <div className="flex justify-between"><dt>Your discounts</dt><dd className="tabular-nums">−{formatINR(s.discountMinor)}</dd></div>}
            <div className="flex justify-between"><dt>Platform commission</dt><dd className="tabular-nums">−{formatINR(s.commissionMinor)}</dd></div>
            {s.refundMinor !== 0 && <div className="flex justify-between"><dt>Refunds</dt><dd className="tabular-nums">−{formatINR(s.refundMinor)}</dd></div>}
            {s.adjustmentMinor !== 0 && <div className="flex justify-between"><dt>Adjustments</dt><dd className="tabular-nums">{signed(s.adjustmentMinor)}</dd></div>}
            <div className="flex justify-between border-t border-line pt-1 font-medium"><dt>{s.status === 'PAID' ? 'Paid to you' : 'To be paid to you'}</dt><dd className="tabular-nums">{formatINR(s.netMinor)}</dd></div>
          </dl>
          {s.payouts.map((p) => (
            <p key={p.id} className={`rounded-md p-3 ${p.status === 'COMPLETED' ? 'bg-leaf-50' : 'bg-brown-50'}`}>
              <StatusTag meta={PAYOUT_STATUS[p.status]} fallback={p.status} size="sm" /> {formatINR(p.amountMinor)}{p.bank ? ` to ${p.bank.bankName} ending ${p.bank.accountLast4}` : ''}
              {p.completedAt ? ` on ${formatDateTime(p.completedAt)}` : ''}{p.utr && <>. Bank reference (UTR): <strong>{p.utr}</strong></>}{p.failureReason ? `. ${p.failureReason}` : ''}
            </p>
          ))}
          <div className="max-h-72 overflow-y-auto">
            <table className="w-full text-left">
              <caption className="sr-only">Lines in this statement</caption>
              <thead className="sticky top-0 bg-brown-50"><tr><th scope="col" className="p-2">Line</th><th scope="col" className="p-2">Order</th><th scope="col" className="p-2 text-right">Commission</th><th scope="col" className="p-2 text-right">You get</th></tr></thead>
              <tbody className="divide-y divide-line">
                {s.lines.map((l) => (
                  <tr key={l.id}><td className="p-2">{lineLabel(l)}</td><td className="p-2">{l.orderNumber ?? '—'}</td>
                    <td className="p-2 text-right tabular-nums">{l.commissionMinor ? signed(-l.commissionMinor) : '—'}</td><td className="p-2 text-right tabular-nums">{signed(l.netMinor)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <StatementButton id={s.id} number={s.settlementNumber} />
        </div>
      )}
    </Modal>
  );
}

function Statements() {
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null);
  const query = useSettlements({ page });
  return (
    <section aria-labelledby="statements" className="space-y-3">
      <h2 id="statements" className="text-h4">Settlement statements</h2>
      {query.isPending && <Skeleton className="h-24 rounded-lg" />}
      {query.isError && <ErrorState title="We could not load statements" description={errorText(query.error)} onRetry={() => query.refetch()} />}
      {query.data && (query.data.data.length === 0 ? (
        <div className="rounded-lg border border-line bg-white"><EmptyState icon={Wallet} title="No statements yet" description="A statement is prepared regularly for delivered orders after the return window. The first one appears here." /></div>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-white shadow-card">
          {query.data.data.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <span>
                <span className="font-medium">{formatINR(s.netMinor)}</span>
                <span className="block text-caption text-brown-muted">{s.settlementNumber} · {formatDate(s.periodStart)} to {formatDate(s.periodEnd)} · commission {formatINR(s.commissionMinor)}{s.paidAt ? ` · paid ${formatDate(s.paidAt)}` : ''}</span>
              </span>
              <span className="flex items-center gap-3"><StatusTag meta={SETTLEMENT_STATUS[s.status]} fallback={s.status} size="sm" /><Button size="sm" variant="neutral" onClick={() => setOpen(s.id)}>Details</Button></span>
            </li>
          ))}
        </ul>
      ))}
      <Pager pagination={query.data?.meta?.pagination} page={page} onPage={setPage} />
      {open && <SettlementDialog id={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

function PayoutHistory() {
  const [page, setPage] = useState(1);
  const query = usePayouts({ page });
  if (query.isPending) return <Skeleton className="h-24 rounded-lg" />;
  if (query.isError) return <ErrorState title="We could not load payouts" description={errorText(query.error)} onRetry={() => query.refetch()} />;
  return (
    <section aria-labelledby="payout-history" className="space-y-3">
      <h2 id="payout-history" className="text-h4">Payout history</h2>
      {query.data.data.length === 0 ? <p className="rounded-lg border border-line bg-white p-4 text-small text-brown-muted">No payouts yet.</p> : (
        <div className="overflow-x-auto rounded-lg border border-line bg-white shadow-card">
          <table className="w-full min-w-[560px] text-left text-small">
            <caption className="sr-only">Payouts to your bank account</caption>
            <thead className="border-b border-line bg-brown-50"><tr><th scope="col" className="p-3">Date</th><th scope="col" className="p-3">Statement</th><th scope="col" className="p-3">Bank reference (UTR)</th><th scope="col" className="p-3">Status</th><th scope="col" className="p-3 text-right">Amount</th></tr></thead>
            <tbody className="divide-y divide-line">
              {query.data.data.map((p) => (
                <tr key={p.id}>
                  <td className="p-3">{formatDate(p.completedAt ?? p.failedAt ?? p.initiatedAt)}</td>
                  <td className="p-3">{p.settlementNumber}{p.bank && <span className="block text-caption text-brown-muted">{p.bank.bankName} ending {p.bank.accountLast4}</span>}</td>
                  <td className="p-3">{p.utr ?? '—'}</td>
                  <td className="p-3"><StatusTag meta={PAYOUT_STATUS[p.status]} fallback={p.status} size="sm" />{p.failureReason && <span className="mt-1 block text-caption text-brown-muted">{p.failureReason}</span>}</td>
                  <td className="p-3 text-right tabular-nums">{formatINR(p.amountMinor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager pagination={query.data.meta?.pagination} page={page} onPage={setPage} />
    </section>
  );
}

function Commissions() {
  const query = useCommissions();
  if (query.isPending) return <Skeleton className="h-24 rounded-lg" />;
  if (query.isError) return <ErrorState title="We could not load commissions" description={errorText(query.error)} onRetry={() => query.refetch()} />;
  return (
    <section aria-labelledby="commissions" className="space-y-3">
      <h2 id="commissions" className="text-h4">Commissions</h2>
      {query.data.length === 0 ? <p className="rounded-lg border border-line bg-white p-4 text-small text-brown-muted">No commission charged yet.</p> : (
        <div className="overflow-x-auto rounded-lg border border-line bg-white shadow-card">
          <table className="w-full min-w-[560px] text-left text-small">
            <caption className="sr-only">Commission charged, by rate</caption>
            <thead className="border-b border-line bg-brown-50"><tr><th scope="col" className="p-3">Rate</th><th scope="col" className="p-3">Period</th><th scope="col" className="p-3 text-right">Items</th><th scope="col" className="p-3 text-right">Charged on</th><th scope="col" className="p-3 text-right">Commission</th></tr></thead>
            <tbody className="divide-y divide-line">
              {query.data.map((c, i) => (
                <tr key={i}>
                  <td className="p-3">{c.ratePercent}%{c.fixedFeeMinor ? ` + ${formatINR(c.fixedFeeMinor)} per item` : ''}<span className="block text-caption text-brown-muted">on the {COMMISSION_BASIS[c.basis] ?? 'price'}</span></td>
                  <td className="p-3">{formatDate(c.firstAt)} – {formatDate(c.lastAt)}</td>
                  <td className="p-3 text-right tabular-nums">{c.items}</td>
                  <td className="p-3 text-right tabular-nums">{formatINR(c.baseMinor)}</td>
                  <td className="p-3 text-right tabular-nums">{formatINR(c.commissionMinor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-small text-brown-muted">Commission given back on refunded items is already taken off these figures.</p>
    </section>
  );
}

const ENTRY_TABS = [['', 'All'], ['PENDING', 'In return window'], ['ELIGIBLE', 'Ready for payout'], ['SETTLED', 'Paid out']];
const TYPE_TABS = [['', 'All lines'], ['EARNING', 'Sales'], ['SHIPPING', 'Delivery charges'], ['REFUND', 'Refunds'], ['ADJUSTMENT', 'Adjustments']];

function Entries() {
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  const query = useEarningEntries({ status, type, page });
  return (
    <section aria-labelledby="entries" className="space-y-3">
      <h2 id="entries" className="text-h4">Your ledger</h2>
      <FilterTabs tabs={TYPE_TABS} value={type} label="Kind of line" onChange={(v) => { setType(v); setPage(1); }} />
      <FilterTabs tabs={ENTRY_TABS} value={status} label="Filter by payout stage" onChange={(v) => { setStatus(v); setPage(1); }} />
      {query.isPending && <Skeleton className="h-24 rounded-lg" />}
      {query.isError && <ErrorState title="We could not load earnings" description={errorText(query.error)} onRetry={() => query.refetch()} />}
      {query.data && (query.data.data.length === 0 ? (
        <p className="rounded-lg border border-line bg-white p-4 text-small text-brown-muted">Nothing yet. Each delivered item appears here soon after delivery, with the commission worked out.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-white shadow-card">
          <table className="w-full min-w-[640px] text-left text-small">
            <caption className="sr-only">Earnings for each delivered item</caption>
            <thead className="border-b border-line bg-brown-50"><tr><th scope="col" className="p-3">Line</th><th scope="col" className="p-3 text-right">Amount</th><th scope="col" className="p-3 text-right">Commission</th><th scope="col" className="p-3 text-right">You get</th><th scope="col" className="p-3">Status</th></tr></thead>
            <tbody className="divide-y divide-line">
              {query.data.data.map((e) => (
                <tr key={e.id}>
                  <td className="p-3"><span className="block text-caption text-brown-muted">{ENTRY_TYPE[e.type] ?? e.type}</span>{lineLabel(e)}<span className="block text-caption text-brown-muted">{e.orderNumber ? `${e.orderNumber} · ` : ''}{formatDate(e.earnedAt)}{e.settlementNumber ? ` · ${e.settlementNumber}` : ''}</span></td>
                  <td className="p-3 text-right tabular-nums">{signed(e.grossMinor - e.discountMinor + e.adjustmentMinor)}</td>
                  <td className="p-3 text-right tabular-nums">{e.commissionMinor ? signed(-e.commissionMinor) : '—'}{e.ratePercent !== null && e.type === 'EARNING' && <span className="block text-caption text-brown-muted">{e.ratePercent}%</span>}</td>
                  <td className="p-3 text-right font-medium tabular-nums">{signed(e.netMinor)}</td>
                  <td className="p-3"><StatusTag meta={ENTRY_STATUS[e.status]} fallback={e.status} size="sm" />{e.status === 'PENDING' && e.eligibleAt && <span className="mt-1 block text-caption text-brown-muted">Ready on {formatDate(e.eligibleAt)}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <Pager pagination={query.data?.meta?.pagination} page={page} onPage={setPage} />
    </section>
  );
}

function Earnings() {
  const query = useEarnings();
  if (query.isPending) return <Skeleton className="h-64 rounded-lg" />;
  if (query.isError) return <ErrorState title="We could not load your earnings" description={errorText(query.error)} onRetry={() => query.refetch()} />;
  const e = query.data;
  return (
    <div className="space-y-8">
      <section aria-label="Summary" className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Figure label="Gross sales" value={formatINR(e.grossSalesMinor)} hint={`${e.orders} ${e.orders === 1 ? 'order' : 'orders'}, at the price customers paid`} />
          <Figure label="Refund adjustments" value={`−${formatINR(e.refundAdjustmentsMinor)}`} hint={`Cancelled ${formatINR(e.cancelledMinor)}, returns refunded ${formatINR(e.returnsRefundedMinor)}`} />
          <Figure label="Commission deductions" value={`−${formatINR(e.commissionMinor)}`} hint="Platform commission on delivered items, after refunds" />
          <Figure label="Net earnings" value={formatINR(e.netEarningsMinor)} hint={`After commission, refunds ${formatINR(e.ledger.refundMinor)}${e.ledger.adjustmentMinor ? ` and adjustments ${signed(e.ledger.adjustmentMinor)}` : ''}`} strong />
          <Figure label="Pending settlements" value={formatINR(e.pendingSettlementMinor)} hint={`In return window ${formatINR(e.pending.inHoldMinor)} · ready ${formatINR(e.pending.readyMinor)} · being paid ${formatINR(e.pending.preparingMinor)}`} />
          <Figure label="Completed payouts" value={formatINR(e.paidOutMinor)} hint={e.lastPaidAt ? `${e.payoutCount} so far, last on ${formatDate(e.lastPaidAt)}` : 'None yet'} />
        </div>
        {e.notCountedYetMinor > 0 && <p className="text-small text-brown-muted">{formatINR(e.notCountedYetMinor)} of sales is not counted in your earnings yet: those orders are not delivered, or were delivered very recently.</p>}
      </section>

      <section aria-labelledby="how" className={card}>
        <h2 id="how" className="text-h4">How you get paid</h2>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-small">
          <li>A customer pays for your product. It shows in <strong>gross sales</strong>.</li>
          <li>You deliver the order. The platform commission is worked out and the rest becomes your <strong>net earnings</strong>.</li>
          <li>After the return window, the money is <strong>ready for payout</strong>. Cancelled or returned items are not paid.</li>
          <li>Each period we prepare a <strong>settlement statement</strong>: sales, delivery charges, refunds and any adjustment (always with the reason). Our finance team checks and approves it.</li>
          <li>We send the payout to your bank account and show the bank reference (UTR) here.</li>
        </ol>
        <p className="mt-3 text-small">
          {e.bank
            ? <>Payouts go to <strong>{e.bank.bankName}</strong> account ending <strong>{e.bank.accountLast4}</strong>{e.bank.verificationStatus === 'VERIFIED' ? '.' : ' — we are still checking this account; payouts start once it is verified.'}</>
            : <>You have not added a bank account. <Link to="/seller/profile" className="text-pink underline underline-offset-4">Add it in your store profile</Link> so we can pay you.</>}
        </p>
      </section>

      <Statements />
      <PayoutHistory />
      <Commissions />
      <Entries />
    </div>
  );
}

export default function SellerEarningsPage() {
  return (
    <SellerPage title="Earnings and payouts" description="What you have sold, what you have earned and what has been paid to your bank." permission="seller_finance.view">
      <Earnings />
    </SellerPage>
  );
}
