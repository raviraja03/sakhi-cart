import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { Op } from 'sequelize';
import { env } from '../../config/env.js';
import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { sendOtp } from '../notifications/notify.service.js';
import { OTP_POLICY } from './policy.js';

const hmac = (purpose, destination, code) =>
  createHmac('sha256', env.auth.otpSecret).update(`${purpose}|${destination}|${code}`).digest('hex');

const safeEqualHex = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));

const secondsAgo = (s) => new Date(Date.now() - s * 1000);
const channelFor = (type) => (type === 'email' ? 'EMAIL' : 'SMS');

/**
 * Creates a one-time code and (when `deliver` is true) sends it. Rate limits are enforced from the database so they
 * hold across API instances and restarts: a cooldown per destination, an hourly cap per destination and an hourly cap per IP.
 * When `deliver` is false (the account does not exist) the same bookkeeping happens and nothing is sent, so the caller's
 * behaviour is identical and cannot be used to discover which accounts exist.
 */
export async function issueOtp({ purpose, destination, ip, deliver }) {
  const hourAgo = secondsAgo(3600);

  const recent = await models.OtpCode.findAll({
    where: { destination: destination.value, purpose, createdAt: { [Op.gt]: hourAgo } },
    order: [['createdAt', 'DESC']],
    attributes: ['createdAt'],
  });
  const last = recent[0]?.createdAt;
  if (last && Date.now() - last.getTime() < OTP_POLICY.resendCooldownSeconds * 1000) {
    throw ApiError.tooMany(`Please wait ${OTP_POLICY.resendCooldownSeconds} seconds before requesting another code.`);
  }
  if (recent.length >= OTP_POLICY.maxPerDestinationPerHour) {
    throw ApiError.tooMany('Too many codes requested for this number or address. Please try again later.');
  }
  if (ip) {
    const fromIp = await models.OtpCode.count({ where: { ipAddress: ip, createdAt: { [Op.gt]: hourAgo } } });
    if (fromIp >= OTP_POLICY.maxPerIpPerHour) throw ApiError.tooMany('Too many codes requested. Please try again later.');
  }

  const code = String(randomInt(0, 10 ** OTP_POLICY.digits)).padStart(OTP_POLICY.digits, '0');
  const row = await models.OtpCode.create({
    purpose,
    channel: channelFor(destination.type),
    destination: destination.value,
    codeHmac: hmac(purpose, destination.value, code),
    maxAttempts: OTP_POLICY.maxAttempts,
    expiresAt: new Date(Date.now() + OTP_POLICY.ttlSeconds * 1000),
    ipAddress: ip ?? null,
  });
  if (deliver) {
    try {
      await sendOtp({ channel: row.channel, destination: destination.value, code, purpose, minutes: Math.round(OTP_POLICY.ttlSeconds / 60) });
    } catch (error) {
      await row.destroy(); // an undelivered code must not count against the user's quota
      throw error;
    }
  }
}

const INVALID = () => ApiError.unprocessable('That code is invalid or has expired.');

/** Checks a submitted code. Consumes it on success. Every wrong guess counts; after maxAttempts the code is dead. */
export async function verifyOtp({ purpose, destination, code }) {
  const candidate = await models.OtpCode.findOne({
    where: { purpose, destination: destination.value, consumedAt: null, expiresAt: { [Op.gt]: new Date() } },
    order: [['createdAt', 'DESC']],
  });
  if (!candidate) throw INVALID();

  // Atomic increment guards against parallel guessing: at most maxAttempts guesses can ever be evaluated.
  const [rows] = await sequelize.query(
    `UPDATE otp_codes SET attempts = attempts + 1
      WHERE id = :id AND consumed_at IS NULL AND attempts < max_attempts RETURNING code_hmac`,
    { replacements: { id: candidate.id } },
  );
  if (!rows.length) throw INVALID();

  if (!safeEqualHex(rows[0].code_hmac, hmac(purpose, destination.value, code))) throw INVALID();

  const [consumed] = await sequelize.query(
    'UPDATE otp_codes SET consumed_at = now() WHERE id = :id AND consumed_at IS NULL RETURNING id',
    { replacements: { id: candidate.id } },
  );
  if (!consumed.length) throw INVALID(); // lost a race with a parallel verification: single use
}
