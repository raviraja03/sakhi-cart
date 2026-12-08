import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { requireAudience, requireSeller } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { created, ok, okPaginated } from '../../utils/response.js';
import {
  createStaffBody, idParams, listOrdersQuery, listProductsQuery, updateProductBody, updateStaffBody, userIdParams,
} from './seller.schemas.js';
import * as svc from './seller.service.js';

export const sellerRouter = Router();
sellerRouter.use('/seller', authenticate, requireAudience('seller'));

sellerRouter.get('/seller/me', requireSeller(), async (req, res) =>
  ok(req, res, await svc.getSellerProfile(req.seller.id, req.seller)));

sellerRouter.get('/seller/staff', requireSeller({ permission: 'seller_profile.manage' }), async (req, res) =>
  ok(req, res, await svc.listStaff(req.seller.id)));
sellerRouter.post('/seller/staff', requireSeller({ permission: 'seller_profile.manage' }), validate({ body: createStaffBody }), async (req, res) =>
  created(req, res, await svc.createStaff(req, req.valid.body)));
sellerRouter.patch('/seller/staff/:userId', requireSeller({ permission: 'seller_profile.manage' }), validate({ params: userIdParams, body: updateStaffBody }), async (req, res) =>
  ok(req, res, await svc.updateStaff(req, req.valid.params.userId, req.valid.body)));

const products = requireSeller({ permission: 'seller_products.manage' });
sellerRouter.get('/seller/products', products, validate({ query: listProductsQuery }), async (req, res) => {
  const { items, total } = await svc.listProducts(req.seller.id, req.valid.query);
  okPaginated(req, res, items, { page: req.valid.query.page, pageSize: req.valid.query.pageSize, total });
});
sellerRouter.get('/seller/products/:id', products, validate({ params: idParams }), async (req, res) =>
  ok(req, res, await svc.getProduct(req.seller.id, req.valid.params.id)));
sellerRouter.patch('/seller/products/:id', products, validate({ params: idParams, body: updateProductBody }), async (req, res) =>
  ok(req, res, await svc.updateProduct(req, req.valid.params.id, req.valid.body)));

const orders = requireSeller({ permission: 'seller_orders.manage' });
sellerRouter.get('/seller/orders', orders, validate({ query: listOrdersQuery }), async (req, res) => {
  const { items, total } = await svc.listOrders(req.seller.id, req.valid.query);
  okPaginated(req, res, items, { page: req.valid.query.page, pageSize: req.valid.query.pageSize, total });
});
sellerRouter.get('/seller/orders/:id', orders, validate({ params: idParams }), async (req, res) =>
  ok(req, res, await svc.getOrder(req.seller.id, req.valid.params.id)));
