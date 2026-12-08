/**
 * Client for the real /api/v1 authentication endpoints.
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

const AUDIENCE = 'customer';

export const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
export const authEnabled = apiBaseUrl !== '';

let accessToken = null;
let refreshInFlight = null;
const listeners = new Set();

/** Called with `true` after a successful refresh and `false` when the session could not be renewed. */
export const onSessionChange = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const notify = (signedIn) => listeners.forEach((fn) => fn(signedIn));

export const setAccessToken = (token) => { accessToken = token; };
export const hasAccessToken = () => accessToken !== null;

async function parse(response) {
  if (response.status === 204) return null;
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    /* non-JSON body */
  }
  if (response.ok) return payload?.data ?? null;
  const e = payload?.error;
  throw new ApiError(e?.code ?? 'REQUEST_FAILED', e?.message ?? 'Something went wrong. Please try again.', response.status, e?.fields ?? null);
}

async function send(path, { method = 'GET', body, token } = {}) {
  let response;
  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      method,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('NETWORK_ERROR', 'We could not reach the server. Check your connection and try again.', 0);
  }
  return parse(response);
}

/** Exchanges the refresh cookie for a new access token. Resolves to the session payload, or null if signed out. */
export function refreshSession() {
  refreshInFlight ??= send('/auth/refresh', { method: 'POST', body: { audience: AUDIENCE } })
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

/** Authenticated request. On 401 it refreshes once and retries once. */
export async function authedRequest(path, options = {}) {
  try {
    return await send(path, { ...options, token: accessToken });
  } catch (error) {
    if (error.status !== 401 || error.code === 'INVALID_CREDENTIALS') throw error;
    const renewed = await refreshSession();
    if (!renewed) throw error;
    return send(path, { ...options, token: accessToken });
  }
}

/** Unauthenticated call that may start a session (login, verify). Stores the access token when one is returned. */
export async function sessionRequest(path, body) {
  const data = await send(path, { method: 'POST', body });
  if (data?.accessToken) accessToken = data.accessToken;
  return data;
}

export const publicRequest = (path, options) => send(path, options);

export async function signOutRequest() {
  try {
    await send('/auth/logout', { method: 'POST', body: { audience: AUDIENCE } });
  } finally {
    accessToken = null;
  }
}
