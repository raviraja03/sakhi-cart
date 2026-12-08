import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

const need = (req) => {
  if (!req.auth) throw ApiError.unauthorized(); // authorize middleware must run after authenticate
  return req.auth;
};

/** The session must have been issued for one of these portals (customer, seller, admin). */
export const requireAudience = (...audiences) => (req, _res, next) => {
  if (!audiences.includes(need(req).audience)) throw ApiError.forbidden();
  next();
};

/** The user must hold at least one of these roles. */
export const requireRole = (...roles) => (req, _res, next) => {
  if (!roles.some((r) => need(req).roles.includes(r))) throw ApiError.forbidden();
  next();
};

/** The user must hold ALL of these platform permissions (granted through roles). */
export const requirePermission = (...permissions) => (req, _res, next) => {
  const held = new Set(need(req).permissions);
  if (!permissions.every((p) => held.has(p))) throw ApiError.forbidden();
  next();
};

/**
 * Seller tenant resolution. The seller is ALWAYS derived from the authenticated user's memberships, never from a request body
 * or path. A user who belongs to several sellers must pick one with the X-Seller-Id header, which is accepted only if it
 * matches one of their own active memberships. Sets req.seller = { id, role, permissions }.
 * `permission` is a seller permission (e.g. seller_products.manage); owners hold them all, staff only what the owner granted.
 */
export const requireSeller = ({ permission } = {}) => (req, _res, next) => {
  const auth = need(req);
  const active = auth.memberships.filter((m) => m.sellerStatus === 'ACTIVE');
  if (!active.length) throw new ApiError(403, 'SELLER_NOT_ACTIVE', 'Your seller account is not active.');

  const requested = req.get('x-seller-id');
  let membership;
  if (requested) {
    membership = active.find((m) => m.sellerId === requested);
    if (!membership) throw ApiError.forbidden();
  } else if (active.length === 1) {
    [membership] = active;
  } else {
    throw ApiError.badRequest('Choose a seller with the X-Seller-Id header.');
  }
  if (permission && !membership.permissions.includes(permission)) throw ApiError.forbidden();
  req.seller = { id: membership.sellerId, role: membership.role, permissions: membership.permissions };
  next();
};

/**
 * MFA readiness (TRD 7.2: SUPER_ADMIN is protected by MFA). Sessions record `mfa_verified_at`. Once enrolment and
 * verification exist, set ADMIN_MFA_REQUIRED=true and every admin route using this guard demands a verified session.
 */
export const requireMfaWhenEnabled = (req, _res, next) => {
  if (env.auth.adminMfaRequired && !need(req).mfaVerified) {
    throw new ApiError(403, 'MFA_REQUIRED', 'Multi-factor verification is required for this action.');
  }
  next();
};
