import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { ok, okPaginated } from '../../utils/response.js';
import { listProductsQuery, productParams } from './products.schemas.js';
import { getProductBySlug, listProducts } from './products.service.js';

export const productsRouter = Router();

productsRouter.get('/products', validate({ query: listProductsQuery }), async (req, res) => {
  const { page, pageSize } = req.valid.query;
  const { items, total } = await listProducts(req.valid.query);
  res.setHeader('Cache-Control', 'public, max-age=30');
  okPaginated(req, res, items, { page, pageSize, total });
});

productsRouter.get('/products/:slug', validate({ params: productParams }), async (req, res) => {
  const product = await getProductBySlug(req.valid.params.slug);
  res.setHeader('Cache-Control', 'public, max-age=30');
  ok(req, res, product);
});
