// DEVELOPMENT ONLY (skipped in test and production): sample coupons and placeholder checkout settings, so checkout can be
// tried locally. The values are NOT business decisions: shipping charges, the free-shipping threshold, GST rates and
// coupons must be set by the client (Settings and Coupons in the admin panel).
import { models } from '../../src/db/models/index.js';

export const environments = ['development'];

const SETTINGS = [
  ['checkout.shipping_flat_minor', 9900, 'Sample value for development.'],
  ['checkout.free_shipping_threshold_minor', 149900, 'Sample value for development.'],
  ['tax.default_gst_rate_bp', 500, 'Sample value for development (5%). Confirm real rates with the client.'],
];
const COUPONS = [
  { code: 'SAKHI10', description: 'Sample: 10% off (up to ₹500) on orders of ₹499 or more', discountType: 'PERCENT', discountValue: 1000, maxDiscountMinor: 50000, minOrderMinor: 49900 },
  { code: 'WELCOME100', description: 'Sample: ₹100 off orders of ₹999 or more, once per customer', discountType: 'FIXED', discountValue: 10000, minOrderMinor: 99900, usageLimitPerUser: 1 },
  { code: 'FREESHIP', description: 'Sample: free shipping on orders of ₹499 or more', discountType: 'FREE_SHIPPING', discountValue: 0, minOrderMinor: 49900 },
];

export async function up({ transaction }) {
  for (const [key, value, description] of SETTINGS) {
    await models.SystemSetting.findOrCreate({ where: { key }, defaults: { key, value, description, isPublic: key.startsWith('checkout.') }, transaction });
  }
  for (const c of COUPONS) await models.Coupon.findOrCreate({ where: { code: c.code }, defaults: c, transaction });
}

export async function down({ transaction }) {
  // Coupons that were used stay (orders refer to them); unused ones are removed.
  for (const c of COUPONS) await models.Coupon.destroy({ where: { code: c.code, usedCount: 0 }, transaction });
}
