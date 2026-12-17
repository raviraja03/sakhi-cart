import { env } from '../../config/env.js';
import { createRazorpay } from './razorpay.js';

export { PaymentProviderError } from './razorpay.js';

/**
 * The payment gateway in use, or null when none is configured (checkout then answers 503). Razorpay is the only adapter;
 * it is built from the RAZORPAY_* settings. Tests install an adapter whose HTTP calls go to a simulated gateway.
 */
const UNSET = Symbol('unset');
let override = UNSET;
let configured;

export function paymentProvider() {
  if (override !== UNSET) return override;
  if (configured === undefined) {
    const rp = env.payments.razorpay;
    configured = rp ? createRazorpay({ ...rp, timeoutMs: env.payments.timeoutMs }) : null;
  }
  return configured;
}

/** Tests only: a provider to use, `null` for "no gateway configured", or `undefined` to go back to the configured one. */
export function setPaymentProviderForTests(provider) {
  override = provider === undefined ? UNSET : provider;
}
