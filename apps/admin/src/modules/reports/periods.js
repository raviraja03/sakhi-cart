/** Period presets in India time, as { from, to } (YYYY-MM-DD). The Indian financial year starts on 1 April. */
const ist = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
const shift = (iso, days) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };

export function presetRange(kind, now = new Date()) {
  const today = ist(now);
  const [y, m] = today.split('-').map(Number);
  if (kind === 'month') return { from: `${today.slice(0, 8)}01`, to: today };
  if (kind === 'lastMonth') {
    const first = new Date(Date.UTC(y, m - 2, 1));
    const last = new Date(Date.UTC(y, m - 1, 0));
    return { from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10) };
  }
  if (kind === '30') return { from: shift(today, -29), to: today };
  if (kind === 'quarter') return { from: shift(today, -89), to: today };
  if (kind === 'year') return { from: `${m >= 4 ? y : y - 1}-04-01`, to: today };
  throw new Error(`Unknown period ${kind}`);
}
