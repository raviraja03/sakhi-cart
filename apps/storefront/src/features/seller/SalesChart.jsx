import { useState } from 'react';
import { formatDate, formatINR } from '../../lib/format.js';

const W = 640;
const H = 200;
const PAD = { top: 12, right: 8, bottom: 26, left: 56 };

/** 0, then round steps (1, 2, 5 x 10^n) so the axis reads easily. */
function niceMax(value) {
  if (value <= 0) return 100_00; // ₹100 when there are no sales yet
  const exp = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 5, 10].find((m) => m * exp >= value) * exp;
  return step;
}
const short = (paise) => {
  const r = paise / 100;
  if (r >= 1_00_000) return `₹${(r / 1_00_000).toFixed(r % 1_00_000 ? 1 : 0)}L`;
  if (r >= 1000) return `₹${(r / 1000).toFixed(r % 1000 ? 1 : 0)}k`;
  return `₹${r}`;
};
const dayLabel = (date) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(new Date(`${date}T00:00:00`));

/**
 * Daily sales for the last 30 days: one series, so no legend; thin bars in the brand colour anchored to the baseline,
 * light gridlines, a tooltip on hover or tap, and the same numbers as a table for screen readers and anyone who prefers it.
 */
export default function SalesChart({ days, totalMinor, orders }) {
  const [hover, setHover] = useState(null);
  const [table, setTable] = useState(false);
  const max = niceMax(Math.max(0, ...days.map((d) => d.salesMinor)));
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const slot = plotW / days.length;
  const bar = Math.max(2, slot - 2); // 2px gap between bars
  const y = (v) => PAD.top + plotH - (v / max) * plotH;
  const ticks = [0, max / 2, max];
  const best = days.reduce((a, d) => (d.salesMinor > (a?.salesMinor ?? 0) ? d : a), null);
  const summary = `Sales in the last 30 days: ${formatINR(totalMinor)} from ${orders} ${orders === 1 ? 'order' : 'orders'}.${best ? ` Best day ${formatDate(best.date)} with ${formatINR(best.salesMinor)}.` : ' No sales yet.'}`;

  return (
    <figure className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <figcaption>
          <span className="block text-caption text-brown-muted">Last 30 days</span>
          <span className="text-h3">{formatINR(totalMinor)}</span>
          <span className="ml-2 text-small text-brown-muted">from {orders} {orders === 1 ? 'order' : 'orders'}</span>
        </figcaption>
        <button type="button" className="text-small text-pink underline underline-offset-4" onClick={() => setTable((t) => !t)} aria-pressed={table}>
          {table ? 'Show as chart' : 'Show as table'}
        </button>
      </div>
      <p className="sr-only">{summary}</p>

      {table ? (
        <div className="max-h-72 overflow-y-auto rounded-md border border-line">
          <table className="w-full text-left text-small">
            <caption className="sr-only">Sales per day, last 30 days</caption>
            <thead className="sticky top-0 bg-brown-50"><tr><th scope="col" className="p-2">Day</th><th scope="col" className="p-2 text-right">Orders</th><th scope="col" className="p-2 text-right">Sales</th></tr></thead>
            <tbody className="divide-y divide-line">
              {[...days].reverse().map((d) => (
                <tr key={d.date}><th scope="row" className="p-2 font-normal">{formatDate(d.date)}</th><td className="p-2 text-right">{d.orders}</td><td className="p-2 text-right">{formatINR(d.salesMinor)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative" aria-hidden="true">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="presentation" onMouseLeave={() => setHover(null)}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="stroke-line" strokeWidth="1" />
                <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-brown-muted text-[11px]">{short(t)}</text>
              </g>
            ))}
            {days.map((d, i) => {
              const x = PAD.left + i * slot + (slot - bar) / 2;
              const h = Math.max(0, PAD.top + plotH - y(d.salesMinor));
              const r = Math.min(4, bar / 2, h);
              return (
                <g key={d.date}>
                  {h > 0 && (
                    // Rounded at the top, square on the baseline.
                    <path
                      d={`M${x},${PAD.top + plotH} V${PAD.top + plotH - h + r} Q${x},${PAD.top + plotH - h} ${x + r},${PAD.top + plotH - h} H${x + bar - r} Q${x + bar},${PAD.top + plotH - h} ${x + bar},${PAD.top + plotH - h + r} V${PAD.top + plotH} Z`}
                      className={hover === i ? 'fill-pink-600' : 'fill-pink'}
                    />
                  )}
                  {/* The hover target is the whole column, bigger than the bar. */}
                  <rect x={PAD.left + i * slot} y={PAD.top} width={slot} height={plotH} fill="transparent" onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} />
                </g>
              );
            })}
            <line x1={PAD.left} x2={W - PAD.right} y1={PAD.top + plotH} y2={PAD.top + plotH} className="stroke-brown-muted" strokeWidth="1" />
            {[0, Math.floor(days.length / 2), days.length - 1].map((i) => days[i] && (
              <text key={i} x={PAD.left + i * slot + slot / 2} y={H - 8} textAnchor={i === 0 ? 'start' : i === days.length - 1 ? 'end' : 'middle'} className="fill-brown-muted text-[11px]">{dayLabel(days[i].date)}</text>
            ))}
          </svg>
          {hover !== null && days[hover] && (
            <div
              className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-md border border-line bg-white px-3 py-2 text-small shadow-card"
              style={{ left: `${((PAD.left + hover * slot + slot / 2) / W) * 100}%` }}
            >
              <span className="block font-medium">{formatDate(days[hover].date)}</span>
              <span className="block">{formatINR(days[hover].salesMinor)}</span>
              <span className="block text-brown-muted">{days[hover].orders} {days[hover].orders === 1 ? 'order' : 'orders'}</span>
            </div>
          )}
        </div>
      )}
    </figure>
  );
}
