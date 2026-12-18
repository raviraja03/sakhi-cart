import { clearSent, sentMessages } from './messaging/log.js';

/**
 * Test helpers for one-time codes. Codes are sent by the notification service (modules/notifications, sendOtp) through
 * the e-mail or SMS provider; with the development `log` provider they land in its outbox, which these read.
 */

/** The most recent code sent to a destination, as { channel, destination, code, purpose }. */
export function lastOtpFor(destination) {
  const m = sentMessages().filter((x) => x.to === destination && x.meta?.code).at(-1);
  return m && { channel: m.channel, destination: m.to, code: m.meta.code, purpose: m.meta.purpose, at: m.at };
}
export const clearOutbox = clearSent;
