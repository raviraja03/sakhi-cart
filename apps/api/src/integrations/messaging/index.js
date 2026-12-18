import { env } from '../../config/env.js';
export { MessagingError, msisdn, withTimeout } from './errors.js';
import { logProvider } from './log.js';
import { msg91Provider } from './msg91.js';
import { smtpProvider } from './smtp.js';
import { whatsappProvider } from './whatsapp.js';

/**
 * Message providers, one per channel, chosen by configuration (NOTIFY_EMAIL_PROVIDER, NOTIFY_SMS_PROVIDER,
 * NOTIFY_WHATSAPP_PROVIDER). Credentials are read here from the server's environment and never leave the API: the
 * admin panel only ever sees a provider's name and whether it is configured.
 *
 * A provider is `{ name, channel, live, send(message) }`. `send` receives
 *   { to, subject, text, html, providerTemplateId, variables, orderedValues, locale, meta }
 * and resolves to { messageId }, or throws a MessagingError that says whether trying again could help.
 * IN_APP is not a provider: in-app messages are stored and shown in the person's inbox.
 */
const SETTING = { EMAIL: 'email', SMS: 'sms', WHATSAPP: 'whatsapp' };
const FACTORIES = {
  EMAIL: { log: () => logProvider('EMAIL'), smtp: () => smtpProvider(env.messaging) },
  SMS: { log: () => logProvider('SMS'), msg91: () => msg91Provider(env.messaging) },
  WHATSAPP: { log: () => logProvider('WHATSAPP'), meta: () => whatsappProvider(env.messaging) },
};
const cache = new Map();

/** The provider for a channel, or null when the channel is switched off (NOTIFY_*_PROVIDER=disabled). */
export function channelProvider(channel) {
  const name = env.messaging[SETTING[channel]];
  if (!name || name === 'disabled') return null;
  const key = `${channel}:${name}`;
  if (!cache.has(key)) cache.set(key, FACTORIES[channel][name]());
  return cache.get(key);
}

/** What the admin panel may know about the providers: names and state only, never credentials. */
export function providerStatus() {
  return Object.keys(SETTING).map((channel) => {
    const name = env.messaging[SETTING[channel]];
    return {
      channel,
      provider: name,
      enabled: name !== 'disabled',
      live: name !== 'disabled' && name !== 'log',
      note: name === 'log' ? 'Development outbox: messages are not delivered to anyone.' : name === 'disabled' ? 'Switched off: messages for this channel are skipped.' : 'Delivering through the provider.',
    };
  }).concat({ channel: 'IN_APP', provider: 'inbox', enabled: true, live: true, note: 'Shown in the person\'s notifications on the website.' });
}

/** Tests: forget built providers so a changed configuration takes effect. */
export function resetProviders() {
  cache.clear();
}
