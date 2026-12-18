/**
 * Client for the admin API. The access token lives in module memory only (never storage readable by scripts); the refresh
 * token is an HttpOnly cookie that this code never sees. Concurrent 401s share one refresh. The server enforces every
 * permission: hiding a menu item here is a convenience, not security.
 */
export const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(code, message, status = 500, details = null) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

let accessToken = null;
let refreshInFlight = null;
const listeners = new Set();
export const onSessionEnd = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const setAccessToken = (t) => { accessToken = t; };

async function parse(response, withMeta) {
  if (response.status === 204) return null;
  let payload = null;
  try { payload = await response.json(); } catch { /* not JSON */ }
  if (response.ok) return withMeta ? { data: payload?.data ?? null, meta: payload?.meta ?? {} } : payload?.data ?? null;
  const e = payload?.error;
  throw new ApiError(e?.code ?? 'REQUEST_FAILED', e?.message ?? 'Something went wrong. Please try again.', response.status, e?.fields ?? e?.details ?? null);
}

async function raw(path, { method = 'GET', body, token, query, headers } = {}) {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const qs = query ? toQuery(query) : '';
  try {
    return await fetch(`${apiBaseUrl}${path}${qs ? `?${qs}` : ''}`, {
      method,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(body !== undefined && !isForm && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
        ...headers,
      },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('NETWORK_ERROR', 'We could not reach the server. Check your connection and try again.', 0);
  }
}

/** Query string with repeated keys for arrays; empty values are skipped. */
export function toQuery(params) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) for (const x of [].concat(v)) if (x !== undefined && x !== null && x !== '') q.append(k, String(x));
  return q.toString();
}

export function refreshSession() {
  refreshInFlight ??= raw('/auth/refresh', { method: 'POST', body: { audience: 'admin' } })
    .then((r) => parse(r))
    .then((data) => { accessToken = data.accessToken; return data; })
    .catch((error) => {
      accessToken = null;
      if (error.status === 401 || error.status === 403) { listeners.forEach((fn) => fn()); return null; }
      throw error;
    })
    .finally(() => { refreshInFlight = null; });
  return refreshInFlight;
}

async function withRefresh(attempt) {
  try {
    return await attempt(accessToken);
  } catch (error) {
    if (error.status !== 401 || error.code === 'INVALID_CREDENTIALS') throw error;
    if (!(await refreshSession())) throw error;
    return attempt(accessToken);
  }
}

/** Authenticated request. options: method, body, query, withMeta (resolve to { data, meta } for pagination). */
export const request = (path, options = {}) => withRefresh(async (token) => parse(await raw(path, { ...options, token }), options.withMeta));

/** Authenticated file download (CSV, XLSX, private documents). Resolves to { blob, filename }. */
export const download = (path, query) =>
  withRefresh(async (token) => {
    const response = await raw(path, { token, query });
    if (!response.ok) await parse(response);
    const disposition = response.headers.get('Content-Disposition') ?? '';
    const match = /filename\*=UTF-8''([^;]+)/i.exec(disposition) ?? /filename="([^"]+)"/i.exec(disposition);
    return { blob: await response.blob(), filename: match ? decodeURIComponent(match[1]) : 'download' };
  });

export function saveFile({ blob, filename }) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function login(identifier, password) {
  const data = await parse(await raw('/auth/admin/login', { method: 'POST', body: { identifier, password } }));
  accessToken = data.accessToken;
  return data;
}

export async function logout() {
  try { await parse(await raw('/auth/logout', { method: 'POST', body: { audience: 'admin' }, token: accessToken })); } finally { accessToken = null; }
}

/** Plain-language message for an error from this client. */
export function errorText(error) {
  if (!error) return '';
  if (error.status === 403) return error.message || 'You do not have permission to do this.';
  return error.message || 'Something went wrong. Please try again.';
}

/** Field errors from a VALIDATION_ERROR response, as { field: message }. */
export const fieldErrors = (error) => (error?.code === 'VALIDATION_ERROR' && error.details && typeof error.details === 'object' ? error.details : {});
