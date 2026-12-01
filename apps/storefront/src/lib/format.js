/**
 * Money is always stored as integer paise and formatted only at the UI edge.
 * Whole-rupee amounts render without decimals (₹1,299); otherwise two decimals.
 */
export function formatINR(paise) {
  if (typeof paise !== 'number' || Number.isNaN(paise)) return '';
  const rupees = paise / 100;
  const whole = Number.isInteger(rupees);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(rupees);
}

/** Whole-number discount percentage, or 0 when there is no real discount. */
export function discountPercent(pricePaise, comparePricePaise) {
  if (!comparePricePaise || comparePricePaise <= pricePaise) return 0;
  return Math.round(((comparePricePaise - pricePaise) / comparePricePaise) * 100);
}

export function formatWeight(grams) {
  if (!grams) return null;
  return grams >= 1000 ? `${Number((grams / 1000).toFixed(2))} kg` : `${grams} g`;
}

const dateTimeFormat = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const dateFormat = new Intl.DateTimeFormat('en-IN', { dateStyle: 'long' });

/** "30 Nov 2026, 6:58 pm" from an ISO string or Date. */
export const formatDateTime = (value) => dateTimeFormat.format(new Date(value));

/** "1 December 2026" from an ISO string, a Date, or a YYYY-MM-DD string (read as a local date, not UTC). */
export function formatDate(value) {
  const local = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split('-').map(Number) : null;
  return dateFormat.format(local ? new Date(local[0], local[1] - 1, local[2]) : new Date(value));
}
