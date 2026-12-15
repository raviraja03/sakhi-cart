const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 });
const inrCompact = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', notation: 'compact', maximumFractionDigits: 1 });
const num = new Intl.NumberFormat('en-IN');
const dateTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });
const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });

/** Integer paise to rupees text. */
export const money = (paise) => (paise === null || paise === undefined ? '—' : inr.format(Number(paise) / 100));
export const moneyCompact = (paise) => (paise === null || paise === undefined ? '—' : inrCompact.format(Number(paise) / 100));
export const count = (n) => (n === null || n === undefined ? '—' : num.format(n));
export const formatDateTime = (v) => (v ? dateTime.format(new Date(v)) : '—');
export const formatDate = (v) => (v ? date.format(new Date(v)) : '—');
export const label = (code) => (code ? code.toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : '—');
/** Rupees typed by a person to integer paise, or null. */
export function toPaise(value) {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number(String(value).replace(/[,\s₹]/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}
export const cn = (...parts) => parts.flat().filter(Boolean).join(' ');
