import { Op } from 'sequelize';
import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { recordAudit } from '../audit/audit.service.js';
import { checkAudience, loadPrincipal } from './principal.js';
import { REFRESH_REUSE_GRACE_SECONDS, SESSION_POLICY } from './policy.js';
import { generateRefreshToken, hashRefreshToken, signAccessToken } from './tokens.js';
import { env } from '../../config/env.js';

const plusSeconds = (date, seconds) => new Date(date.getTime() + seconds * 1000);

/** Opens a new session (and a new rotation family) and returns the tokens to hand to the client. */
export async function createSession({ userId, audience, ip, userAgent, mfaVerified = false }, { transaction } = {}) {
  const policy = SESSION_POLICY[audience];
  const now = new Date();
  const refreshToken = generateRefreshToken();
  const session = await models.UserSession.create(
    {
      userId,
      audience,
      refreshTokenHash: hashRefreshToken(refreshToken),
      userAgent: userAgent?.slice(0, 300),
      ipAddress: ip ?? null,
      expiresAt: plusSeconds(now, policy.idleSeconds),
      absoluteExpiresAt: plusSeconds(now, policy.absoluteSeconds),
      mfaVerifiedAt: mfaVerified ? now : null,
      lastUsedAt: now,
    },
    { transaction },
  );
  return buildTokens(session, refreshToken);
}

function buildTokens(session, refreshToken) {
  return {
    session,
    refreshToken,
    accessToken: signAccessToken({ userId: session.userId, sessionId: session.id, audience: session.audience }),
    expiresIn: env.auth.accessTtlSeconds,
  };
}

/**
 * Exchanges a refresh token for a new one. The old token is revoked in the same transaction (single use).
 * Presenting an already-rotated token after the grace window means it leaked: the whole family is revoked.
 */
export async function rotateRefreshToken({ refreshToken, audience, ip, userAgent, req }) {
  const hash = hashRefreshToken(refreshToken);
  let reuseDetected = null;

  const result = await sequelize.transaction(async (transaction) => {
    const old = await models.UserSession.findOne({
      where: { refreshTokenHash: hash },
      lock: transaction.LOCK.UPDATE,
      transaction,
    });
    if (!old || old.audience !== audience) throw new ApiError(401, 'INVALID_REFRESH_TOKEN', 'Please sign in again.');

    const now = new Date();
    if (old.revokedAt) {
      if (old.revokedReason === 'ROTATED') {
        const age = (now - old.revokedAt) / 1000;
        if (age > REFRESH_REUSE_GRACE_SECONDS) reuseDetected = old;
      }
      throw new ApiError(401, 'INVALID_REFRESH_TOKEN', 'Please sign in again.');
    }
    if (old.expiresAt <= now || old.absoluteExpiresAt <= now) {
      await old.update({ revokedAt: now, revokedReason: 'EXPIRED' }, { transaction });
      throw new ApiError(401, 'SESSION_EXPIRED', 'Your session has expired. Please sign in again.');
    }

    // Authorisation is re-checked on every rotation, so a suspended user or seller cannot keep a session alive.
    const principal = await loadPrincipal(old.userId, { transaction });
    if (!principal || !checkAudience(principal, audience).ok) {
      await old.update({ revokedAt: now, revokedReason: 'ADMIN' }, { transaction });
      throw new ApiError(401, 'INVALID_REFRESH_TOKEN', 'Please sign in again.');
    }

    const policy = SESSION_POLICY[audience];
    const nextRefresh = generateRefreshToken();
    const next = await models.UserSession.create(
      {
        userId: old.userId,
        audience,
        familyId: old.familyId,
        refreshTokenHash: hashRefreshToken(nextRefresh),
        userAgent: userAgent?.slice(0, 300),
        ipAddress: ip ?? null,
        expiresAt: new Date(Math.min(plusSeconds(now, policy.idleSeconds).getTime(), old.absoluteExpiresAt.getTime())),
        absoluteExpiresAt: old.absoluteExpiresAt,
        mfaVerifiedAt: old.mfaVerifiedAt,
        lastUsedAt: now,
      },
      { transaction },
    );
    await old.update({ revokedAt: now, revokedReason: 'ROTATED', replacedBy: next.id }, { transaction });
    return { tokens: buildTokens(next, nextRefresh), principal };
  }).catch(async (error) => {
    if (reuseDetected) await handleReuse(reuseDetected, req);
    throw error;
  });
  return result;
}

async function handleReuse(session, req) {
  await revokeFamily(session.familyId, 'REUSE_DETECTED');
  await recordAudit(req, {
    action: 'auth.refresh_token_reuse_detected',
    entityType: 'user_session',
    entityId: session.id,
    actor: { userId: session.userId, roles: [] },
    after: { familyId: session.familyId },
  });
}

const activeFilter = { revokedAt: null };

export async function revokeFamily(familyId, reason) {
  const [count] = await models.UserSession.update({ revokedAt: new Date(), revokedReason: reason }, { where: { familyId, ...activeFilter } });
  return count;
}

export async function revokeSessionById(sessionId, reason, { userId } = {}) {
  const where = { id: sessionId, ...activeFilter, ...(userId ? { userId } : {}) };
  const [count] = await models.UserSession.update({ revokedAt: new Date(), revokedReason: reason }, { where });
  return count;
}

/** Revokes every active session of a user (optionally only some portals, optionally keeping one session). */
export async function revokeAllSessions(userId, reason, { exceptSessionId, audiences, transaction } = {}) {
  const where = {
    userId,
    ...activeFilter,
    ...(exceptSessionId ? { id: { [Op.ne]: exceptSessionId } } : {}),
    ...(audiences ? { audience: audiences } : {}),
  };
  const [count] = await models.UserSession.update({ revokedAt: new Date(), revokedReason: reason }, { where, transaction });
  return count;
}

export async function revokeByRefreshToken(refreshToken, audience) {
  const [count] = await models.UserSession.update(
    { revokedAt: new Date(), revokedReason: 'LOGOUT' },
    { where: { refreshTokenHash: hashRefreshToken(refreshToken), audience, ...activeFilter } },
  );
  return count;
}

export function listActiveSessions(userId) {
  return models.UserSession.findAll({
    where: { userId, revokedAt: null, expiresAt: { [Op.gt]: new Date() }, absoluteExpiresAt: { [Op.gt]: new Date() } },
    order: [['lastUsedAt', 'DESC']],
  });
}
