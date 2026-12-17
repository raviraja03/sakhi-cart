import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Wallet } from 'lucide-react';
import Button from '../../components/ui/Button.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import Modal from '../../components/ui/Modal.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { errorText } from '../../features/auth/helpers.js';
import { FilterTabs, Pager, SellerPage, StatusTag } from '../../features/catalogue/PortalShell.jsx';
import { ENTRY_STATUS, SETTLEMENT_STATUS } from '../../features/seller/portalLabels.js';
import { useEarningEntries, useEarnings, useSettlement, useSettlements } from '../../features/seller/portalApi.js';
import { formatDate, formatDateTime, formatINR } from '../../lib/format.js';

const card = 'rounded-lg border border-line bg-white p-5 shadow-card';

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
    <Modal open onClose={onClose} title={s ? `Payout ${s.settlementNumber}` : 'Payout'}>
      {query.isPending && <Skeleton className="h-40 rounded-lg" />}
      {query.isError && <p role="alert" className="text-small text-pink-600">{errorText(query.error)}</p>}
      {s && (
        <div className="space-y-4 text-small">
          <div className="flex flex-wrap items-center gap-3"><StatusTag meta={SETTLEMENT_STATUS[s.status]} fallback={s.status} /><span>For sales from {formatDate(s.periodStart)} to {formatDate(s.periodEnd)}</span></div>
          <dl className="space-y-1">
            <div className="flex justify-between"><dt>Sales</dt><dd className="tabular-nums">{formatINR(s.grossMinor)}</dd></div>
            <div className="flex justify-between"><dt>Platform commission</dt><dd className="tabular-nums">−{formatINR(s.commissionMinor)}</dd></div>
            {s.adjustmentMinor !== 0 && <div className="flex justify-between"><dt>Adjustments</dt><dd className="tabular-nums">{formatINR(s.adjustmentMinor)}</dd></div>}
            <div className="flex justify-between border-t border-line pt-1 font-medium"><dt>Paid to you</dt><dd className="tabular-nums">{formatINR(s.netMinor)}</dd></div>
          </dl>
          {s.payouts.map((p) => (
            <p key={p.id} className="rounded-md bg-leaf-50 p-3">Sent {formatINR(p.amountMinor)}{p.completedAt ? ` on ${formatDateTime(p.completedAt)}` : ''}. Bank reference (UTR): <strong>{p.utr}</strong></p>
          ))}
          <div className="max-h-64 overflow-y-auto">
            <table className="w-full text-left">
              <caption className="sr-only">Items in this payout</caption>
              <thead className="sticky top-0 bg-brown-50"><tr><th scope="col" className="p-2">Item</th><th scope="col" className="p-2">Order</th><th scope="col" className="p-2 text-right">You get</th></tr></thead>
              <tbody className="divide-y divide-line">
                {s.items.map((i) => <tr key={i.id}><td className="p-2">{i.quantity} × {i.item}</td><td className="p-2">{i.orderNumber}</td><td className="p-2 text-right tabular-nums">{formatINR(i.netMinor)}</td></tr>)}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Modal>
  );
}

function Payouts() {
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null);
  const query = useSettlements({ page });
  return (
    <section aria-labelledby="payouts" className="space-y-3">
      <h2 id="payouts" className="text-h4">Payouts</h2>
      {query.isPending && <Skeleton className="h-24 rounded-lg" />}
      {query.isError && <ErrorState title="We could not load payouts" description={errorText(query.error)} onRetry={() => query.refetch()} />}
      {query.data && (query.data.data.length === 0 ? (
        <div className="rounded-lg border border-line bg-white"><EmptyState icon={Wallet} title="No payouts yet" description="Payouts are made regularly for delivered orders after the return window. The first one appears here." /></div>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-white shadow-card">
          {query.data.data.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <span>
                <span className="font-medium">{formatINR(s.netMinor)}</span>
                <span className="block text-caption text-brown-muted">Sales {formatDate(s.periodStart)} to {formatDate(s.periodEnd)}{s.paidAt ? ` · paid ${formatDate(s.paidAt)}` : ''}</span>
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

const ENTRY_TABS = [['', 'All'], ['PENDING', 'In return window'], ['ELIGIBLE', 'Ready for payout'], ['SETTLED', 'Paid out'], ['VOID', 'Not payable']];

function Entries() {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const query = useEarningEntries({ status, page });
  return (
    <section aria-labelledby="entries" className="space-y-3">
      <h2 id="entries" className="text-h4">Earnings per item</h2>
      <FilterTabs tabs={ENTRY_TABS} value={status} label="Filter earnings" onChange={(v) => { setStatus(v); setPage(1); }} />
      {query.isPending && <Skeleton className="h-24 rounded-lg" />}
      {query.isError && <ErrorState title="We could not load earnings" description={errorText(query.error)} onRetry={() => query.refetch()} />}
      {query.data && (query.data.data.length === 0 ? (
        <p className="rounded-lg border border-line bg-white p-4 text-small text-brown-muted">Nothing yet. Each delivered item appears here once our finance team has worked out the commission.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-white shadow-card">
          <table className="w-full min-w-[640px] text-left text-small">
            <caption className="sr-only">Earnings for each delivered item</caption>
            <thead className="border-b border-line bg-brown-50"><tr><th scope="col" className="p-3">Item</th><th scope="col" className="p-3 text-right">Sale</th><th scope="col" className="p-3 text-right">Commission</th><th scope="col" className="p-3 text-right">You get</th><th scope="col" className="p-3">Status</th></tr></thead>
            <tbody className="divide-y divide-line">
              {query.data.data.map((e) => (
                <tr key={e.id}>
                  <td className="p-3">{e.quantity} × {e.item}<span className="block text-caption text-brown-muted">{e.orderNumber} · {formatDate(e.earnedAt)}</span></td>
                  <td className="p-3 text-right tabular-nums">{formatINR(e.grossMinor)}</td>
                  <td className="p-3 text-right tabular-nums">−{formatINR(e.commissionMinor)}{e.ratePercent !== null && <span className="block text-caption text-brown-muted">{e.ratePercent}%</span>}</td>
                  <td className="p-3 text-right font-medium tabular-nums">{formatINR(e.netMinor)}</td>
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
          <Figure label="Commission deductions" value={`−${formatINR(e.commissionMinor)}`} hint="Platform commission on delivered items" />
          <Figure label="Net earnings" value={formatINR(e.netEarningsMinor)} hint="Delivered items after commission" strong />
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
          <li>We send payouts to your bank account and show the bank reference (UTR) here.</li>
        </ol>
        <p className="mt-3 text-small">
          {e.bank
            ? <>Payouts go to <strong>{e.bank.bankName}</strong> account ending <strong>{e.bank.accountLast4}</strong>{e.bank.verificationStatus === 'VERIFIED' ? '.' : ' — we are still checking this account; payouts start once it is verified.'}</>
            : <>You have not added a bank account. <Link to="/seller/profile" className="text-pink underline underline-offset-4">Add it in your store profile</Link> so we can pay you.</>}
        </p>
      </section>

      <Payouts />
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
