import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Razorpay adapter. Everything the platform needs from a payment gateway goes through this interface (see index.js), so
 * another gateway can be added as another adapter with the same methods.
 *
 * Razorpay facts this relies on (https://razorpay.com/docs/api):
 *  - REST API with HTTP Basic auth (key id : key secret); amounts in paise; currency INR.
 *  - An Order is created server-side; the customer pays it in Razorpay Checkout; Checkout returns
 *    razorpay_order_id, razorpay_payment_id and razorpay_signature = HMAC-SHA256(order_id + "|" + payment_id, key secret).
 *  - Webhooks carry X-Razorpay-Signature = HMAC-SHA256(raw body, webhook secret) and X-Razorpay-Event-Id.
 *  - Payment statuses: created, authorized, captured, refunded, failed. Refund statuses: pending, processed, failed.
 * Secrets are never logged or returned.
 */

export class PaymentProviderError extends Error {
  constructor(message, { code = 'GATEWAY_ERROR', status = null, retryable = false, cause } = {}) {
    super(message, { cause });
    this.name = 'PaymentProviderError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

const PAYMENT_STATUS = { created: 'PENDING', authorized: 'AUTHORIZED', captured: 'CAPTURED', refunded: 'CAPTURED', failed: 'FAILED' };
const PAYMENT_METHOD = { upi: 'UPI', card: 'CARD', netbanking: 'NETBANKING', wallet: 'WALLET', emi: 'CARD', cardless_emi: 'OTHER', paylater: 'OTHER', bank_transfer: 'OTHER' };
const REFUND_STATUS = { pending: 'PROCESSING', processed: 'COMPLETED', failed: 'FAILED' };

const hmacHex = (secret, text) => createHmac('sha256', secret).update(text).digest('hex');
function sameHex(expected, given) {
  if (typeof given !== 'string' || !/^[0-9a-f]{64}$/i.test(given)) return false;
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(given.toLowerCase(), 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** A provider payment in the platform's terms. Card numbers and VPA details are never copied. */
export function toPayment(p) {
  return {
    id: p.id,
    orderId: p.order_id ?? null,
    amountMinor: p.amount,
    currency: p.currency,
    status: PAYMENT_STATUS[p.status] ?? 'PENDING',
    providerStatus: p.status,
    method: PAYMENT_METHOD[p.method] ?? (p.method ? 'OTHER' : null),
    refundedMinor: p.amount_refunded ?? 0,
    errorCode: p.error_code ?? null,
    errorReason: p.error_description ?? null,
    createdAt: p.created_at ? new Date(p.created_at * 1000) : null,
  };
}

export const toRefund = (r) => ({ id: r.id, paymentId: r.payment_id, amountMinor: r.amount, status: REFUND_STATUS[r.status] ?? 'PROCESSING', providerStatus: r.status, receipt: r.receipt ?? null });

export function createRazorpay({ keyId, keySecret, webhookSecret, apiBase = 'https://api.razorpay.com/v1', timeoutMs = 10_000, live = false, fetchImpl = globalThis.fetch }) {
  const authorization = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;

  async function call(method, path, body) {
    let response;
    try {
      response = await fetchImpl(`${apiBase}${path}`, {
        method,
        headers: { Authorization: authorization, Accept: 'application/json', ...(body && { 'Content-Type': 'application/json' }) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (cause) {
      const timeout = cause?.name === 'TimeoutError' || cause?.name === 'AbortError';
      throw new PaymentProviderError(timeout ? 'The payment gateway did not answer in time.' : 'The payment gateway could not be reached.', {
        code: timeout ? 'GATEWAY_TIMEOUT' : 'GATEWAY_UNREACHABLE', retryable: true, cause,
      });
    }
    let data = null;
    try { data = await response.json(); } catch { /* not JSON */ }
    if (!response.ok) {
      throw new PaymentProviderError(data?.error?.description ?? `The payment gateway answered ${response.status}.`, {
        code: data?.error?.code ?? 'GATEWAY_ERROR', status: response.status, retryable: response.status >= 500 || response.status === 429,
      });
    }
    return data;
  }

  return {
    name: 'RAZORPAY',
    publicKey: keyId,
    live,

    /** A gateway order for one payment attempt. `receipt` (at most 40 characters) ties it to ours. */
    async createOrder({ amountMinor, receipt, notes = {} }) {
      const o = await call('POST', '/orders', { amount: amountMinor, currency: 'INR', receipt: receipt.slice(0, 40), notes, partial_payment: false });
      return { id: o.id, amountMinor: o.amount, status: o.status };
    },
    fetchPayment: async (paymentId) => toPayment(await call('GET', `/payments/${encodeURIComponent(paymentId)}`)),
    fetchOrderPayments: async (providerOrderId) => ((await call('GET', `/orders/${encodeURIComponent(providerOrderId)}/payments`)).items ?? []).map(toPayment),
    capturePayment: async (paymentId, amountMinor) => toPayment(await call('POST', `/payments/${encodeURIComponent(paymentId)}/capture`, { amount: amountMinor, currency: 'INR' })),

    /**
     * Refunds part or all of a captured payment. `receipt` is our refund id: before creating, existing refunds of the payment
     * are checked for it, so a retry after a timeout never refunds twice.
     */
    async createRefund({ paymentId, amountMinor, receipt, notes = {} }) {
      const existing = ((await call('GET', `/payments/${encodeURIComponent(paymentId)}/refunds`)).items ?? []).find((r) => r.receipt === receipt);
      if (existing) return toRefund(existing);
      return toRefund(await call('POST', `/payments/${encodeURIComponent(paymentId)}/refund`, { amount: amountMinor, speed: 'normal', receipt, notes }));
    },
    fetchRefund: async (refundId) => toRefund(await call('GET', `/refunds/${encodeURIComponent(refundId)}`)),

    /** The signature Checkout returns to the browser. Only proves the ids belong together; the payment is still fetched. */
    verifyPaymentSignature: ({ providerOrderId, providerPaymentId, signature }) =>
      Boolean(providerOrderId && providerPaymentId) && sameHex(hmacHex(keySecret, `${providerOrderId}|${providerPaymentId}`), signature),

    verifyWebhookSignature: (rawBody, signature) => Boolean(webhookSecret) && sameHex(hmacHex(webhookSecret, rawBody), signature),

    /** The parts of a (verified) webhook the platform uses. The event id falls back to a hash of the body. */
    parseWebhook(rawBody, headers) {
      const event = JSON.parse(rawBody.toString('utf8'));
      const eventId = headers['x-razorpay-event-id'] || createHash('sha256').update(rawBody).digest('hex');
      return {
        eventId,
        type: event.event,
        payment: event.payload?.payment?.entity ? toPayment(event.payload.payment.entity) : null,
        refund: event.payload?.refund?.entity ? toRefund(event.payload.refund.entity) : null,
        providerOrderId: event.payload?.order?.entity?.id ?? event.payload?.payment?.entity?.order_id ?? null,
      };
    },
  };
}
