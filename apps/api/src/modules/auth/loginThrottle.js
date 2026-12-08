import { Op } from 'sequelize';
import { models } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { hashIdentifier } from './normalize.js';
import { LOGIN_LIMITS } from './policy.js';

/**
 * Brute-force protection for password login, keyed by identifier AND by IP, stored in PostgreSQL.
 * Unknown identifiers are counted the same as real ones. Failures only count since the last success.
 */
export async function assertNotThrottled({ identifier, ip }) {
  const since = new Date(Date.now() - LOGIN_LIMITS.windowSeconds * 1000);
  const idHash = hashIdentifier(identifier);

  const lastSuccess = await models.LoginAttempt.findOne({
    where: { identifierHash: idHash, succeeded: true, createdAt: { [Op.gt]: since } },
    order: [['createdAt', 'DESC']],
    attributes: ['createdAt'],
  });
  const failures = await models.LoginAttempt.count({
    where: { identifierHash: idHash, succeeded: false, createdAt: { [Op.gt]: lastSuccess?.createdAt ?? since } },
  });
  if (failures >= LOGIN_LIMITS.maxFailuresPerIdentifier) throw tooMany();

  if (ip) {
    const ipFailures = await models.LoginAttempt.count({ where: { ipAddress: ip, succeeded: false, createdAt: { [Op.gt]: since } } });
    if (ipFailures >= LOGIN_LIMITS.maxFailuresPerIp) throw tooMany();
  }
}

const tooMany = () =>
  new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Too many failed sign-in attempts. Please wait 15 minutes or sign in with a one-time code.');

export const recordLoginAttempt = ({ identifier, ip, succeeded }) =>
  models.LoginAttempt.create({ identifierHash: hashIdentifier(identifier), ipAddress: ip ?? null, succeeded });
