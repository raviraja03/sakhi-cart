import { Router } from 'express';
import { requirePermission } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { ok, okPaginated } from '../../utils/response.js';
import * as svc from './customers.service.js';
import { idParams, paginationQuery, q, z } from './shared.js';

export const customersRouter = Router();
const view = requirePermission('customers.view');
const listed = (req, res, { items, total }) => okPaginated(req, res, items, { page: req.valid.query.page, pageSize: req.valid.query.pageSize, total });

customersRouter.get('/admin/customers', view, validate({
  query: z.object({
    ...paginationQuery(25), q, status: z.enum(['PENDING', 'ACTIVE', 'SUSPENDED']).optional(),
    hasOrders: z.enum(['true', 'false']).transform((v) => v === 'true').optional(), sort: z.enum(['newest', 'orders', 'spend', 'recent']).default('newest'),
  }).strict(),
}), async (req, res) => listed(req, res, await svc.listCustomers(req.valid.query)));
customersRouter.get('/admin/customers/:id', view, validate({ params: idParams }), async (req, res) => ok(req, res, await svc.getCustomer(req, req.valid.params.id)));
customersRouter.get('/admin/customers/:id/orders', view, validate({ params: idParams, query: z.object(paginationQuery(10)).strict() }), async (req, res) =>
  listed(req, res, await svc.customerOrders(req.valid.params.id, req.valid.query)));
customersRouter.post('/admin/customers/:id/status', requirePermission('customers.manage'), validate({
  params: idParams, body: z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']), reason: z.string().trim().min(5, 'Give a reason (at least 5 characters).').max(500) }).strict(),
}), async (req, res) => ok(req, res, await svc.setCustomerStatus(req, req.valid.params.id, req.valid.body)));
