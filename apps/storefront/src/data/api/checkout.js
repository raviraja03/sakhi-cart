/**
 * Placing an order. The build picks the implementation (the #checkout-source alias in vite.config.js):
 *  - demoCheckout.js: prices the order from the demo catalogue;
 *  - liveCheckout.js: prices it from the server cart, which re-checks prices and stock.
 * Both record a DEMO order in this browser: no payment is taken and nothing is sent to sellers (checkout is a later phase).
 */
export * from '#checkout-source';
