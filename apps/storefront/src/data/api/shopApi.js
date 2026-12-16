import { customerClient } from '../auth/authClient.js';
import { variantLabel } from '../../features/cart/cartLogic.js';
import { mapProduct } from './liveCatalog.js';

/**
 * Cart and wishlist on the real API.
 *
 * Every cart call carries the browser's cookies (the guest cart cookie is HttpOnly, so JavaScript never sees it) and,
 * when a customer is signed in, their access token: the server then uses the customer's cart instead of the guest's.
 * The wishlist exists on the server only for signed-in customers.
 */
const request = (path, options) => customerClient.authedRequest(path, options);

const DEFAULT_ART = { pattern: 'blockprint', palette: 'saffron' };

/** A server cart line in the shape the cart screens already use (lineId is the variant id). */
export function toLine(item) {
  const options = item.options && Object.keys(item.options).length ? item.options : null;
  return {
    lineId: item.variantId,
    variantId: item.variantId,
    productId: item.productId,
    slug: item.slug,
    title: item.title,
    sellerName: item.sellerName,
    pricePaise: item.priceMinor,
    comparePricePaise: item.compareAtPriceMinor ?? null,
    art: DEFAULT_ART,
    selection: options,
    variantLabel: variantLabel(options),
    // An unavailable line keeps its quantity (it is shown as unavailable, not silently dropped).
    maxQuantity: item.status === 'available' ? item.maxQuantity : item.quantity,
    quantity: item.quantity,
    status: item.status,
    lowStock: Boolean(item.lowStock),
  };
}

/** Server cart to store state. Notices (price changed, quantity reduced, unavailable) are shown once by the cart page. */
export const fromServerCart = (cart) => ({ lines: cart.items.map(toLine), notices: cart.notices ?? [] });

export const cartApi = {
  get: () => request('/cart'),
  add: (variantId, quantity) => request('/cart/items', { method: 'POST', body: { variantId, quantity } }),
  setQuantity: (variantId, quantity) => request(`/cart/items/${variantId}`, { method: 'PATCH', body: { quantity } }),
  remove: (variantId) => request(`/cart/items/${variantId}`, { method: 'DELETE' }),
  clear: () => request('/cart', { method: 'DELETE' }),
  merge: () => request('/cart/merge', { method: 'POST' }),
};

/** A wishlist entry as the wishlist store keeps it. */
export const toWishlistItem = (p) => ({
  productId: p.id,
  slug: p.slug,
  title: p.title,
  sellerName: p.sellerName,
  pricePaise: p.pricePaise,
  comparePricePaise: p.comparePricePaise ?? null,
  art: p.art ?? null,
  stockStatus: p.stockStatus,
});

const fromServerWishlist = (data) => data.items.map((item) => toWishlistItem(mapProduct(item)));

export const wishlistApi = {
  list: async () => fromServerWishlist(await request('/me/wishlist')),
  add: (productId) => request(`/me/wishlist/${productId}`, { method: 'PUT' }),
  remove: (productId) => request(`/me/wishlist/${productId}`, { method: 'DELETE' }),
  merge: async (productIds) => fromServerWishlist(await request('/me/wishlist/merge', { method: 'POST', body: { productIds } })),
};
