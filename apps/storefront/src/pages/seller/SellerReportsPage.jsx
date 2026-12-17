import { useState } from 'react';
import { BarChart3, Download } from 'lucide-react';
import Button from '../../components/ui/Button.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { useToast } from '../../components/ui/toast/useToast.js';
import { errorText } from '../../features/auth/helpers.js';
import { saveDownload } from '../../features/catalogue/catalogueApi.js';
import { FilterTabs, SellerPage, StatusTag } from '../../features/catalogue/PortalShell.jsx';
import { PRODUCT_STATUS } from '../../features/catalogue/labels.js';
import { ORDER_STATUS } from '../../features/seller/portalLabels.js';
import { downloadReport, useReport, useReportList } from '../../features/seller/portalApi.js';
import { formatDate, formatINR } from '../../lib/format.js';

const DESCRIPTIONS = {
  sales: 'Orders, items sold and money for each day.',
  products: 'Which products sell best, and how many were cancelled or returned.',
  orders: 'Every order with its status, courier and delivery dates.',
};

const ist = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
function period(key) {
  const now = new Date();
  const today = ist(now);
  const ago = (n) => ist(new Date(now.getTime() - n * 86_400_000));
  const [y, m] = today.split('-').map(Number);
  const pad = (n) => String(n).padStart(2, '0');
  if (key === '7') return { from: ago(6), to: today };
  if (key === '30') return { from: ago(29), to: today };
  if (key === 'month') return { from: `${y}-${pad(m)}-01`, to: today };
  if (key === 'last-month') {
    const [ly, lm] = m === 1 ? [y - 1, 12] : [y, m - 1];
    return { from: `${ly}-${pad(lm)}-01`, to: ist(new Date(Date.UTC(y, m - 1, 0))) };
  }
  return null;
}
const PERIODS = [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['month', 'This month'], ['last-month', 'Last month'], ['custom', 'Choose dates']];

function Cell({ column, value }) {
  if (column.type === 'money') return formatINR(Number(value ?? 0));
  if (column.key === 'status' && value) return <StatusTag meta={ORDER_STATUS[value] ?? PRODUCT_STATUS[value]} fallback={value} size="sm" />;
  if (column.key === 'date' && value) return formatDate(value);
  return value ?? '—';
}

function Reports() {
  const toast = useToast();
  const reports = useReportList();
  const [key, setKey] = useState(null);
  const [preset, setPreset] = useState('30');
  const [custom, setCustom] = useState(period('30'));
  const [downloading, setDownloading] = useState(false);
  const chosen = key ?? reports.data?.[0]?.key;
  const range = preset === 'custom' ? custom : period(preset);
  const valid = range.from && range.to && range.from <= range.to;
  const report = useReport(chosen, valid ? range : null);

  if (reports.isPending) return <Skeleton className="h-48 rounded-lg" />;
  if (reports.isError) return <ErrorState title="We could not load reports" description={errorText(reports.error)} onRetry={() => reports.refetch()} />;
  if (!reports.data.length) return <div className="rounded-lg border border-line bg-white"><EmptyState icon={BarChart3} title="No reports for your role" description="Ask the account owner if you need sales or order reports." /></div>;

  const data = report.data;
  return (
    <div className="space-y-5">
      <FilterTabs tabs={reports.data.map((r) => [r.key, r.title])} value={chosen} label="Choose a report" onChange={setKey} />
      <p className="text-small text-brown-muted">{DESCRIPTIONS[chosen]}</p>
      <div className="flex flex-wrap items-end gap-4">
        <FormField label="Period" className="w-48">{(f) => <Select value={preset} onChange={(e) => setPreset(e.target.value)} {...f}>{PERIODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</FormField>
        {preset === 'custom' && (
          <>
            <FormField label="From" className="w-44">{(f) => <Input type="date" value={custom.from} max={custom.to} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} {...f} />}</FormField>
            <FormField label="To" className="w-44">{(f) => <Input type="date" value={custom.to} min={custom.from} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} {...f} />}</FormField>
          </>
        )}
        <Button
          variant="neutral" leftIcon={Download} loading={downloading} disabled={!valid || !data?.rows?.length}
          onClick={async () => {
            setDownloading(true);
            try { saveDownload(await downloadReport(chosen, range)); } catch (e) { toast.error(errorText(e)); } finally { setDownloading(false); }
          }}
        >
          Download (Excel / CSV)
        </Button>
      </div>
      {!valid && <p role="alert" className="text-small text-pink-600">Choose a start date that is not after the end date.</p>}

      {report.isPending && valid && <Skeleton className="h-48 rounded-lg" />}
      {report.isError && <ErrorState title="We could not run this report" description={errorText(report.error)} onRetry={() => report.refetch()} />}
      {data && (data.rows.length === 0 ? (
        <div className="rounded-lg border border-line bg-white"><EmptyState icon={BarChart3} title="Nothing in this period" description="Try a longer period." /></div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-white shadow-card">
          <table className="w-full text-left text-small">
            <caption className="sr-only">{data.title}, {formatDate(data.period.from)} to {formatDate(data.period.to)}</caption>
            <thead className="border-b border-line bg-brown-50">
              <tr>{data.columns.map((c) => <th key={c.key} scope="col" className={`whitespace-nowrap p-3 ${c.type === 'money' ? 'text-right' : ''}`}>{c.label}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.rows.map((r, n) => (
                <tr key={n}>{data.columns.map((c) => <td key={c.key} className={`whitespace-nowrap p-3 ${c.type === 'money' || typeof r[c.key] === 'number' ? 'text-right tabular-nums' : ''}`}><Cell column={c} value={r[c.key]} /></td>)}</tr>
              ))}
            </tbody>
            {Object.keys(data.totals).length > 0 && (
              <tfoot className="border-t-2 border-line font-medium">
                <tr>{data.columns.map((c, i) => <td key={c.key} className={`p-3 ${c.key in data.totals ? 'text-right tabular-nums' : ''}`}>{i === 0 ? 'Total' : c.key in data.totals ? (c.type === 'money' ? formatINR(data.totals[c.key]) : data.totals[c.key]) : ''}</td>)}</tr>
              </tfoot>
            )}
          </table>
          {data.truncated && <p className="p-3 text-caption text-brown-muted">Only the first rows are shown. Choose a shorter period.</p>}
        </div>
      ))}
    </div>
  );
}

export default function SellerReportsPage() {
  return (
    <SellerPage title="Reports" description="Sales, product and order reports you can download.">
      <Reports />
    </SellerPage>
  );
}
