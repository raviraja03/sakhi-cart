import express, { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/authenticate.js';
import { requireAudience, requireRole } from '../../middleware/authorize.js';
import { createRateLimiter } from '../../middleware/security.js';
import { validate } from '../../middleware/validate.js';
import { env } from '../../config/env.js';
import { ok } from '../../utils/response.js';
import { addressFields } from '../me/me.schemas.js';
import * as checkout from './checkout.service.js';
import { idempotencyKey, once } from './idempotency.js';
import * as orders from './orders.service.js';
import { handleWebhook } from './payments.service.js';

/**
 * Checkout for signed-in customers (the guest cart is merged at sign-in), the customer's order actions, and the payment
 * gateway's webhook. Placing an order and starting a payment require an Idempotency-Key header.
 */
export const checkoutRouter = Router();
const customer = [authenticate, requireAudience('customer'), requireRole('CUSTOMER')];
// TRD 12: checkout is rate limited per customer (placing orders, starting and verifying payments). Generous for a real
// shopper who retries; stops a script from creating hundreds of pending orders and gateway orders.
const checkoutLimiter = createRateLimiter({ windowMs: 10 * 60_000, limit: env.isTest ? 100_000 : env.http.checkoutRateLimitMax, keyGenerator: (req) => req.auth.userId });
const orderParams = z.object({ id: z.uuid() }).strict();

const address = z.union([
  z.object({ id: z.uuid() }).strict(),
  z.object({ ...addressFields, label: z.unknown().optional(), isDefault: z.unknown().optional() }).strict().transform(({ label: _l, isDefault: _d, ...a }) => a),
]);

checkoutRouter.post('/checkout/quote', ...customer, validate({ body: z.object({ pincode: z.string().max(10).optional() }).strict() }), async (req, res) =>
  ok(req, res, await checkout.quote(req, req.valid.body)));

checkoutRouter.post('/checkout/orders', ...customer, checkoutLimiter, validate({
  body: z.object({ address, expectedTotalMinor: z.number().int().min(1), customerNote: z.string().trim().max(500).nullable().optional() }).strict(),
}), async (req, res) => {
  const key = idempotencyKey(req);
  const result = await once({ scope: 'checkout.place_order', key, userId: req.auth.userId, body: req.valid.body }, async () => ({ status: 201, body: await checkout.placeOrder(req, req.valid.body, key) }));
  res.setHeader('Idempotent-Replayed', String(result.replayed));
  ok(req, res, result.body, {}, result.status);
});

checkoutRouter.post('/checkout/orders/:id/pay', ...customer, checkoutLimiter, validate({ params: orderParams }), async (req, res) => {
  const key = idempotencyKey(req);
  const result = await once({ scope: 'checkout.start_payment', key, userId: req.auth.userId, body: { orderId: req.valid.params.id } }, async () => ({ status: 200, body: await checkout.startPayment(req, req.valid.params.id) }));
  res.setHeader('Idempotent-Replayed', String(result.replayed));
  ok(req, res, result.body, {}, result.status);
});

checkoutRouter.post('/checkout/orders/:id/verify', ...customer, checkoutLimiter, validate({
  params: orderParams,
  body: z.object({ providerOrderId: z.string().min(1).max(100), providerPaymentId: z.string().min(1).max(100), signature: z.string().min(1).max(200) }).strict(),
}), async (req, res) => ok(req, res, await checkout.verifyPayment(req, req.valid.params.id, req.valid.body)));

checkoutRouter.get('/checkout/orders/:id/status', ...customer, validate({ params: orderParams, query: z.object({ refresh: z.enum(['0', '1']).optional() }).strict() }), async (req, res) =>
  ok(req, res, await checkout.orderStatus(req, req.valid.params.id, { refresh: req.valid.query.refresh === '1' })));

checkoutRouter.get('/me/orders/:id/details', ...customer, validate({ params: orderParams }), async (req, res) =>
  ok(req, res, await orders.customerOrder(req.auth.userId, req.valid.params.id)));

checkoutRouter.post('/me/orders/:id/cancel', ...customer, validate({
  params: orderParams,
  body: z.object({ reason: z.string().trim().min(3).max(300), itemIds: z.array(z.uuid()).max(50).optional() }).strict(),
}), async (req, res) => ok(req, res, await orders.cancelByCustomer(req.auth.userId, req.valid.params.id, req.valid.body)));

/**
 * The gateway's webhook: mounted on the app before the JSON body parser, because the signature covers the raw body.
 * 200 for processed, ignored and duplicate events; 400 for a bad signature; 500 when processing failed (the gateway retries).
 */
export const webhookRoute = [
  express.raw({ type: '*/*', limit: '512kb' }),
  async (req, res) => {
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    const result = await handleWebhook(body, req.headers);
    res.status(200).json({ success: true, data: result, meta: { requestId: req.id } });
  },
];
