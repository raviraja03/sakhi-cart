import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';

const ISSUER = 'sakhi-cart-api';

/** Short-lived access token. It names the user and session only: roles and permissions are always read from the database. */
export function signAccessToken({ userId, sessionId, audience }) {
  return jwt.sign({ sid: sessionId, aud: audience }, env.auth.accessSecret, {
    algorithm: 'HS256',
    issuer: ISSUER,
    subject: userId,
    expiresIn: env.auth.accessTtlSeconds,
  });
}

export function verifyAccessToken(token) {
  try {
    const payload = jwt.verify(token, env.auth.accessSecret, { algorithms: ['HS256'], issuer: ISSUER });
    if (!payload.sub || !payload.sid || !payload.aud) throw new Error('incomplete claims');
    return payload;
  } catch (error) {
    if (error.name === 'TokenExpiredError') throw new ApiError(401, 'TOKEN_EXPIRED', 'Your session has expired. Please refresh it.');
    throw ApiError.unauthorized('Invalid authentication token.');
  }
}

/** Opaque, random, single-use refresh token. Only its SHA-256 hash is stored. */
export const generateRefreshToken = () => randomBytes(32).toString('base64url');
export const hashRefreshToken = (token) => createHash('sha256').update(token).digest('hex');
