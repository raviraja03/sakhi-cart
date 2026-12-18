import { z } from 'zod';
import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { recordAudit } from '../audit/audit.service.js';

/**
 * Marketplace configuration. Only the settings below exist; each has a type, limits and a plain description, so a
 * typo can never create a new key or store a value of the wrong kind. `public` settings may be shown on the storefront.
 * Values that are business decisions (TRD 18) are marked as such in their description.
 */
export const SETTINGS = {
  'marketplace.support_email': { label: 'Support e-mail', schema: z.email().max(254), public: true, group: 'Contact', description: 'Shown on the contact page and in messages to customers.' },
  'marketplace.support_phone': { label: 'Support phone', schema: z.string().regex(/^\+91[6-9]\d{9}$/, 'Use +91 followed by a 10-digit mobile number.'), public: true, group: 'Contact', description: 'Shown on the contact page.' },
  'marketplace.support_hours': { label: 'Support hours', schema: z.string().trim().min(3).max(120), public: true, group: 'Contact', description: 'For example: Monday to Saturday, 10 am to 6 pm.' },
  'finance.settlement_hold_days': { label: 'Days before earnings can be settled', schema: z.number().int().min(0).max(60), group: 'Finance', description: 'Returns window after delivery. Business decision: confirm with the client.' },
  'finance.settlement_cycle': { label: 'Settlement cycle', schema: z.enum(['WEEKLY', 'FORTNIGHTLY', 'MONTHLY']), group: 'Finance', options: [['WEEKLY', 'Weekly (Monday to Sunday)'], ['FORTNIGHTLY', 'Fortnightly (1st-15th, 16th-month end)'], ['MONTHLY', 'Monthly']], description: 'How often sellers are paid. Business decision: confirm with the client.' },
  'finance.minimum_payout_minor': { label: 'Minimum payout (paise)', schema: z.number().int().min(0).max(10_000_000), group: 'Finance', description: 'A seller owed less than this is carried to the next settlement. 0 = no minimum. Business decision.' },
  'finance.platform_coupon_funded_by': { label: 'Who pays for platform coupons', schema: z.enum(['PLATFORM', 'SELLER']), group: 'Finance', options: [['PLATFORM', 'The platform (seller paid on the full price)'], ['SELLER', 'The seller (discount lowers the seller\'s share)']], description: 'A seller\'s own coupons are always paid by that seller. Business decision.' },
  'finance.refund_commission': { label: 'Commission on refunded items', schema: z.enum(['REVERSE', 'RETAIN']), group: 'Finance', options: [['REVERSE', 'Given back to the seller'], ['RETAIN', 'Kept by the platform']], description: 'Whether the platform returns its commission when an item is refunded. Business decision.' },
  'finance.shipping_to_seller': { label: 'Pass delivery charges to sellers', schema: z.boolean(), group: 'Finance', description: 'Sellers ship their own parcels: when on, the delivery charge the customer paid is credited to the seller. Business decision.' },
  'checkout.stock_reservation_minutes': { label: 'Stock hold during checkout (minutes)', schema: z.number().int().min(5).max(120), group: 'Checkout', description: 'How long an unpaid order holds its stock while the customer pays. After that the order is cancelled (the gateway is asked first).' },
  'checkout.cod_enabled': { label: 'Cash on delivery', schema: z.boolean(), public: true, group: 'Checkout', description: 'Whether customers may choose cash on delivery. Business decision. Not offered yet: checkout takes online payments only.' },
  'checkout.free_shipping_threshold_minor': { label: 'Free shipping from (paise)', schema: z.number().int().min(0).max(10_000_000).nullable(), public: true, group: 'Checkout', description: 'Order value (after discounts) from which shipping is free; empty for never. Business decision.' },
  'checkout.shipping_flat_minor': { label: 'Shipping charge per order (paise)', schema: z.number().int().min(0).max(1_000_000), public: true, group: 'Checkout', description: 'One delivery charge per order, GST included, shared between the sellers in proportion to their items. Business decision; until a courier is connected.' },
  'tax.default_gst_rate_bp': { label: 'Default GST rate (basis points)', schema: z.number().int().min(0).max(2800), group: 'Tax', description: 'GST contained in prices (prices are GST-inclusive) when a category has no rate of its own: 500 = 5%, 1200 = 12%, 1800 = 18%. Confirm rates with the client\'s accountant.' },
  'platform.currency': { label: 'Currency', schema: z.literal('INR'), readOnly: true, public: true, group: 'Platform', description: 'Only INR is supported.' },
  'platform.display_timezone': { label: 'Display time zone', schema: z.literal('Asia/Kolkata'), readOnly: true, public: true, group: 'Platform', description: 'Times are stored in UTC and shown in this zone.' },
};

const kindOf = (schema) => {
  const t = schema.def?.type ?? schema._def?.type;
  if (t === 'nullable') return kindOf(schema.def.innerType);
  return { number: 'number', boolean: 'boolean' }[t] ?? 'text';
};

export async function listSettings() {
  const stored = new Map((await models.SystemSetting.findAll()).map((s) => [s.key, s]));
  return Object.entries(SETTINGS).map(([key, d]) => ({
    key, label: d.label, group: d.group, description: d.description, type: d.options ? 'choice' : kindOf(d.schema), options: d.options ?? null, readOnly: Boolean(d.readOnly), public: Boolean(d.public),
    value: stored.get(key)?.value ?? null, updatedAt: stored.get(key)?.updatedAt ?? null,
  }));
}

export async function updateSetting(req, key, value) {
  const def = SETTINGS[key];
  if (!def) throw ApiError.notFound('There is no such setting.');
  if (def.readOnly) throw ApiError.conflict('This setting cannot be changed here.');
  const parsed = def.schema.safeParse(value);
  if (!parsed.success) throw ApiError.validation({ value: parsed.error.issues[0].message });
  return sequelize.transaction(async (transaction) => {
    const existing = await models.SystemSetting.findByPk(key, { transaction, lock: transaction.LOCK.UPDATE });
    const before = existing?.value ?? null;
    // An empty value (null) means "not set": the row is removed and the default applies.
    if (parsed.data === null) { if (existing) await existing.destroy({ transaction }); }
    else if (existing) await existing.update({ value: parsed.data, updatedBy: req.auth.userId }, { transaction });
    else await models.SystemSetting.create({ key, value: parsed.data, description: def.description, isPublic: Boolean(def.public), updatedBy: req.auth.userId }, { transaction });
    await recordAudit(req, { action: 'setting.update', entityType: 'system_setting', before: { key, value: before }, after: { key, value: parsed.data } }, { transaction });
    cache.delete(key);
    return { key, value: parsed.data };
  });
}

/** Public settings for the storefront (contact details, COD availability). */
export async function publicSettings() {
  const keys = Object.entries(SETTINGS).filter(([, d]) => d.public).map(([k]) => k);
  const stored = await models.SystemSetting.findAll({ where: { key: keys } });
  return Object.fromEntries(stored.map((s) => [s.key, s.value]));
}

/** The value of one setting, or the fallback when it was never set. Cached for 30 seconds; updates clear the cache. */
const cache = new Map();
export async function settingValue(key, fallback) {
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.value ?? fallback;
  const row = await models.SystemSetting.findByPk(key);
  cache.set(key, { value: row?.value ?? null, until: Date.now() + 30_000 });
  return row?.value ?? fallback;
}
export const clearSettingsCache = () => cache.clear();

// ---- Roles and permissions -----------------------------------------------------------------------------------------

/**
 * Changes which permissions a platform role grants. Only a super admin may do it, SUPER_ADMIN itself is fixed (it always
 * holds every platform permission), and platform roles can never receive seller-portal permissions. Takes effect on the
 * next request of everyone holding the role (permissions are loaded per request).
 */
export async function setRolePermissions(req, code, permissionCodes) {
  if (!req.auth.roles.includes('SUPER_ADMIN')) throw ApiError.forbidden('Only a super admin can change what a role allows.');
  if (code === 'SUPER_ADMIN') throw ApiError.conflict('The super admin role always holds every platform permission.');
  return sequelize.transaction(async (transaction) => {
    const role = await models.Role.findOne({ where: { code }, transaction, lock: transaction.LOCK.UPDATE });
    if (!role) throw ApiError.notFound('Role not found.');
    if (role.scope !== 'PLATFORM') throw ApiError.conflict('Customer and seller roles are fixed: their access comes from their own account.');
    const unique = [...new Set(permissionCodes)];
    const perms = await models.Permission.findAll({ where: { code: unique }, transaction });
    if (perms.length !== unique.length) throw ApiError.validation({ permissions: 'One or more permissions do not exist.' });
    if (perms.some((p) => p.code.startsWith('seller_'))) throw ApiError.validation({ permissions: 'Seller-portal permissions cannot be given to staff roles.' });
    const before = (await models.RolePermission.findAll({ where: { roleId: role.id }, include: [{ model: models.Permission, as: 'permission' }], transaction })).map((rp) => rp.permission.code).sort();
    await models.RolePermission.destroy({ where: { roleId: role.id }, transaction });
    await models.RolePermission.bulkCreate(perms.map((p) => ({ roleId: role.id, permissionId: p.id })), { transaction });
    await recordAudit(req, { action: 'role.permissions_set', entityType: 'role', entityId: role.id, before: { code, permissions: before }, after: { code, permissions: unique.sort() } }, { transaction });
    return { code, permissions: unique.sort() };
  });
}

export async function listPermissions() {
  const all = await models.Permission.findAll({ order: [['code', 'ASC']] });
  return all.filter((p) => !p.code.startsWith('seller_')).map((p) => ({ code: p.code, module: p.module }));
}
