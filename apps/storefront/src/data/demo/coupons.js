/**
 * DEMO DATA — checkout configuration for Milestone 1. NONE of this is a real business rule.
 * Shipping charges, free-shipping thresholds and coupons are not approved yet (PRD §11), so these values exist only
 * to demonstrate the cart and checkout. The UI labels all of them "demo". Money is integer paise.
 */

export const coupons = [
  { code: 'SAKHI10', type: 'percent', percent: 10, maxDiscountPaise: 50000, minSubtotalPaise: 49900, description: '10% off (up to ₹500) on orders of ₹499 or more' },
  { code: 'WELCOME100', type: 'flat', amountPaise: 10000, minSubtotalPaise: 99900, description: '₹100 off orders of ₹999 or more' },
  { code: 'FESTIVE15', type: 'percent', percent: 15, maxDiscountPaise: 100000, minSubtotalPaise: 250000, description: '15% off (up to ₹1,000) on orders of ₹2,500 or more' },
  { code: 'FREESHIP', type: 'shipping', minSubtotalPaise: 49900, description: 'Free estimated shipping on orders of ₹499 or more' },
];

/** Demo shipping estimate: a flat charge, free at or above a threshold (measured before any coupon). */
export const demoShipping = { flatPaise: 9900, freeAbovePaise: 149900 };

/**
 * Payment methods are a SELECTION ONLY in this demo. No payment details are ever collected, no payment page
 * opens, and nothing is charged.
 */
export const paymentMethods = [
  { id: 'cod', label: 'Cash on delivery', note: 'Availability will depend on PIN code, product and order value once rules are approved.' },
  { id: 'upi', label: 'UPI', note: 'In the live site you would be sent to a secure payment page. Nothing is entered here.' },
  { id: 'card', label: 'Debit or credit card', note: 'In the live site card details are entered only on the payment provider’s secure page.' },
  { id: 'netbanking', label: 'Net banking', note: 'In the live site you would be redirected to your bank. Nothing happens in this demo.' },
];
