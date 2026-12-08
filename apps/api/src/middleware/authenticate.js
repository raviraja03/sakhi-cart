import { Op } from 'sequelize';
import { models } from '../db/models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { loadPrincipal } from '../modules/auth/principal.js';
import { verifyAccessToken } from '../modules/auth/tokens.js';

const TOUCH_INTERVAL_MS = 60_000;

function bearerToken(req) {
  const header = req.get('authorization');
  if (!header) return null;
  const [scheme, token, extra] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token || extra) throw ApiError.unauthorized('Invalid authentication header.');
  return token;
}

async function resolveAuth(token) {
  const claims = verifyAccessToken(token);
  const session = await models.UserSession.findByPk(claims.sid);
  const now = new Date();
  // The session row is the source of truth: logout, revocation, suspension and password change take effect at once.
  if (!session || session.userId !== claims.sub || session.audience !== claims.aud || session.revokedAt || session.absoluteExpiresAt <= now) {
    throw new ApiError(401, 'SESSION_REVOKED', 'Your session has ended. Please sign in again.');
  }
  const principal = await loadPrincipal(claims.sub);
  if (!principal || principal.user.status !== 'ACTIVE') throw new ApiError(401, 'SESSION_REVOKED', 'Your session has ended. Please sign in again.');

  if (!session.lastUsedAt || now - session.lastUsedAt > TOUCH_INTERVAL_MS) {
    models.UserSession.update({ lastUsedAt: now }, { where: { id: session.id, [Op.or]: [{ lastUsedAt: null }, { lastUsedAt: { [Op.lt]: new Date(now - TOUCH_INTERVAL_MS) } }] } }).catch(() => {});
  }
  return {
    userId: principal.user.id,
    sessionId: session.id,
    audience: session.audience,
    mfaVerified: Boolean(session.mfaVerifiedAt),
    roles: principal.roles,
    permissions: principal.permissions,
    memberships: principal.memberships,
    user: principal.user,
  };
}

/** Requires a valid access token for an active session. Sets req.auth. */
export async function authenticate(req, _res, next) {
  const token = bearerToken(req);
  if (!token) throw ApiError.unauthorized();
  req.auth = await resolveAuth(token);
  next();
}

/** Like authenticate, but anonymous requests pass with req.auth undefined. A bad token is still rejected. */
export async function optionalAuthenticate(req, _res, next) {
  const token = bearerToken(req);
  if (token) req.auth = await resolveAuth(token);
  next();
}
