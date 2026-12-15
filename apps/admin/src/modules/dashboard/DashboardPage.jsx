import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Boxes, Briefcase, Headphones, IndianRupee, RotateCcw, ShoppingBag, Store, Users } from 'lucide-react';
import { Select } from '../../components/ui/controls.jsx';
import { PageHeader, Section, StatCard } from '../../components/ui/data.jsx';
import { ErrorState, Skeleton } from '../../components/ui/feedback.jsx';
import { useAdminGet } from '../../hooks/useList.js';
import { errorText } from '../../lib/api.js';
import { count, formatDateTime, label, money } from '../../lib/format.js';
import TrendChart from './TrendChart.jsx';

const PERIODS = [[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days'], [365, 'Last 12 months']];

export default function DashboardPage() {
  const [days, setDays] = useState(30);
  const query = useAdminGet(['dashboard', days], `/admin/dashboard?days=${days}`);
  const d = query.data;
  const period = PERIODS.find(([v]) => v === days)[1].toLowerCase();

  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Live figures from the marketplace. Times are India time."
        actions={
          <label className="flex items-center gap-2 text-small text-brown">Period
            <Select value={days} onChange={(e) => setDays(Number(e.target.value))} className="min-h-9 w-auto">{PERIODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
          </label>
        }
      />
      {query.isPending && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-24 rounded-lg" />)}</div>}
      {query.isError && <ErrorState title="We could not load the dashboard" description={errorText(query.error)} onRetry={() => query.refetch()} />}
      {d && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {d.sales && <StatCard icon={IndianRupee} label={`Sales, ${period}`} value={money(d.sales.salesMinor)} hint={`Net of refunds ${money(d.sales.netSalesMinor)}`} to="/reports" />}
            {d.sales && <StatCard icon={ShoppingBag} label={`Orders, ${period}`} value={count(d.sales.orders)} hint={`${count(d.sales.ordersToFulfil)} waiting to be fulfilled`} to="/orders" />}
            {d.customers && <StatCard icon={Users} label="Customers" value={count(d.customers.totalCustomers)} hint={`${count(d.customers.newCustomers)} new, ${period}`} to="/customers" />}
            {d.sellers && <StatCard icon={Store} label="Active sellers" value={count(d.sellers.activeSellers)} hint={`${count(d.sellers.suspendedSellers)} suspended`} to="/sellers" />}
            {d.sellers && <StatCard icon={AlertCircle} label="Seller applications to review" value={count(d.sellers.pendingApplications)} tone={d.sellers.pendingApplications ? 'alert' : undefined} to="/sellers?view=queue" />}
            {d.products && <StatCard icon={Boxes} label="Products on sale" value={count(d.products.activeProducts)} hint={`${count(d.products.outOfStockProducts)} out of stock`} to="/products?status=ACTIVE" />}
            {d.products && <StatCard icon={AlertCircle} label="Products to approve" value={count(d.products.pendingProducts)} hint={`${count(d.products.pendingClaims)} claims to verify`} tone={d.products.pendingProducts ? 'alert' : undefined} to="/products?status=PENDING_REVIEW" />}
            {(d.sales || d.returns) && (
              <StatCard icon={RotateCcw} label="Returns and cancellations"
                value={`${count(d.returns?.openReturns ?? 0)} / ${count(d.sales?.cancelledOrders ?? 0)}`}
                hint={`Open returns / cancelled orders${d.sales ? `, ${period}` : ''}${d.returns ? `; ${d.returns.refundsPending} refunds pending` : ''}`} to="/orders?view=returns" />
            )}
            {d.service && <StatCard icon={Headphones} label="Open support tickets" value={count(d.service.openTickets)} to="/support" />}
            {d.service && <StatCard icon={Briefcase} label="New corporate enquiries" value={count(d.service.newEnquiries)} hint={`${count(d.service.followUpsDue)} follow-ups due`} tone={d.service.followUpsDue ? 'alert' : undefined} to="/enquiries" />}
          </div>

          {d.sales && (
            <Section title={`Revenue trend, ${period}`}>
              <p className="mb-2 text-small text-brown-muted">Value of orders placed each {days > 90 ? 'month' : 'day'}, excluding cancelled orders. Lifetime: {money(d.sales.lifetimeSalesMinor)} across {count(d.sales.lifetimeOrders)} orders; average order {money(d.sales.averageOrderMinor)}.</p>
              <TrendChart trend={d.sales.trend} />
            </Section>
          )}

          {d.recentActivity && (
            <Section title="Recent activity" actions={<Link to="/settings?tab=audit" className="text-small text-pink underline underline-offset-4">Full audit log</Link>}>
              {d.recentActivity.length === 0 ? <p className="text-small text-brown-muted">No activity yet.</p> : (
                <ul className="divide-y divide-line text-small">
                  {d.recentActivity.map((a) => (
                    <li key={a.id} className="flex flex-wrap justify-between gap-2 py-2">
                      <span><strong className="font-medium text-brown">{a.actor}</strong> · {label(a.action.replace('.', ' '))} <span className="text-brown-muted">({a.entityType})</span></span>
                      <span className="text-brown-muted">{formatDateTime(a.at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          )}
          {!d.sales && !d.customers && !d.sellers && !d.products && !d.service && (
            <p className="text-small text-brown-muted">Your role has no dashboard figures. Use the menu to open your areas.</p>
          )}
        </div>
      )}
    </>
  );
}
