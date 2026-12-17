/**
 * Client for the real /api/v1 authentication endpoints. One client per portal (customer, seller, admin): each keeps its
 * own access token and talks to its own refresh cookie, so being signed in to one never signs you in to another.
 *
 * Security model:
 *  - The short-lived access token is kept in module memory only: never localStorage, sessionStorage or a cookie
 *    readable by scripts, so an XSS bug cannot copy it for later use.
 *  - The refresh token lives in an HttpOnly cookie that JavaScript cannot see. This client only ever asks the server
 *    to use it (`credentials: 'include'`).
 *  - Concurrent 401s share one refresh call (single flight) so a rotated token is never replayed.
 *  - None of this is an authorisation boundary. The API re-checks every request; hiding a route in the UI is only
 *    a convenience.
 *
 * Auth is OFF unless VITE_API_BASE_URL is set, so the Milestone 1 demo keeps working with no backend.
 */
import { ApiError } from '../api/client.js';

export const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
export const authEnabled = apiBaseUrl !== '';

const LOGIN_PATH = { customer: '/auth/login', seller: '/auth/seller/login', admin: '/auth/admin/login' };

async function parse(response, withMeta = false) {
  if (response.status === 204) return null;
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    /* non-JSON body */
  }
  if (response.ok) return withMeta ? { data: payload?.data ?? null, meta: payload?.meta ?? {} } : payload?.data ?? null;
  const e = payload?.error;
  throw new ApiError(e?.code ?? 'REQUEST_FAILED', e?.message ?? 'Something went wrong. Please try again.', response.status, e?.fields ?? e?.details ?? null);
}

async function rawFetch(path, { method = 'GET', body, token, headers: extra } = {}) {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  try {
    return await fetch(`${apiBaseUrl}${path}`, {
      method,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        // For a FormData body the browser must set the multipart boundary itself.
        ...(body !== undefined && !isForm && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
        ...extra, // e.g. Idempotency-Key
      },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('NETWORK_ERROR', 'We could not reach the server. Check your connection and try again.', 0);
  }
}

/** Resolves to the response data, or to { data, meta } when options.withMeta is set (for pagination). */
const send = async (path, options) => parse(await rawFetch(path, options), options?.withMeta);

export function createAuthClient(audience) {
  let accessToken = null;
  let refreshInFlight = null;
  const listeners = new Set();
  const notify = (signedIn) => listeners.forEach((fn) => fn(signedIn));

  /** Exchanges the refresh cookie for a new access token. Resolves to the session payload, or null if signed out. */
  function refreshSession() {
    refreshInFlight ??= send('/auth/refresh', { method: 'POST', body: { audience } })
      .then((data) => {
        accessToken = data.accessToken;
        notify(true);
        return data;
      })
      .catch((error) => {
        accessToken = null;
        if (error.status === 401 || error.status === 403) {
          notify(false);
          return null;
        }
        throw error; // network or server trouble: keep the user's state, let the caller decide
      })
      .finally(() => {
        refreshInFlight = null;
      });
    return refreshInFlight;
  }

  /** Runs `attempt(token)`; on a 401 it refreshes once and tries once more. */
  async function withRefresh(attempt) {
    try {
      return await attempt(accessToken);
    } catch (error) {
      if (error.status !== 401 || error.code === 'INVALID_CREDENTIALS') throw error;
      const renewed = await refreshSession();
      if (!renewed) throw error;
      return attempt(accessToken);
    }
  }

  return {
    audience,
    loginPath: LOGIN_PATH[audience],
    refreshSession,
    onSessionChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    setAccessToken(token) {
      accessToken = token;
    },
    hasAccessToken: () => accessToken !== null,
    /** Authenticated JSON (or FormData) request. */
    authedRequest: (path, options = {}) => withRefresh((token) => send(path, { ...options, token })),
    /** Authenticated file download. Resolves to { blob, filename }. The token travels in a header, so a plain link cannot be used. */
    download: (path) =>
      withRefresh(async (token) => {
        const response = await rawFetch(path, { token });
        if (!response.ok) await parse(response);
        const match = /filename\*=UTF-8''([^;]+)/i.exec(response.headers.get('Content-Disposition') ?? '');
        return { blob: await response.blob(), filename: match ? decodeURIComponent(match[1]) : 'document' };
      }),
    /** Unauthenticated call that may start a session (login, verify). Stores the access token when one is returned. */
    async sessionRequest(path, body) {
      const data = await send(path, { method: 'POST', body });
      if (data?.accessToken) accessToken = data.accessToken;
      return data;
    },
    publicRequest: (path, options) => send(path, options),
    async signOutRequest() {
      try {
        await send('/auth/logout', { method: 'POST', body: { audience } });
      } finally {
        accessToken = null;
      }
    },
  };
}

export const customerClient = createAuthClient('customer');
export const sellerClient = createAuthClient('seller');
export const adminClient = createAuthClient('admin');

// The customer client's functions are also exported by name (the original, customer-only API).
export const {
  refreshSession, onSessionChange, setAccessToken, hasAccessToken, authedRequest, sessionRequest, publicRequest, signOutRequest,
} = customerClient;
