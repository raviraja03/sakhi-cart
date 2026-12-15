/** Daily points as given for up to 90 days; summed into months beyond that. */
export function bucket(trend) {
  if (trend.length <= 90) return trend.map((t) => ({ ...t, label: t.date.slice(5) }));
  const months = new Map();
  for (const t of trend) {
    const key = t.date.slice(0, 7);
    const m = months.get(key) ?? { date: key, label: key, salesMinor: 0, orders: 0 };
    m.salesMinor += t.salesMinor;
    m.orders += t.orders;
    months.set(key, m);
  }
  return [...months.values()];
}
