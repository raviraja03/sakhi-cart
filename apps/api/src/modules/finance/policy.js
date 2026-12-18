import { models } from '../../db/models/index.js';

/**
 * The finance terms in force, read fresh from Settings (never cached: money decisions use the current values). Every
 * term is a business decision that stays configurable until the client approves it (TRD 18). The defaults below apply
 * only when a setting was never saved; the admin-panel seeder writes them as proposals.
 */
export const FINANCE_DEFAULTS = {
  'finance.settlement_hold_days': 7,
  'finance.settlement_cycle': 'WEEKLY',
  'finance.minimum_payout_minor': 0,
  'finance.platform_coupon_funded_by': 'PLATFORM',
  'finance.refund_commission': 'REVERSE',
  'finance.shipping_to_seller': true,
};

export async function financePolicy(transaction) {
  const rows = await models.SystemSetting.findAll({ where: { key: Object.keys(FINANCE_DEFAULTS) }, transaction });
  const v = { ...FINANCE_DEFAULTS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) };
  return {
    holdDays: Number.isInteger(v['finance.settlement_hold_days']) ? v['finance.settlement_hold_days'] : 7,
    cycle: v['finance.settlement_cycle'],
    minimumPayoutMinor: Number(v['finance.minimum_payout_minor']) || 0,
    platformCouponFundedBy: v['finance.platform_coupon_funded_by'],
    refundCommission: v['finance.refund_commission'],
    shippingToSeller: v['finance.shipping_to_seller'] !== false,
  };
}
