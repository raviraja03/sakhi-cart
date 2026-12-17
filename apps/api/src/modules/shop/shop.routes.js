import { Router } from 'express';
import { z } from 'zod';
import { authenticate, optionalAuthenticate } from '../../middleware/authenticate.js';
import { requireAudience, requireRole } from '../../middleware/authorize.js';
import { requireTrustedOrigin } from '../../middleware/trustedOrigin.js';
import { validate } from '../../middleware/validate.js';
import { ok } from '../../utils/response.js';
import * as cart from './cart.service.js';
import * as wishlist from './wishlist.service.js';

/**
 * Storefront cart (guests and customers) and customer wishlist.
 * The cart is identified by the customer's access token or, for a guest, by an HttpOnly cookie, so every write also
 * checks the Origin header (CSRF defence for the cookie case).
 */
export const shopRouter = Router();

const variantParams = z.object({ variantId: z.uuid() }).strict();
const productParams = z.object({ productId: z.uuid() }).strict();

shopRouter.use('/cart', optionalAuthenticate);
shopRouter.get('/cart', async (req, res) => ok(req, res, await cart.getCart(req, res)));
shopRouter.post('/cart/items', requireTrustedOrigin, validate({
  body: z.object({ variantId: z.uuid(), quantity: z.number().int().min(1).max(cart.MAX_QUANTITY).default(1) }).strict(),
}), async (req, res) => ok(req, res, await cart.addItem(req, res, req.valid.body)));
shopRouter.patch('/cart/items/:variantId', requireTrustedOrigin, validate({
  params: variantParams, body: z.object({ quantity: z.number().int().min(0).max(99) }).strict(),
}), async (req, res) => ok(req, res, await cart.setQuantity(req, res, req.valid.params.variantId, req.valid.body.quantity)));
shopRouter.delete('/cart/items/:variantId', requireTrustedOrigin, validate({ params: variantParams }), async (req, res) =>
  ok(req, res, await cart.removeItem(req, res, req.valid.params.variantId)));
shopRouter.delete('/cart', requireTrustedOrigin, async (req, res) => ok(req, res, await cart.clearCart(req)));
shopRouter.post('/cart/coupon', requireTrustedOrigin, validate({ body: z.object({ code: z.string().trim().min(3).max(32) }).strict() }), async (req, res) =>
  ok(req, res, await cart.applyCoupon(req, res, req.valid.body.code)));
shopRouter.delete('/cart/coupon', requireTrustedOrigin, async (req, res) => ok(req, res, await cart.removeCoupon(req)));
shopRouter.post('/cart/merge', requireTrustedOrigin, async (req, res) => ok(req, res, await cart.mergeGuestCart(req, res)));

// Wishlist: signed-in customers only. The customer always comes from the token, never from the URL or body.
const customer = [authenticate, requireAudience('customer'), requireRole('CUSTOMER')];
shopRouter.get('/me/wishlist', ...customer, async (req, res) => ok(req, res, await wishlist.listWishlist(req.auth.userId)));
shopRouter.put('/me/wishlist/:productId', ...customer, validate({ params: productParams }), async (req, res) =>
  ok(req, res, await wishlist.addToWishlist(req.auth.userId, req.valid.params.productId)));
shopRouter.delete('/me/wishlist/:productId', ...customer, validate({ params: productParams }), async (req, res) => {
  await wishlist.removeFromWishlist(req.auth.userId, req.valid.params.productId);
  res.status(204).end();
});
shopRouter.post('/me/wishlist/merge', ...customer, validate({
  body: z.object({ productIds: z.array(z.uuid()).max(wishlist.MAX_ITEMS) }).strict(),
}), async (req, res) => ok(req, res, await wishlist.mergeWishlist(req.auth.userId, req.valid.body.productIds)));
