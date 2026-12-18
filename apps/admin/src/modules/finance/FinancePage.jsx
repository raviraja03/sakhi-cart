import { Link } from 'react-router-dom';
import { useCan } from '../../auth/authStore.js';
import { Input } from '../../components/ui/controls.jsx';
import { DataTable, DetailList, FilterBar, FilterSelect, PageHeader, SearchInput, Section, StatCard, Tabs } from '../../components/ui/data.jsx';
import { EmptyState, ErrorState, TableSkeleton } from '../../components/ui/feedback.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAdminGet, useAdminList, useUrlFilters } from '../../hooks/useList.js';
import { errorText } from '../../lib/api.js';
import { count, formatDate, formatDateTime, label, money } from '../../lib/format.js';
import Ledger from './Ledger.jsx';
import Rules from './Rules.jsx';
import { PayoutExceptions, Payouts, Settlements } from './Settlements.jsx';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const monthStart = () => `${today().slice(0, 8)}01`;
const DEFAULTS = { tab: '', q: '', status: '', type: '', reconciled: '', page: '1', from: '', to: '' };
const orderLink = (id, n) => <Link to={`/orders/${id}`} className="text-pink underline underline-offset-4">{n}</Link>;

const POLICY_LABEL = {
  WEEKLY: 'Weekly', FORTNIGHTLY: 'Fortnightly', MONTHLY: 'Monthly', PLATFORM: 'The platform', SELLER: 'The seller',
  REVERSE: 'Given back to the seller on refunds', RETAIN: 'Kept by the platform on refunds',
};
const policyLabel = (v) => POLICY_LABEL[v] ?? label(String(v));

function Overview() {
  const can = useCan();
  const query = useAdminGet('finance-overview', '/admin/finance/overview');
  if (query.isPending) return <TableSkeleton rows={4} />;
  if (query.isError) return <ErrorState description={errorText(query.error)} onRetry={() => query.refetch()} />;
  const o = query.data;
  const tab = (t) => `/finance?tab=${t}`;
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="In the returns window" value={money(o.balances.inHoldMinor)} hint="Not yet payable to sellers" />
        <StatCard label="Ready to settle" value={money(o.balances.readyMinor)} hint="Not in a settlement yet" to={tab('settlements')} />
        <StatCard label="In settlements" value={money(o.balances.inSettlementMinor)} hint={`${o.periods.open.toApprove} to approve · ${o.periods.open.toPay} to pay`} to={tab('settlements')} />
        <StatCard label="Paid to sellers" value={money(o.balances.settledMinor)} to={tab('payouts')} />
        <StatCard label="Platform earnings" value={money(o.balances.platformEarningMinor)} hint="Commission less platform-funded discounts" />
        <StatCard label="Rules waiting for approval" value={count(o.rulesAwaitingApproval)} tone={o.rulesAwaitingApproval ? 'alert' : undefined} to={can('commissions.view') ? tab('rules') : undefined} />
        <StatCard label="Refunds not charged to a seller" value={count(o.refundsNotCharged)} tone={o.refundsNotCharged ? 'alert' : undefined} to={can('commissions.view') ? tab('ledger') : undefined} />
        <StatCard label="Payout problems" value={count(o.payoutExceptions)} tone={o.payoutExceptions ? 'alert' : undefined} to={tab('payouts')} />
      </div>
      <Section title="Finance terms in force">
        <p className="mb-3 text-small text-brown-muted">These are working proposals until the business approves them. Change them in Settings › Marketplace; commission rates are set as commission rules.</p>
        <DetailList items={[
          ['Settlement cycle', policyLabel(o.policy.cycle)], ['Period due', `${formatDate(o.periods.due.periodStart)} – ${formatDate(o.periods.due.periodEnd)}`],
          ['Payable after delivery', `${o.policy.holdDays} days (returns window)`], ['Minimum payout', money(o.policy.minimumPayoutMinor)],
          ['Platform coupons paid for by', policyLabel(o.policy.platformCouponFundedBy)], ['Commission on refunded items', policyLabel(o.policy.refundCommission)],
          ['Delivery charges', o.policy.shippingToSeller ? 'Passed to the seller' : 'Kept by the platform'], ['Payouts', o.payoutProvider.label ?? o.payoutProvider.name],
        ]} />
      </Section>
    </div>
  );
}

function Payments({ f, set }) {
  const query = useAdminList('payments', '/admin/finance/payments', { q: f.q, status: f.status, from: f.from, to: f.to, page: f.page, pageSize: 25 });
  return (
    <>
      <FilterBar>
        <SearchInput label="Search by order or payment ID" value={f.q} onChange={(v) => set('q', v)} />
        <FilterSelect label="Status" value={f.status} onChange={(v) => set('status', v)} options={[['', 'All'], ['CAPTURED', 'Captured'], ['AUTHORIZED', 'Authorised'], ['PENDING', 'Pending'], ['FAILED', 'Failed'], ['CANCELLED', 'Cancelled']]} />
        <label className="flex items-center gap-2 text-small">From<Input type="date" value={f.from} onChange={(e) => set('from', e.target.value)} className="min-h-9 w-auto" /></label>
        <label className="flex items-center gap-2 text-small">To<Input type="date" value={f.to} onChange={(e) => set('to', e.target.value)} className="min-h-9 w-auto" /></label>
      </FilterBar>
      <DataTable caption="Payment transactions" query={query} onPage={(p) => set('page', p)} emptyTitle="No payments" emptyDescription="Payments appear once checkout and a payment gateway are live."
        columns={[
          { key: 'd', header: 'Date', render: (p) => formatDateTime(p.capturedAt ?? p.createdAt) },
          { key: 'o', header: 'Order', render: (p) => orderLink(p.orderId, p.orderNumber) },
          { key: 'm', header: 'Method', render: (p) => `${p.provider}${p.method ? ` · ${p.method}` : ''}` },
          { key: 'r', header: 'Reference', render: (p) => p.providerPaymentId ?? '—' },
          { key: 's', header: 'Status', render: (p) => <><StatusBadge status={p.status} />{p.failureReason && <span className="block text-caption text-pink-600">{p.failureReason}</span>}</> },
          { key: 'a', header: 'Amount', render: (p) => money(p.amountMinor) },
        ]} />
    </>
  );
}

const EXCEPTIONS = {
  PAID_WITHOUT_CAPTURE: 'Marked paid, but no captured payment', AMOUNT_MISMATCH: 'Captured amount differs from the order total',
  CANCELLED_NOT_REFUNDED: 'Cancelled, but not fully refunded', REFUND_OPEN: 'Refund still open',
};
function Reconciliation({ f, set }) {
  const from = f.from || monthStart();
  const to = f.to || today();
  const query = useAdminGet(['reconciliation', from, to], `/admin/finance/reconciliation?from=${from}&to=${to}`);
  const r = query.data;
  return (
    <>
      <FilterBar>
        <label className="flex items-center gap-2 text-small">From<Input type="date" value={from} onChange={(e) => set('from', e.target.value)} className="min-h-9 w-auto" /></label>
        <label className="flex items-center gap-2 text-small">To<Input type="date" value={to} onChange={(e) => set('to', e.target.value)} className="min-h-9 w-auto" /></label>
        <Link to={`/reports?report=reconciliation&from=${from}&to=${to}`} className="text-small text-pink underline underline-offset-4">Export</Link>
      </FilterBar>
      {query.isPending && <TableSkeleton rows={3} />}
      {query.isError && <ErrorState description={errorText(query.error)} onRetry={() => query.refetch()} />}
      {r && (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Orders placed" value={money(r.orderValueMinor)} hint={`${count(r.orders)} orders`} />
            <StatCard label="Payments captured" value={money(r.capturedMinor)} />
            <StatCard label="Refunded" value={money(r.refundedMinor)} />
            <StatCard label="Net collected" value={money(r.netCollectedMinor)} />
            <StatCard label="Cash on delivery to collect" value={money(r.codOutstandingMinor)} />
            <StatCard label="Commission charged" value={money(r.commissionMinor)} hint={`Platform-funded discounts ${money(r.platformDiscountMinor)}`} />
            <StatCard label="Platform earnings" value={money(r.platformEarningMinor)} hint="Commission less platform-funded discounts" />
            <StatCard label="Earned by sellers" value={money(r.sellerNetMinor)} hint="Ledger lines in the period" />
            <StatCard label="Paid to sellers" value={money(r.paidOutMinor)} />
            <StatCard label="Exceptions" value={count(r.exceptions.length + r.payoutExceptions.length + r.refundsNotCharged.length)} tone={r.exceptions.length + r.payoutExceptions.length + r.refundsNotCharged.length ? 'alert' : undefined} />
          </div>
          <Section title="Exceptions to check">
            {r.exceptions.length === 0 ? <p className="text-small text-brown-muted">Everything reconciles for this period.</p> : (
              <table className="table-base">
                <thead><tr><th scope="col">Order</th><th scope="col">Problem</th><th scope="col">Expected</th><th scope="col">Actual</th></tr></thead>
                <tbody>{r.exceptions.map((e) => <tr key={`${e.kind}-${e.orderId}`}><th scope="row" className="font-normal">{orderLink(e.orderId, e.orderNumber)}</th><td>{EXCEPTIONS[e.kind] ?? label(e.kind)}</td><td>{money(e.expectedMinor)}</td><td>{money(e.actualMinor)}</td></tr>)}</tbody>
              </table>
            )}
          </Section>
          <Section title="Payouts to check"><PayoutExceptions list={r.payoutExceptions} /></Section>
          <Section title="Refunds not charged to a seller">
            {r.refundsNotCharged.length === 0 ? <p className="text-small text-brown-muted">Every refund on a delivered order is charged to a seller.</p> : (
              <>
                <p className="mb-2 text-small text-brown-muted">Charge these to a seller with an adjustment (Ledger tab).</p>
                <ul className="space-y-1 text-small">{r.refundsNotCharged.map((x) => <li key={x.refundId}>{orderLink(x.orderId, x.orderNumber)}: {money(x.notChargedMinor)} of {money(x.amountMinor)} not charged · {x.sellers}</li>)}</ul>
              </>
            )}
          </Section>
        </div>
      )}
    </>
  );
}

const TABS = [
  ['overview', 'Overview', ['settlements.view'], Overview], ['payments', 'Payments', ['payments.view'], Payments],
  ['rules', 'Commission rules', ['commissions.view'], Rules], ['ledger', 'Ledger', ['commissions.view'], Ledger],
  ['settlements', 'Settlements', ['settlements.view'], Settlements], ['payouts', 'Payouts', ['settlements.view'], Payouts],
  ['reconciliation', 'Reconciliation', ['payments.reconcile'], Reconciliation],
];

export default function FinancePage() {
  const can = useCan();
  const [f, set] = useUrlFilters(DEFAULTS);
  const tabs = TABS.filter(([, , perms]) => perms.some((p) => can(p)));
  const active = tabs.find(([k]) => k === f.tab) ?? tabs[0];
  if (!active) return <EmptyState title="No finance access" />;
  const View = active[3];
  return (
    <>
      <PageHeader title="Finance" description="Commission rules, the seller ledger, settlements, payouts and reconciliation. Amounts in rupees; dates India time." />
      <Tabs label="Finance areas" value={active[0]} onChange={(v) => set({ tab: v, status: '', q: '', type: '', reconciled: '', page: '1' })} tabs={tabs.map(([k, l]) => [k, l])} />
      <View key={active[0]} f={f} set={set} />
    </>
  );
}

