import { apiBaseUrl } from '../auth/authClient.js';
import { ApiError } from './client.js';

/**
 * Public GET requests to the real API (/api/v1). Errors become ApiError with the server's code, message and field
 * details, so pages show the same messages and states as with the demo data. No credentials are sent: public data only.
 */
export async function apiGet(path, params) {
  const query = params ? toQuery(params) : '';
  let response;
  try {
    response = await fetch(`${apiBaseUrl}${path}${query ? `?${query}` : ''}`, { headers: { Accept: 'application/json' } });
  } catch {
    throw new ApiError('NETWORK_ERROR', 'We could not reach the server. Check your connection and try again.', 0);
  }
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    /* non-JSON body */
  }
  if (!response.ok) {
    const e = payload?.error;
    throw new ApiError(e?.code ?? 'REQUEST_FAILED', e?.message ?? 'Something went wrong. Please try again.', response.status, e?.fields ?? e?.details ?? null);
  }
  return payload?.data;
}

/** Repeated keys for lists (category=a&category=b), skipping empty values. */
export function toQuery(params) {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    for (const v of [].concat(value)) if (v !== undefined && v !== null && v !== '' && v !== false) q.append(key, String(v));
  }
  return q.toString();
}
