import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { ApiError } from '../utils/ApiError.js';

/**
 * One-time-code delivery. No SMS or e-mail provider is selected yet (TRD 18), so there are two modes:
 *   log       development and test ONLY: the code goes to a bounded in-memory outbox (tests read it) and, in development,
 *             to the log. Configuration refuses this mode in production.
 *   disabled  nothing is sent; callers get 503 OTP_DELIVERY_UNAVAILABLE. Safe default for production until a provider exists.
 * To add a provider, implement `send` for it below and select it with OTP_DELIVERY.
 */
const outbox = [];
const OUTBOX_LIMIT = 200;

export async function deliverOtp({ channel, destination, code, purpose }) {
  if (env.auth.otpDelivery === 'disabled') {
    throw new ApiError(503, 'OTP_DELIVERY_UNAVAILABLE', 'One-time codes cannot be sent right now. Please use your password or try later.');
  }
  outbox.push({ channel, destination, code, purpose, at: new Date() });
  if (outbox.length > OUTBOX_LIMIT) outbox.shift();
  if (env.nodeEnv === 'development') logger.info({ channel, destination, purpose, code }, 'DEV ONLY: one-time code (not sent anywhere)');
}

/** Test helper: the most recent code sent to a destination. */
export const lastOtpFor = (destination) => [...outbox].reverse().find((m) => m.destination === destination);
export const clearOutbox = () => { outbox.length = 0; };
