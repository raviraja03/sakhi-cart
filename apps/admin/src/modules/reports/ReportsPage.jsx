import { useState } from 'react';
import { Download } from 'lucide-react';
import { useCan } from '../../auth/authStore.js';
import { Button, Input, Select } from '../../components/ui/controls.jsx';
import { FilterBar, PageHeader, Section } from '../../components/ui/data.jsx';
import { EmptyState, ErrorState, TableSkeleton } from '../../components/ui/feedback.jsx';
import { useToast } from '../../components/ui/toastContext.js';
import { useAdminGet, useUrlFilters } from '../../hooks/useList.js';
import { download, errorText, saveFile } from '../../lib/api.js';
import { count, label, money } from '../../lib/format.js';
import { presetRange } from './periods.js';

const cell = (value, type) => (type === 'money' ? money(value) : typeof value === 'number' ? count(value) : value === null || value === undefined ? '—' : /^[A-Z_]+$/.test(String(value)) ? label(value) : value);

export default function ReportsPage() {
  const can = useCan();
  const toast = useToast();
  const initial = presetRange('month');
  const [f, set] = useUrlFilters({ report: 'sales', from: initial.from, to: initial.to });
  const [busy, setBusy] = useState(null);
  const list = useAdminGet('report-list', '/admin/reports', { staleTime: Infinity });
  const available = list.data ?? [];
  const key = available.some((r) => r.key === f.report) ? f.report : available[0]?.key;
  const query = useAdminGet(['report', key, f.from, f.to], `/admin/reports/${key}?from=${f.from}&to=${f.to}`, { enabled: Boolean(key) && f.from <= f.to });
  const exportAs = async (format) => {
    setBusy(format);
    try {
      saveFile(await download(`/admin/reports/${key}`, { from: f.from, to: f.to, format }));
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  if (list.isPending) return <TableSkeleton />;
  if (!available.length) return <EmptyState title="No reports for your role" />;
  const r = query.data;
  return (
    <>
      <PageHeader title="Reports" description="Sales, products, sellers, orders, the seller ledger, settlements, payouts and reconciliation for any period (India time). Exports are recorded in the audit log."
        actions={can('reports.export') && r && <>
          <Button variant="neutral" leftIcon={Download} loading={busy === 'csv'} onClick={() => exportAs('csv')}>CSV</Button>
          <Button variant="neutral" leftIcon={Download} loading={busy === 'xlsx'} onClick={() => exportAs('xlsx')}>Excel</Button>
        </>} />
      <FilterBar>
        <label className="flex items-center gap-2 text-small">Report<Select value={key} onChange={(e) => set('report', e.target.value)} className="min-h-9 w-auto">{available.map((x) => <option key={x.key} value={x.key}>{x.title}</option>)}</Select></label>
        <label className="flex items-center gap-2 text-small">Period
          <Select aria-label="Preset period" value="" onChange={(e) => { if (e.target.value) set(presetRange(e.target.value)); }} className="min-h-9 w-auto">
            <option value="">Choose…</option><option value="month">This month</option><option value="lastMonth">Last month</option><option value="30">Last 30 days</option><option value="quarter">Last 3 months</option><option value="year">This financial year</option>
          </Select>
        </label>
        <label className="flex items-center gap-2 text-small">From<Input type="date" value={f.from} max={f.to} onChange={(e) => set('from', e.target.value)} className="min-h-9 w-auto" /></label>
        <label className="flex items-center gap-2 text-small">To<Input type="date" value={f.to} min={f.from} onChange={(e) => set('to', e.target.value)} className="min-h-9 w-auto" /></label>
      </FilterBar>
      {f.from > f.to && <p role="alert" className="mb-3 text-small text-pink-600">The start date is after the end date.</p>}
      {query.isPending && f.from <= f.to && <TableSkeleton />}
      {query.isError && <ErrorState title="We could not run this report" description={errorText(query.error)} onRetry={() => query.refetch()} />}
      {r && (
        <Section title={r.title}>
          {r.summary && <p className="mb-3 text-small text-brown-muted">Captured {money(r.summary.capturedMinor)}, refunded {money(r.summary.refundedMinor)}, net {money(r.summary.netCollectedMinor)}; cash on delivery to collect {money(r.summary.codOutstandingMinor)}.</p>}
          {r.truncated && <p className="mb-3 rounded bg-gold-50 p-2 text-small">This report was cut at 50,000 rows. Choose a shorter period.</p>}
          {r.rows.length === 0 ? <EmptyState title="Nothing in this period" /> : (
            <div className="overflow-x-auto">
              <table className="table-base">
                <caption className="sr-only">{r.title}, {r.period.from} to {r.period.to}</caption>
                <thead><tr>{r.columns.map((c) => <th key={c.key} scope="col" className={c.type === 'money' ? 'text-right' : undefined}>{c.label}</th>)}</tr></thead>
                <tbody>{r.rows.slice(0, 500).map((row, i) => <tr key={i}>{r.columns.map((c, j) => (j === 0 ? <th key={c.key} scope="row" className="font-normal">{cell(row[c.key], c.type)}</th> : <td key={c.key} className={c.type === 'money' ? 'text-right tabular-nums' : 'tabular-nums'}>{cell(row[c.key], c.type)}</td>))}</tr>)}</tbody>
                {Object.keys(r.totals).length > 0 && (
                  <tfoot className="border-t-2 border-line font-medium text-brown">
                    <tr>{r.columns.map((c, j) => <td key={c.key} className={c.type === 'money' ? 'text-right tabular-nums' : 'tabular-nums'}>{j === 0 ? 'Total' : c.key in r.totals ? cell(r.totals[c.key], c.type) : ''}</td>)}</tr>
                  </tfoot>
                )}
              </table>
              {r.rows.length > 500 && <p className="mt-2 text-small text-brown-muted">Showing the first 500 of {count(r.rows.length)} rows. Export for the full report.</p>}
            </div>
          )}
        </Section>
      )}
    </>
  );
}
