// OpenAPI fragments for the storefront cart (guests and customers) and the customer wishlist.
// Rules live in src/modules/shop; docs/STOREFRONT_INTEGRATION.md explains guest carts, merging and revalidation.

const json = (schema) => ({ 'application/json': { schema } });
const err = (d) => ({ description: d, content: json({ $ref: '#/components/schemas/ErrorResponse' }) });
const okBody = (d = 'OK') => ({ description: d, content: json({ type: 'object', properties: { success: { type: 'boolean' }, data: {}, meta: { $ref: '#/components/schemas/Meta' } } }) });
const params = (path) => [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({ name, in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }));

const cartOp = (summary, path, { body = false } = {}) => ({
  tags: ['Cart'], summary, parameters: params(path),
  // Optional: with a customer token this is the customer's cart, otherwise the guest cart from the sc_cart cookie.
  security: [{}, { bearerAuth: [] }],
  ...(body && { requestBody: { required: true, content: json(body) } }),
  responses: {
    200: okBody('The revalidated cart: items (status available | out_of_stock | unavailable), notices, totals'),
    400: err('Validation error'), 401: err('Merge needs a customer sign-in'), 403: err('Untrusted Origin, or a non-customer token'),
    404: err('Item not available or not in the cart'), 409: err('Out of stock'), 422: err('Cart full (50 lines)'),
  },
});
const wishOp = (summary, path, { body = false, noContent = false } = {}) => ({
  tags: ['Wishlist'], summary, parameters: params(path), security: [{ bearerAuth: [] }],
  ...(body && { requestBody: { required: true, content: json(body) } }),
  responses: { [noContent ? 204 : 200]: noContent ? { description: 'Removed' } : okBody(), 400: err('Validation error'), 401: err('Not signed in'), 403: err('Customers only'), 404: err('Product not on the storefront'), 422: err('Wishlist full (200)') },
});

export const shopTags = [
  { name: 'Cart', description: 'Guest and customer cart. Guests are identified by an HttpOnly cookie (sc_cart); writes check the Origin header. Prices and stock are revalidated on every read.' },
  { name: 'Wishlist', description: 'A signed-in customer\'s saved products, shared across sessions.' },
];

export const shopPaths = {
  '/cart': { get: cartOp('The current cart, revalidated', '/cart'), delete: cartOp('Empty the cart', '/cart') },
  '/cart/items': {
    post: cartOp('Add an item (quantity added to an existing line, capped by stock; result status added | updated | capped)', '/cart/items', {
      body: { type: 'object', required: ['variantId'], properties: { variantId: { type: 'string', format: 'uuid' }, quantity: { type: 'integer', minimum: 1, maximum: 10 } } },
    }),
  },
  '/cart/items/{variantId}': {
    patch: cartOp('Set a line\'s quantity (0 removes it)', '/cart/items/{variantId}', { body: { type: 'object', required: ['quantity'], properties: { quantity: { type: 'integer', minimum: 0 } } } }),
    delete: cartOp('Remove a line', '/cart/items/{variantId}'),
  },
  '/cart/merge': { post: cartOp('After sign-in: move the guest cart (cookie) into the customer\'s cart', '/cart/merge') },
  '/me/wishlist': { get: wishOp('Saved products (and saved products no longer on the storefront)', '/me/wishlist') },
  '/me/wishlist/{productId}': { put: wishOp('Save a product (idempotent)', '/me/wishlist/{productId}'), delete: wishOp('Remove a saved product', '/me/wishlist/{productId}', { noContent: true }) },
  '/me/wishlist/merge': { post: wishOp('After sign-in: add the products saved in this browser', '/me/wishlist/merge', { body: { type: 'object', required: ['productIds'], properties: { productIds: { type: 'array', items: { type: 'string', format: 'uuid' }, maxItems: 200 } } } }) },
};
