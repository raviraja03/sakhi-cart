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
  const membership = pickMembership(req, active);
  if (permission && !membership.permissions.includes(permission)) throw ApiError.forbidden();
  req.seller = { id: membership.sellerId, role: membership.role, permissions: membership.permissions };
  next();
};

/** Chooses the membership for this request: the only one, or the one named in X-Seller-Id if it is the caller's own. */
function pickMembership(req, candidates) {
  const requested = req.get('x-seller-id');
  if (requested) {
    const found = candidates.find((m) => m.sellerId === requested);
    if (!found) throw ApiError.forbidden();
    return found;
  }
  if (candidates.length === 1) return candidates[0];
  throw ApiError.badRequest('Choose a seller with the X-Seller-Id header.');
}

/**
 * For the onboarding screens: the caller's own seller account whatever its state (applying, active or suspended), so an
 * applicant can see and finish their application before they are approved. It grants NO seller-portal permissions:
 * business routes still use requireSeller(), which needs an ACTIVE seller. ownerOnly keeps staff out of the application.
 */
export const requireSellerAccount = ({ ownerOnly = false } = {}) => (req, _res, next) => {
  const auth = need(req);
  const usable = auth.memberships.filter((m) => m.sellerStatus !== 'CLOSED' && (!ownerOnly || m.role === 'OWNER'));
  if (!usable.length) throw ApiError.forbidden();
  const membership = pickMembership(req, usable);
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
