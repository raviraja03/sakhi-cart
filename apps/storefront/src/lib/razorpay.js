/**
 * Razorpay Checkout in the browser. The card, UPI, net-banking and wallet screens are Razorpay's own (in its window); this
 * site never sees payment details. What comes back (order id, payment id, signature) is only passed to our server, which
 * checks the signature AND asks Razorpay before treating anything as paid.
 *
 * openCheckout resolves to { status: 'paid', response } | { status: 'failed', reason } | { status: 'dismissed' }.
 */
const SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js';
let loading = null;

export function loadCheckout() {
  if (typeof window !== 'undefined' && window.Razorpay) return Promise.resolve(window.Razorpay);
  loading ??= new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = SCRIPT;
    tag.async = true;
    tag.onload = () => (window.Razorpay ? resolve(window.Razorpay) : reject(new Error('The payment window did not load.')));
    tag.onerror = () => {
      loading = null;
      tag.remove();
      reject(new Error('The payment window could not be loaded. Check your connection and try again.'));
    };
    document.head.appendChild(tag);
  });
  return loading;
}

/** payment: the server's checkout payload ({ keyId, providerOrderId, amountMinor, currency, description, prefill }). */
export async function openCheckout(payment, { brandColor = '#C81050' } = {}) {
  const Razorpay = await loadCheckout();
  return new Promise((resolve) => {
    let settled = false;
    let lastFailure = null;
    const finish = (result) => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };
    const rzp = new Razorpay({
      key: payment.keyId,
      order_id: payment.providerOrderId,
      amount: payment.amountMinor,
      currency: payment.currency,
      name: 'Sakhi Cart',
      description: payment.description,
      prefill: payment.prefill,
      theme: { color: brandColor },
      retry: { enabled: true },
      handler: (response) => finish({
        status: 'paid',
        response: { providerOrderId: response.razorpay_order_id, providerPaymentId: response.razorpay_payment_id, signature: response.razorpay_signature },
      }),
      // Closing the window ends the attempt: failed if the last try was declined, otherwise simply dismissed.
      modal: { ondismiss: () => finish(lastFailure ? { status: 'failed', reason: lastFailure } : { status: 'dismissed' }), confirm_close: true },
    });
    // Razorpay lets the customer try again inside its window; the last failure is reported when they close it.
    rzp.on('payment.failed', (event) => { lastFailure = event?.error?.description ?? 'The payment did not go through.'; });
    rzp.open();
  });
}
