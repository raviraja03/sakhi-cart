import { useMemo, useState } from 'react';
import { cn, count, money, moneyCompact } from '../../lib/format.js';
import { bucket } from './trend.js';

/**
 * Sales per day (or per month for a year) as columns: one series in the brand pink, one y-axis, hairline grid, 4px rounded
 * tops, 2px gaps, a hover tooltip per column (sales and orders) and a table view for screen readers and exact values.
 */
const W = 760;
const H = 240;
const PAD = { top: 12, right: 12, bottom: 26, left: 56 };

function niceMax(v) {
  if (v <= 0) return 100;
  const p = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / p / (v / p > 5 ? 2 : 1)) * p * (v / p > 5 ? 2 : 1);
}


export default function TrendChart({ trend }) {
  const data = useMemo(() => bucket(trend), [trend]);
  const [hover, setHover] = useState(null);
  const [showTable, setShowTable] = useState(false);
  const max = niceMax(Math.max(...data.map((d) => d.salesMinor), 0));
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const slot = plotW / data.length;
  const barW = Math.max(Math.min(24, slot - 2), 1);
  const y = (v) => PAD.top + plotH - (v / max) * plotH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const labelEvery = Math.ceil(data.length / 8);
  const empty = data.every((d) => d.salesMinor === 0);

  return (
    <div>
      <div className="mb-2 flex justify-end">
        <button type="button" className="text-small text-pink underline underline-offset-4" onClick={() => setShowTable((s) => !s)} aria-expanded={showTable}>
          {showTable ? 'Show chart' : 'Show as table'}
        </button>
      </div>
      {showTable ? (
        <div className="max-h-72 overflow-y-auto">
          <table className="table-base">
            <caption className="sr-only">Sales and orders by {data.length === trend.length ? 'day' : 'month'}</caption>
            <thead><tr><th scope="col">Date</th><th scope="col">Sales</th><th scope="col">Orders</th></tr></thead>
            <tbody>{data.map((d) => <tr key={d.date}><th scope="row" className="font-normal">{d.date}</th><td>{money(d.salesMinor)}</td><td>{count(d.orders)}</td></tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Sales by ${data.length === trend.length ? 'day' : 'month'}. Use "Show as table" for the values.`}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="#E8DDD0" strokeWidth="1" />
                <text x={PAD.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle" fontSize="11" fill="#7A5A4A">{moneyCompact(t)}</text>
              </g>
            ))}
            {data.map((d, i) => {
              const x = PAD.left + i * slot + (slot - barW) / 2;
              const top = y(d.salesMinor);
              const h = PAD.top + plotH - top;
              const r = Math.min(4, h, barW / 2);
              return (
                <g key={d.date} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                  <rect x={PAD.left + i * slot} y={PAD.top} width={slot} height={plotH} fill="transparent" />
                  {h > 0 && (
                    <path
                      d={`M${x},${top + h} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${top + h} Z`}
                      fill="#C81050"
                      opacity={hover === null || hover === i ? 1 : 0.55}
                    />
                  )}
                  {i % labelEvery === 0 && <text x={x + barW / 2} y={H - 8} textAnchor="middle" fontSize="11" fill="#7A5A4A">{d.label}</text>}
                </g>
              );
            })}
            <line x1={PAD.left} x2={W - PAD.right} y1={PAD.top + plotH} y2={PAD.top + plotH} stroke="#C9B8A8" strokeWidth="1" />
          </svg>
          {hover !== null && (
            <div
              className="pointer-events-none absolute top-2 rounded-md border border-line bg-white px-3 py-2 text-small shadow-overlay"
              style={{ left: `${Math.min(((PAD.left + (hover + 0.5) * slot) / W) * 100, 78)}%` }}
              role="status"
            >
              <p className="font-medium text-brown">{data[hover].date}</p>
              <p className="text-ink">Sales {money(data[hover].salesMinor)}</p>
              <p className="text-brown-muted">{count(data[hover].orders)} orders</p>
            </div>
          )}
          {empty && <p className={cn('absolute inset-0 grid place-items-center text-small text-brown-muted')}>No sales in this period yet.</p>}
        </div>
      )}
    </div>
  );
}
