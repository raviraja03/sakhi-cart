import { randomUUID } from 'node:crypto';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { MessagingError } from './errors.js';

/**
 * Development and test ONLY (configuration refuses it in production): a message is "sent" by putting it in a bounded
 * in-memory outbox, which tests read, and in development by writing it to the log. Nothing reaches a real person.
 * Tests can make the next send on a channel fail, to exercise retries.
 */
const outbox = [];
const OUTBOX_LIMIT = 500;
const failures = { EMAIL: [], SMS: [], WHATSAPP: [] };

export function logProvider(channel) {
  return {
    name: 'log',
    channel,
    live: false,
    async send(message) {
      const failure = failures[channel].shift();
      if (failure) {
        throw new MessagingError(failure.message ?? 'Simulated provider failure.', { retryable: failure.retryable ?? true, code: 'SIMULATED' });
      }
      const messageId = `log-${randomUUID()}`;
      outbox.push({ channel, messageId, at: new Date(), ...message });
      if (outbox.length > OUTBOX_LIMIT) outbox.shift();
      if (env.nodeEnv === 'development') {
        logger.info({ channel, to: message.to, subject: message.subject, text: message.text }, 'DEV ONLY: message written to the outbox (not sent anywhere)');
      }
      return { messageId };
    },
  };
}

/** Tests: everything "sent", oldest first. */
export const sentMessages = (filter = {}) => outbox.filter((m) => Object.entries(filter).every(([k, v]) => m[k] === v));
export const clearSent = () => {
  outbox.length = 0;
  for (const list of Object.values(failures)) list.length = 0;
};
/** Tests: the next `times` sends on `channel` fail (retryable unless said otherwise). */
export function failNextSends(channel, { times = 1, retryable = true, message } = {}) {
  for (let i = 0; i < times; i += 1) failures[channel].push({ retryable, message });
}
