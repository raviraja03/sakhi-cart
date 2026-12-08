import { env } from '../../config/env.js';
import { REFRESH_COOKIE_PATH, SESSION_POLICY, refreshCookieName } from './policy.js';

/**
 * The refresh token lives only in an HttpOnly cookie, scoped to the auth routes, never readable by JavaScript.
 * SameSite=Strict plus the Origin check (middleware/trustedOrigin.js) protects the cookie-authenticated endpoints from CSRF.
 * One cookie per portal, so a customer, seller and admin session can coexist in one browser without overwriting each other.
 */
const base = () => ({ httpOnly: true, secure: env.isProduction, sameSite: 'strict', path: REFRESH_COOKIE_PATH });

export const setRefreshCookie = (res, audience, token) =>
  res.cookie(refreshCookieName(audience), token, { ...base(), maxAge: SESSION_POLICY[audience].idleSeconds * 1000 });

export const clearRefreshCookie = (res, audience) => res.clearCookie(refreshCookieName(audience), base());

export const readRefreshCookie = (req, audience) => req.cookies?.[refreshCookieName(audience)];
