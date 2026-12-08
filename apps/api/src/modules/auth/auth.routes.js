import { Router } from 'express';
import { env } from '../../config/env.js';
import { authenticate } from '../../middleware/authenticate.js';
import { createRateLimiter } from '../../middleware/security.js';
import { requireTrustedOrigin } from '../../middleware/trustedOrigin.js';
import { validate } from '../../middleware/validate.js';
import { ApiError } from '../../utils/ApiError.js';
import { ok } from '../../utils/response.js';
import { recordAudit } from '../audit/audit.service.js';
import { loginBody, otpSendBody, otpVerifyBody, registerBody, sellerRegisterBody, sessionBody } from './auth.schemas.js';
import { loginWithPassword, registerCustomer, registerSeller, requestLoginOtp, verifyOtpAndSignIn } from './auth.service.js';
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from './cookies.js';
import { toPrincipalSummary } from './principal.js';
import { revokeAllSessions, revokeByRefreshToken, rotateRefreshToken } from './sessions.service.js';

export const authRouter = Router();

// Per-IP limits sit in front of the database-backed per-identifier and per-destination limits. Generous in tests only.
const limit = (windowMs, max) => createRateLimiter({ windowMs, limit: env.isTest ? 100_000 : max });
const loginLimiter = limit(15 * 60_000, 40);
const registerLimiter = limit(60 * 60_000, 20);
const otpLimiter = limit(60 * 60_000, 40);
const refreshLimiter = limit(60_000, 60);

const ctxOf = (req) => ({ ip: req.ip, userAgent: req.get('user-agent'), req });

function sessionResponse(req, res, audience, { tokens, user }, extra = {}) {
  setRefreshCookie(res, audience, tokens.refreshToken);
  return ok(req, res, { tokenType: 'Bearer', accessToken: tokens.accessToken, expiresIn: tokens.expiresIn, user, ...extra });
}

const accepted = (req, res, data) => ok(req, res, data, {}, 202);

// ---- Registration ---------------------------------------------------------------------------------------------------
authRouter.post('/auth/register', registerLimiter, validate({ body: registerBody }), async (req, res) => {
  accepted(req, res, await registerCustomer(req.valid.body, ctxOf(req)));
});

authRouter.post('/auth/seller/register', registerLimiter, validate({ body: sellerRegisterBody }), async (req, res) => {
  accepted(req, res, await registerSeller(req.valid.body, ctxOf(req)));
});

// ---- Password sign-in, one endpoint per portal ----------------------------------------------------------------------
for (const [path, audience] of [['/auth/login', 'customer'], ['/auth/seller/login', 'seller'], ['/auth/admin/login', 'admin']]) {
  authRouter.post(path, loginLimiter, validate({ body: loginBody }), async (req, res) => {
    const { identifier, password } = req.valid.body;
    const result = await loginWithPassword({ identifier, password, audience }, ctxOf(req));
    sessionResponse(req, res, audience, result);
  });
}

// ---- One-time codes (customers and sellers; staff use passwords) ----------------------------------------------------
authRouter.post('/auth/otp/send', otpLimiter, validate({ body: otpSendBody }), async (req, res) => {
  const { destination, audience } = req.valid.body;
  await requestLoginOtp({ destination, audience }, ctxOf(req));
  accepted(req, res, { message: 'If an account exists, a code has been sent.' });
});

authRouter.post('/auth/otp/verify', otpLimiter, validate({ body: otpVerifyBody }), async (req, res) => {
  const { audience, ...input } = req.valid.body;
  const result = await verifyOtpAndSignIn({ ...input, audience }, ctxOf(req));
  if (!result.signedIn) return ok(req, res, { verified: true, signedIn: false, reason: result.reason });
  sessionResponse(req, res, audience, result, { verified: true, signedIn: true });
});

// ---- Session lifecycle (cookie based, so protected against cross-site requests) -------------------------------------
authRouter.post('/auth/refresh', refreshLimiter, requireTrustedOrigin, validate({ body: sessionBody }), async (req, res) => {
  const { audience } = req.valid.body;
  const refreshToken = readRefreshCookie(req, audience);
  if (!refreshToken) throw new ApiError(401, 'INVALID_REFRESH_TOKEN', 'Please sign in again.');
  try {
    const { tokens, principal } = await rotateRefreshToken({ refreshToken, audience, ip: req.ip, userAgent: req.get('user-agent'), req });
    sessionResponse(req, res, audience, { tokens, user: toPrincipalSummary(principal) });
  } catch (error) {
    clearRefreshCookie(res, audience);
    throw error;
  }
});

authRouter.post('/auth/logout', requireTrustedOrigin, validate({ body: sessionBody }), async (req, res) => {
  const { audience } = req.valid.body;
  const refreshToken = readRefreshCookie(req, audience);
  if (refreshToken) await revokeByRefreshToken(refreshToken, audience);
  clearRefreshCookie(res, audience);
  res.status(204).end(); // idempotent: signing out twice is not an error
});

authRouter.post('/auth/logout-all', authenticate, async (req, res) => {
  const count = await revokeAllSessions(req.auth.userId, 'LOGOUT_ALL');
  await recordAudit(req, { action: 'auth.logout_all', entityType: 'user', entityId: req.auth.userId, after: { sessionsRevoked: count } });
  clearRefreshCookie(res, req.auth.audience);
  ok(req, res, { sessionsRevoked: count });
});

