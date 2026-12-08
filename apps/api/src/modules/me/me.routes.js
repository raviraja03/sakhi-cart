import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { requireRole } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { created, ok, okPaginated } from '../../utils/response.js';
import {
  changePasswordBody, createAddressBody, idParams, listOrdersQuery, updateAddressBody, updateProfileBody,
} from './me.schemas.js';
import * as svc from './me.service.js';

export const meRouter = Router();
meRouter.use('/me', authenticate);

meRouter.get('/me', async (req, res) => ok(req, res, await svc.getMe(req.auth.userId)));
meRouter.patch('/me', validate({ body: updateProfileBody }), async (req, res) => ok(req, res, await svc.updateMe(req, req.valid.body)));

meRouter.post('/me/password', validate({ body: changePasswordBody }), async (req, res) => {
  await svc.changePassword(req, req.valid.body);
  res.status(204).end();
});

meRouter.get('/me/sessions', async (req, res) => ok(req, res, await svc.listMySessions(req)));
meRouter.delete('/me/sessions/:id', validate({ params: idParams }), async (req, res) => {
  await svc.revokeMySession(req, req.valid.params.id);
  res.status(204).end();
});

// Customer-only resources. The user id always comes from the token, never from the URL or body.
const customerOnly = requireRole('CUSTOMER');
meRouter.get('/me/addresses', customerOnly, async (req, res) => ok(req, res, await svc.listAddresses(req.auth.userId)));
meRouter.post('/me/addresses', customerOnly, validate({ body: createAddressBody }), async (req, res) =>
  created(req, res, await svc.createAddress(req.auth.userId, req.valid.body)));
meRouter.patch('/me/addresses/:id', customerOnly, validate({ params: idParams, body: updateAddressBody }), async (req, res) =>
  ok(req, res, await svc.updateAddress(req.auth.userId, req.valid.params.id, req.valid.body)));
meRouter.delete('/me/addresses/:id', customerOnly, validate({ params: idParams }), async (req, res) => {
  await svc.deleteAddress(req.auth.userId, req.valid.params.id);
  res.status(204).end();
});

meRouter.get('/me/orders', customerOnly, validate({ query: listOrdersQuery }), async (req, res) => {
  const { items, total } = await svc.listMyOrders(req.auth.userId, req.valid.query);
  okPaginated(req, res, items, { page: req.valid.query.page, pageSize: req.valid.query.pageSize, total });
});
meRouter.get('/me/orders/:id', customerOnly, validate({ params: idParams }), async (req, res) =>
  ok(req, res, await svc.getMyOrder(req.auth.userId, req.valid.params.id)));
