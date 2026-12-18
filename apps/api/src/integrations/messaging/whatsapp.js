import { MessagingError, msisdn, withTimeout } from './errors.js';

/**
 * WhatsApp through Meta's Cloud API. Businesses may start a conversation only with a template Meta has approved, and
 * only with people who opted in: the notification service checks the opt-in, and each WhatsApp template in the admin
 * panel carries the approved Meta template name ("provider template id"). The template's variables are sent in the
 * order they appear in the wording ({{1}}, {{2}} ... on Meta's side). Settings: WHATSAPP_ACCESS_TOKEN,
 * WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_API_BASE.
 */
export function whatsappProvider(config) {
  const { token, phoneNumberId, apiBase } = config.meta;
  return {
    name: 'meta',
    channel: 'WHATSAPP',
    live: true,
    async send({ to, providerTemplateId, orderedValues = [], locale = 'en' }) {
      if (!providerTemplateId) {
        throw new MessagingError('This WhatsApp template has no Meta template name. Get it approved by Meta and approve a version that carries the name.', { retryable: false, code: 'NO_PROVIDER_TEMPLATE' });
      }
      let res;
      try {
        res = await withTimeout(fetch(`${apiBase}/${phoneNumberId}/messages`, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: msisdn(to),
            type: 'template',
            template: {
              name: providerTemplateId,
              language: { code: locale },
              components: orderedValues.length ? [{ type: 'body', parameters: orderedValues.map((v) => ({ type: 'text', text: String(v ?? '') })) }] : [],
            },
          }),
        }), 'WhatsApp');
      } catch (error) {
        if (error instanceof MessagingError) throw error;
        throw new MessagingError(`WhatsApp could not be reached: ${error.message}`, { retryable: true, code: 'NETWORK' });
      }
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const retryable = res.status === 429 || res.status >= 500;
        throw new MessagingError(`WhatsApp refused the message: ${String(body.error?.message ?? res.statusText).slice(0, 300)}`, { retryable, status: res.status, code: body.error?.code ?? null });
      }
      return { messageId: body.messages?.[0]?.id ?? null };
    },
  };
}
