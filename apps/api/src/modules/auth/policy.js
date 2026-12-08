// Authentication policy in one place. Numbers here are engineering defaults, not business decisions; change deliberately.
const DAY = 86_400;

/** Refresh-session lifetimes in seconds. `absolute` cannot be extended by rotation. */
export const SESSION_POLICY = {
  customer: { idleSeconds: 30 * DAY, absoluteSeconds: 90 * DAY },
  seller: { idleSeconds: 7 * DAY, absoluteSeconds: 30 * DAY },
  admin: { idleSeconds: 8 * 3600, absoluteSeconds: 12 * 3600 },
};

export const AUDIENCES = Object.keys(SESSION_POLICY); // customer | seller | admin

/** Password-login throttling (database backed, so it holds across API instances). */
export const LOGIN_LIMITS = {
  windowSeconds: 15 * 60,
  maxFailuresPerIdentifier: 5,
  maxFailuresPerIp: 30,
};

export const OTP_POLICY = {
  ttlSeconds: 5 * 60,
  maxAttempts: 5,
  resendCooldownSeconds: 60,
  maxPerDestinationPerHour: 5,
  maxPerIpPerHour: 20,
  digits: 6,
};

/** bcrypt only reads the first 72 bytes, so longer passwords are rejected instead of silently truncated. */
export const PASSWORD_RULES = {
  customer: { min: 10, maxBytes: 72 },
  staff: { min: 12, maxBytes: 72 },
};

/** A second rotation of the same refresh token inside this window is treated as a double-submit (two tabs), not theft. */
export const REFRESH_REUSE_GRACE_SECONDS = 10;

export const REFRESH_COOKIE_PATH = '/api/v1/auth';
export const refreshCookieName = (audience) => `sc_rt_${audience}`;
export const MAX_ADDRESSES = 10;
