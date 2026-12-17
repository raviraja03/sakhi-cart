// OpenAPI fragments for checkout, payments (Razorpay), customer orders, coupons and reconciliation.
// docs/CHECKOUT_PAYMENTS.md explains the money flow and the rules behind these endpoints.

const json = (schema) => ({ 'application/json': { schema } });
const err = (d) => ({ description: d, content: json({ $ref: '#/components/schemas/ErrorResponse' }) });
const okBody = (d = 'OK') => ({ description: d, content: json({ type: 'object', properties: { success: { type: 'boolean' }, data: {}, meta: { $ref: '#/components/schemas/Meta' } } }) });
const params = (path) => [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({ name, in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }));
const idem = { name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string', minLength: 8, maxLength: 128 }, description: 'A new random value per order (or payment start), reused on retries.' };

const customerOp = (summary, path, { body = null, key = false, created = false, extra = {} } = {}) => ({
  tags: ['Checkout'], summary, security: [{ bearerAuth: [] }], parameters: [...params(path), ...(key ? [idem] : [])],
  ...(body && { requestBody: { required: true, content: json(body) } }),
  responses: {
    [created ? 201 : 200]: okBody(), 400: err('Validation error or invalid payment signature'), 401: err('Sign in as a customer'), 404: err('Order not found'),
    409: err('CART_CHANGED, PRICE_CHANGED, COUPON_INVALID, OUT_OF_STOCK, NOT_PAYABLE, PAYMENT_WINDOW_CLOSED, REQUEST_IN_PROGRESS'),
    422: err('EMPTY_CART, NOTHING_TO_PAY, IDEMPOTENCY_KEY_REUSED'), 503: err('PAYMENTS_NOT_CONFIGURED'), ...extra,
  },
});
const adminOp = (summary, path, body) => ({
  tags: ['Admin panel'], summary, security: [{ bearerAuth: [] }], parameters: params(path),
  ...(body && { requestBody: { required: true, content: json({ type: 'object' }) } }),
  responses: { 200: okBody(), 201: okBody('Created'), 400: err('Validation error'), 401: err('Not signed in'), 403: err('Missing permission'), 404: err('Not found'), 409: err('Coupon in use') },
});

const address = { oneOf: [
  { type: 'object', required: ['id'], properties: { id: { type: 'string', format: 'uuid', description: 'A saved address' } } },
  { type: 'object', required: ['fullName', 'phone', 'line1', 'city', 'state', 'pincode'], properties: { fullName: { type: 'string' }, phone: { type: 'string' }, line1: { type: 'string' }, line2: { type: 'string' }, landmark: { type: 'string' }, city: { type: 'string' }, state: { type: 'string' }, pincode: { type: 'string', pattern: '^[1-9][0-9]{5}$' } } },
] };

export const checkoutTags = [
  { name: 'Checkout', description: 'Server-priced checkout, Razorpay payments (verified by signature + gateway API, or signed webhooks), and the customer\'s orders.' },
  { name: 'Webhooks', description: 'Signed gateway events. The signature covers the raw body; each event is processed once.' },
];

export const checkoutPaths = {
  '/cart/coupon': {
    post: { tags: ['Cart'], summary: 'Apply a coupon to the cart (checked now and again when the order is placed)', requestBody: { required: true, content: json({ type: 'object', required: ['code'], properties: { code: { type: 'string' } } }) }, responses: { 200: okBody(), 422: err('COUPON_INVALID with the reason') } },
    delete: { tags: ['Cart'], summary: 'Remove the coupon', responses: { 200: okBody() } },
  },
  '/checkout/quote': { post: customerOp('Price the cart on the server (items, discount, shipping, GST included, total)', '/checkout/quote', { body: { type: 'object', properties: { pincode: { type: 'string' } } } }) },
  '/checkout/orders': {
    post: customerOp('Place the order: re-price, hold stock, record the order, open a Razorpay order', '/checkout/orders', {
      key: true, created: true,
      body: { type: 'object', required: ['address', 'expectedTotalMinor'], properties: { address, expectedTotalMinor: { type: 'integer', description: 'The total the customer saw; a different server total stops the order' }, customerNote: { type: 'string' } } },
    }),
  },
  '/checkout/orders/{id}/pay': { post: customerOp('Payment details for an unpaid order (a new attempt after a failure)', '/checkout/orders/{id}/pay', { key: true }) },
  '/checkout/orders/{id}/verify': {
    post: customerOp('Report a Checkout result; the server checks the signature and asks Razorpay before anything changes', '/checkout/orders/{id}/verify', {
      body: { type: 'object', required: ['providerOrderId', 'providerPaymentId', 'signature'], properties: { providerOrderId: { type: 'string' }, providerPaymentId: { type: 'string' }, signature: { type: 'string' } } },
    }),
  },
  '/checkout/orders/{id}/status': { get: customerOp('Where the order stands (refresh=1 asks the gateway if the payment is still open)', '/checkout/orders/{id}/status') },
  '/me/orders/{id}/details': { get: customerOp('Order details: seller groups, items, shipments, payments, refunds, timeline', '/me/orders/{id}/details') },
  '/me/orders/{id}/cancel': {
    post: customerOp('Cancel the order or some unshipped items; a paid cancellation is refunded at once', '/me/orders/{id}/cancel', {
      body: { type: 'object', required: ['reason'], properties: { reason: { type: 'string' }, itemIds: { type: 'array', items: { type: 'string', format: 'uuid' } } } },
    }),
  },
  '/webhooks/razorpay': {
    post: {
      tags: ['Webhooks'], summary: 'Razorpay events (payment.*, order.paid, refund.*)',
      parameters: [{ name: 'X-Razorpay-Signature', in: 'header', required: true, schema: { type: 'string' } }, { name: 'X-Razorpay-Event-Id', in: 'header', schema: { type: 'string' } }],
      requestBody: { required: true, content: json({ type: 'object' }) },
      responses: { 200: okBody('Processed, ignored or duplicate'), 400: err('Invalid signature'), 500: err('Processing failed; the gateway retries'), 503: err('No gateway configured') },
    },
  },
  '/admin/coupons': { get: adminOp('Coupons (q, active)', '/admin/coupons'), post: adminOp('Create a coupon', '/admin/coupons', true) },
  '/admin/coupons/{id}': { patch: adminOp('Edit a coupon (terms are fixed once used)', '/admin/coupons/{id}', true) },
  '/admin/refunds/{id}/retry': { post: adminOp('Send a refund the gateway failed again', '/admin/refunds/{id}/retry', true) },
  '/admin/finance/payments/reconcile': { post: adminOp('Reconcile open payments with the gateway and retry refunds now', '/admin/finance/payments/reconcile') },
  '/admin/finance/payments/{id}/refresh': { post: adminOp('Ask the gateway about one payment', '/admin/finance/payments/{id}/refresh') },
};
