import { Router } from 'express';
import { requirePermission } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { created, ok, okPaginated } from '../../utils/response.js';
import * as orders from './orders.service.js';
import * as returns from './returns.service.js';
import { dateParam, idParams, paginationQuery, q, uuid, z } from './shared.js';

export const ordersRouter = Router();
const listed = (req, res, { items, total }) => okPaginated(req, res, items, { page: req.valid.query.page, pageSize: req.valid.query.pageSize, total });
const reason = z.string().trim().min(5, 'Give a reason (at least 5 characters).').max(1000);
const ORDER_STATUSES = ['PENDING_PAYMENT', 'CONFIRMED', 'PROCESSING', 'PARTIALLY_SHIPPED', 'SHIPPED', 'PARTIALLY_DELIVERED', 'DELIVERED', 'CANCELLED', 'COMPLETED'];
const SHIPMENT_STATUSES = ['LABEL_CREATED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED', 'RTO_INITIATED', 'RTO_DELIVERED', 'CANCELLED'];

ordersRouter.get('/admin/orders', requirePermission('orders.view'), validate({
  query: z.object({
    ...paginationQuery(25), q,
    status: z.union([z.enum(ORDER_STATUSES), z.array(z.enum(ORDER_STATUSES)).max(9)]).transform((v) => [].concat(v)).optional(),
    paymentStatus: z.enum(['PENDING', 'AUTHORIZED', 'PAID', 'COD_PENDING', 'FAILED', 'PARTIALLY_REFUNDED', 'REFUNDED']).optional(),
    paymentMethod: z.enum(['ONLINE', 'COD']).optional(),
    sellerId: uuid.optional(), from: dateParam.optional(), to: dateParam.optional(),
  }).strict(),
}), async (req, res) => listed(req, res, await orders.listOrders(req.valid.query)));
ordersRouter.get('/admin/orders/:id', requirePermission('orders.view'), validate({ params: idParams }), async (req, res) => ok(req, res, await orders.getOrder(req.valid.params.id)));
ordersRouter.post('/admin/orders/:id/cancel', requirePermission('orders.cancel'), validate({ params: idParams, body: z.object({ reason }).strict() }), async (req, res) =>
  ok(req, res, await orders.cancelOrder(req, req.valid.params.id, req.valid.body)));

ordersRouter.post('/admin/orders/:id/seller-orders/:sellerOrderId/shipments', requirePermission('shipments.manage'), validate({
  params: { id: uuid, sellerOrderId: uuid },
  body: z.object({ carrier: z.string().trim().min(2).max(60), trackingNumber: z.string().trim().min(3).max(60).optional(), trackingUrl: z.url().max(300).optional() }).strict(),
}), async (req, res) => created(req, res, await orders.createShipment(req, req.valid.params.id, req.valid.params.sellerOrderId, req.valid.body)));
ordersRouter.patch('/admin/shipments/:id', requirePermission('shipments.manage'), validate({
  params: idParams,
  body: z.object({
    status: z.enum(SHIPMENT_STATUSES), description: z.string().trim().max(300).optional(), location: z.string().trim().max(120).optional(),
    carrier: z.string().trim().min(2).max(60).optional(), trackingNumber: z.string().trim().min(3).max(60).optional(), trackingUrl: z.url().max(300).optional(),
  }).strict(),
}), async (req, res) => ok(req, res, await orders.updateShipment(req, req.valid.params.id, req.valid.body)));

// Returns
const RETURN_STATUSES = ['OPEN', 'REQUESTED', 'APPROVED', 'REJECTED', 'RECEIVED', 'REFUNDED', 'CLOSED'];
ordersRouter.get('/admin/returns', requirePermission('orders.view'), validate({
  query: z.object({ ...paginationQuery(25), q, status: z.enum(RETURN_STATUSES).optional(), sellerId: uuid.optional() }).strict(),
}), async (req, res) => listed(req, res, await returns.listReturns(req.valid.query)));
ordersRouter.post('/admin/orders/:id/returns', requirePermission('orders.manage'), validate({
  params: idParams,
  body: z.object({
    orderItemId: uuid, quantity: z.number().int().min(1).max(99),
    reasonCode: z.enum(['DAMAGED', 'WRONG_ITEM', 'NOT_AS_DESCRIBED', 'SIZE_OR_FIT', 'CHANGED_MIND', 'OTHER']), reasonText: z.string().trim().max(1000).optional(),
  }).strict(),
}), async (req, res) => created(req, res, await returns.createReturn(req, req.valid.params.id, req.valid.body)));
for (const action of ['approve', 'reject', 'receive', 'close']) {
  const body = action === 'reject' ? z.object({ note: reason }).strict()
    : action === 'receive' ? z.object({ restock: z.boolean().default(false), note: z.string().trim().max(1000).optional() }).strict()
      : z.object({ note: z.string().trim().max(1000).optional() }).strict();
  ordersRouter.post(`/admin/returns/:id/${action}`, requirePermission('orders.manage'), validate({ params: idParams, body }), async (req, res) =>
    ok(req, res, await returns.returnAction(req, req.valid.params.id, action, req.valid.body)));
}
ordersRouter.post('/admin/returns/:id/refund', requirePermission('orders.manage'), validate({ params: idParams }), async (req, res) =>
  created(req, res, await returns.refundReturn(req, req.valid.params.id)));

// Refunds
ordersRouter.get('/admin/refunds', requirePermission('orders.view'), validate({
  query: z.object({ ...paginationQuery(25), q, status: z.enum(['OPEN', 'REQUESTED', 'APPROVED', 'PROCESSING', 'COMPLETED', 'FAILED', 'REJECTED']).optional() }).strict(),
}), async (req, res) => listed(req, res, await returns.listRefunds(req.valid.query)));
ordersRouter.post('/admin/orders/:id/refunds', requirePermission('orders.manage'), validate({
  params: idParams,
  body: z.object({ amountMinor: z.number().int().min(1), reason, orderItemId: uuid.optional() }).strict(),
}), async (req, res) => created(req, res, await returns.requestRefund(req, req.valid.params.id, req.valid.body)));
ordersRouter.post('/admin/refunds/:id/approve', requirePermission('refunds.approve'), validate({ params: idParams, body: z.object({ note: z.string().trim().max(1000).optional() }).strict() }), async (req, res) =>
  ok(req, res, await returns.refundAction(req, req.valid.params.id, 'approve', req.valid.body)));
ordersRouter.post('/admin/refunds/:id/retry', requirePermission('refunds.approve'), validate({ params: idParams, body: z.object({ note: z.string().trim().max(1000).optional() }).strict() }), async (req, res) =>
  ok(req, res, await returns.refundAction(req, req.valid.params.id, 'retry', req.valid.body)));
ordersRouter.post('/admin/refunds/:id/reject', requirePermission('refunds.approve'), validate({ params: idParams, body: z.object({ note: reason }).strict() }), async (req, res) =>
  ok(req, res, await returns.refundAction(req, req.valid.params.id, 'reject', req.valid.body)));
ordersRouter.post('/admin/refunds/:id/complete', requirePermission('refunds.approve'), validate({
  params: idParams, body: z.object({ reference: z.string().trim().min(4, 'Enter the bank or UPI transfer reference.').max(80) }).strict(),
}), async (req, res) => ok(req, res, await returns.refundAction(req, req.valid.params.id, 'complete', req.valid.body)));
ordersRouter.post('/admin/refunds/:id/fail', requirePermission('refunds.approve'), validate({ params: idParams, body: z.object({ note: reason }).strict() }), async (req, res) =>
  ok(req, res, await returns.refundAction(req, req.valid.params.id, 'fail', req.valid.body)));
