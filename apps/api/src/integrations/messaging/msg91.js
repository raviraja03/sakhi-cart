import { MessagingError, msisdn, withTimeout } from './errors.js';

/**
 * SMS through MSG91's Flow API. Indian rules (TRAI DLT) allow only registered templates from a registered sender id:
 * each SMS template in the admin panel carries its MSG91 template id ("provider template id"), and the template's
 * variables are sent by name, so the MSG91 template must use the same names ({{orderNumber}} -> ##orderNumber##).
 * Settings: MSG91_AUTH_KEY, MSG91_SENDER_ID, MSG91_API_BASE.
 */
export function msg91Provider(config) {
  const { authKey, senderId, apiBase } = config.msg91;
  return {
    name: 'msg91',
    channel: 'SMS',
    live: true,
    async send({ to, providerTemplateId, variables }) {
      if (!providerTemplateId) {
        throw new MessagingError('This SMS template has no MSG91 template id. Register it (DLT) and approve a version that carries the id.', { retryable: false, code: 'NO_PROVIDER_TEMPLATE' });
      }
      let res;
      try {
        res = await withTimeout(fetch(`${apiBase}/flow`, {
          method: 'POST',
          headers: { authkey: authKey, 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ template_id: providerTemplateId, sender: senderId, short_url: '0', recipients: [{ mobiles: msisdn(to), ...stringValues(variables) }] }),
        }), 'MSG91');
      } catch (error) {
        if (error instanceof MessagingError) throw error;
        throw new MessagingError(`MSG91 could not be reached: ${error.message}`, { retryable: true, code: 'NETWORK' });
      }
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body.type === 'error') {
        const retryable = res.status === 429 || res.status >= 500;
        throw new MessagingError(`MSG91 refused the message: ${String(body.message ?? res.statusText).slice(0, 300)}`, { retryable, status: res.status });
      }
      return { messageId: body.request_id ?? body.message ?? null };
    },
  };
}

const stringValues = (variables = {}) => Object.fromEntries(Object.entries(variables).map(([k, v]) => [k, String(v ?? '')]));
