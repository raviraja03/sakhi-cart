import { env } from '../../config/env.js';

/** A provider's failure, saying whether sending again later could succeed. */
export class MessagingError extends Error {
  constructor(message, { retryable = true, code = null, status = null } = {}) {
    super(message);
    this.name = 'MessagingError';
    this.retryable = retryable;
    this.code = code;
    this.status = status;
  }
}

/** Abort a provider call that takes too long; a timeout is worth retrying. */
export async function withTimeout(promise, what) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new MessagingError(`${what} did not answer within ${env.messaging.timeoutMs} ms.`, { retryable: true, code: 'TIMEOUT' })), env.messaging.timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Indian mobile numbers in international format without the plus, as SMS and WhatsApp APIs want them. */
export const msisdn = (phone) => String(phone ?? '').replace(/[^\d]/g, '');
