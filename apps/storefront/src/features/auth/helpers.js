import { getLang } from '../../i18n/langStore.js';
import { getT } from '../../i18n/useT.js';

/** Only follow redirects to a path on this site. Blocks "//evil.example" and "https://evil.example" open redirects. */
export function safeRedirect(path, fallback = '/account/profile') {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || path.includes('\\')) return fallback;
  return path;
}

/** A readable sentence for a failed request, including field problems the API reported. */
export function errorText(error) {
  const fields = error?.details && typeof error.details === 'object' ? Object.values(error.details) : [];
  if (fields.length) return fields.join(' ');
  return error?.message || getT(getLang())('account.genericError');
}

/** "a@b.co" is an e-mail, anything else is treated as a mobile number. */
export const contactKind = (value) => (String(value).includes('@') ? 'email' : 'phone');
