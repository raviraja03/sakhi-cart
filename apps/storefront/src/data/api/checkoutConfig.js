import { coupons, demoShipping, paymentMethods } from '../demo/coupons.js';
import { respond } from './client.js';

/**
 * Coupons, the shipping estimate and payment methods the cart and checkout screens need. All DEMO configuration.
 * Kept apart from checkout.js (which pulls in the validation library) so that every page, including the header's
 * search, does not pay for code only the checkout page uses.
 */
export const getCheckoutConfig = () => respond(() => ({ coupons, shipping: demoShipping, paymentMethods }), { delay: 60 });
