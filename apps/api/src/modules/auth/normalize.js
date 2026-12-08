import { createHash } from 'node:crypto';

export const normalizeEmail = (value) => value.trim().toLowerCase();

/** Accepts +91XXXXXXXXXX, 91XXXXXXXXXX, 10-digit Indian mobiles and other E.164 numbers; returns E.164 or null. */
export function normalizePhone(value) {
  const compact = String(value).replace(/[\s()-]/g, '');
  if (/^[6-9]\d{9}$/.test(compact)) return `+91${compact}`;
  if (/^91[6-9]\d{9}$/.test(compact)) return `+${compact}`;
  if (/^\+[1-9]\d{7,14}$/.test(compact)) return compact;
  return null;
}

/** Splits a login identifier into { type, value } or null when it is neither an e-mail nor a phone number. */
export function parseIdentifier(raw) {
  const value = String(raw).trim();
  if (value.includes('@')) {
    const email = normalizeEmail(value);
    return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? { type: 'email', value: email } : null;
  }
  const phone = normalizePhone(value);
  return phone ? { type: 'phone', value: phone } : null;
}

export const maskDestination = ({ type, value }) =>
  type === 'email' ? value.replace(/^(.).*(@.*)$/, '$1***$2') : `${value.slice(0, 3)}******${value.slice(-2)}`;

/** Stable hash used to key throttling without storing the identifier itself. */
export const hashIdentifier = (value) => createHash('sha256').update(String(value).toLowerCase()).digest('hex');

export function slugify(text) {
  return String(text)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'seller';
}
