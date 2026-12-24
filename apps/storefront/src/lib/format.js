import { getLocale } from '../i18n/langStore.js';

/**
 * Money is always stored as integer paise and formatted only at the UI edge.
 * Whole-rupee amounts render without decimals (₹1,299); otherwise two decimals.
 */
export function formatINR(paise) {
  if (typeof paise !== 'number' || Number.isNaN(paise)) return '';
  const rupees = paise / 100;
  const whole = Number.isInteger(rupees);
  return new Intl.NumberFormat(getLocale(), {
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

// Formatters follow the visitor's language (hi-IN: "1 दिसंबर 2026"; en-IN: "1 December 2026"). Digits stay Latin in both,
// as Indian commerce sites and payment pages show them. Cached per locale.
const formatters = new Map();
function formatter(kind, options) {
  const locale = getLocale();
  const key = `${kind}:${locale}`;
  if (!formatters.has(key)) formatters.set(key, new Intl.DateTimeFormat(locale, options));
  return formatters.get(key);
}

/** "30 Nov 2026, 6:58 pm" from an ISO string or Date. */
export const formatDateTime = (value) => formatter('datetime', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));

/** "1 December 2026" from an ISO string, a Date, or a YYYY-MM-DD string (read as a local date, not UTC). */
export function formatDate(value) {
  const local = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split('-').map(Number) : null;
  return formatter('date', { dateStyle: 'long' }).format(local ? new Date(local[0], local[1] - 1, local[2]) : new Date(value));
}
