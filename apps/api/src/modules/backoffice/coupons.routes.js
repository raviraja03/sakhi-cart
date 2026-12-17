import { Router } from 'express';
import { QueryTypes } from 'sequelize';
import { z } from 'zod';
import { models, sequelize } from '../../db/models/index.js';
import { requirePermission } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { ApiError } from '../../utils/ApiError.js';
import { created, ok, okPaginated } from '../../utils/response.js';
import { recordAudit } from '../audit/audit.service.js';
import { reconcileOpenPayments, reconcilePayment, retryRefunds } from '../checkout/payments.service.js';
import { idParams } from './shared.js';

/**
 * Coupons (coupons.manage) and payment reconciliation on demand (payments.reconcile).
 *
 * A coupon that has been used keeps its code, type and value (orders refer to it); it can still be paused, re-dated or given
 * new limits. Values: PERCENT in basis points (1000 = 10%, optional cap in paise), FIXED in paise, FREE_SHIPPING (no value).
 */
export const couponsRouter = Router();
const select = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });

const couponFields = {
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,32}$/, 'Use 3 to 32 letters, digits, dashes or underscores.'),
  description: z.string().trim().max(300).nullable().optional(),
  discountType: z.enum(['PERCENT', 'FIXED', 'FREE_SHIPPING']),
  discountValue: z.number().int().min(0).max(100_000_000),
  maxDiscountMinor: z.number().int().min(1).nullable().optional(),
  minOrderMinor: z.number().int().min(0),
  sellerId: z.uuid().nullable().optional(),
  startsAt: z.coerce.date().nullable().optional(),
  endsAt: z.coerce.date().nullable().optional(),
  usageLimitTotal: z.number().int().min(1).nullable().optional(),
  usageLimitPerUser: z.number().int().min(1).nullable().optional(),
  isActive: z.boolean().optional(),
};
const checkValue = (v, ctx) => {
  if (v.discountType === 'PERCENT' && !(v.discountValue >= 1 && v.discountValue <= 10000)) ctx.addIssue({ code: 'custom', path: ['discountValue'], message: 'A percentage is 1 to 10000 basis points (0.01% to 100%).' });
  if (v.discountType === 'FIXED' && !(v.discountValue > 0)) ctx.addIssue({ code: 'custom', path: ['discountValue'], message: 'Enter the amount off in paise.' });
  if (v.discountType === 'FREE_SHIPPING' && v.discountValue) ctx.addIssue({ code: 'custom', path: ['discountValue'], message: 'A free-shipping coupon has no value.' });
  if (v.startsAt && v.endsAt && v.endsAt <= v.startsAt) ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'The end must be after the start.' });
};
// Defaults apply when creating only; an edit changes exactly the fields it names.
const createBody = z.object({ ...couponFields, discountValue: couponFields.discountValue.default(0), minOrderMinor: couponFields.minOrderMinor.default(0) }).strict().superRefine(checkValue);
const updateBody = z.object(Object.fromEntries(Object.entries(couponFields).map(([k, s]) => [k, s.optional()]))).strict();

const toCoupon = (c) => ({
  id: c.id, code: c.code, description: c.description, discountType: c.discount_type ?? c.discountType, discountValue: c.discount_value ?? c.discountValue,
  maxDiscountMinor: c.max_discount_minor ?? c.maxDiscountMinor, minOrderMinor: c.min_order_minor ?? c.minOrderMinor, sellerId: c.seller_id ?? c.sellerId,
  sellerName: c.seller_name ?? null, startsAt: c.starts_at ?? c.startsAt, endsAt: c.ends_at ?? c.endsAt, usageLimitTotal: c.usage_limit_total ?? c.usageLimitTotal,
  usageLimitPerUser: c.usage_limit_per_user ?? c.usageLimitPerUser, usedCount: c.used_count ?? c.usedCount, isActive: c.is_active ?? c.isActive,
  discountGivenMinor: Number(c.discount_given ?? 0), createdAt: c.created_at ?? c.createdAt,
});

couponsRouter.get('/admin/coupons', requirePermission('coupons.manage'), validate({
  query: z.object({ q: z.string().trim().max(40).optional(), active: z.enum(['true', 'false']).optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) }).strict(),
}), async (req, res) => {
  const { q, active, page, pageSize } = req.valid.query;
  const where = ['1=1'];
  if (q) where.push('c.code ILIKE :like');
  if (active) where.push('c.is_active = :active');
  const params = { like: `%${q ?? ''}%`, active: active === 'true', limit: pageSize, offset: (page - 1) * pageSize };
  const [{ total }] = await select(`SELECT count(*)::int AS total FROM coupons c WHERE ${where.join(' AND ')}`, params);
  const items = await select(
    `SELECT c.*, s.display_name AS seller_name, (SELECT coalesce(sum(r.discount_minor), 0) FROM coupon_redemptions r WHERE r.coupon_id = c.id) AS discount_given
       FROM coupons c LEFT JOIN sellers s ON s.id = c.seller_id WHERE ${where.join(' AND ')} ORDER BY c.created_at DESC LIMIT :limit OFFSET :offset`,
    params,
  );
  okPaginated(req, res, items.map(toCoupon), { page, pageSize, total });
});

couponsRouter.post('/admin/coupons', requirePermission('coupons.manage'), validate({ body: createBody }), async (req, res) => {
  const body = req.valid.body;
  const coupon = await sequelize.transaction(async (transaction) => {
    const [taken] = await sequelize.query('SELECT id FROM coupons WHERE upper(code) = :code', { replacements: { code: body.code }, transaction, type: QueryTypes.SELECT });
    if (taken) throw ApiError.validation({ code: 'Another coupon already uses this code.' });
    const c = await models.Coupon.create({ ...body, createdBy: req.auth.userId }, { transaction });
    await recordAudit(req, { action: 'coupon.create', entityType: 'coupon', entityId: c.id, after: body }, { transaction });
    return c;
  });
  created(req, res, toCoupon(coupon.get({ plain: true })));
});

couponsRouter.patch('/admin/coupons/:id', requirePermission('coupons.manage'), validate({ params: idParams, body: updateBody }), async (req, res) => {
  const changes = req.valid.body;
  const coupon = await sequelize.transaction(async (transaction) => {
    const c = await models.Coupon.findByPk(req.valid.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!c) throw ApiError.notFound('Coupon not found.');
    const used = c.usedCount > 0 || (await models.CouponRedemption.count({ where: { couponId: c.id }, transaction })) > 0;
    const fixed = ['code', 'discountType', 'discountValue', 'sellerId'].filter((k) => k in changes && String(changes[k]) !== String(c[k]));
    if (used && fixed.length) throw new ApiError(409, 'COUPON_IN_USE', 'This coupon has been used, so its code, type, value and seller cannot change. Create a new coupon instead.');
    const next = { ...c.get({ plain: true }), ...changes };
    const issues = [];
    checkValue(next, { addIssue: (i) => issues.push(i) });
    if (issues.length) throw ApiError.validation(Object.fromEntries(issues.map((i) => [i.path[0], i.message])));
    if (next.usageLimitTotal && next.usageLimitTotal < c.usedCount) throw ApiError.validation({ usageLimitTotal: `It has already been used ${c.usedCount} times.` });
    const before = c.get({ plain: true });
    await c.update(changes, { transaction });
    await recordAudit(req, { action: 'coupon.update', entityType: 'coupon', entityId: c.id, before, after: changes }, { transaction });
    return c;
  });
  ok(req, res, toCoupon(coupon.get({ plain: true })));
});

couponsRouter.post('/admin/finance/payments/reconcile', requirePermission('payments.reconcile'), async (req, res) => {
  const payments = await reconcileOpenPayments({ limit: 200 });
  const refunds = await retryRefunds({ limit: 200, now: new Date(Date.now() + 3_600_000) });
  await recordAudit(req, { action: 'payments.reconcile', entityType: 'payment', after: { payments, refunds } });
  ok(req, res, { payments, refunds });
});

couponsRouter.post('/admin/finance/payments/:id/refresh', requirePermission('payments.reconcile'), validate({ params: idParams }), async (req, res) => {
  const result = await reconcilePayment(req.valid.params.id);
  await recordAudit(req, { action: 'payment.refresh', entityType: 'payment', entityId: req.valid.params.id, after: result });
  ok(req, res, result);
});
