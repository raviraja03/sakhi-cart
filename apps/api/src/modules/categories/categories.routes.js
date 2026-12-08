import { Router } from 'express';
import { ok } from '../../utils/response.js';
import { listCategoryTree } from './categories.service.js';

export const categoriesRouter = Router();

categoriesRouter.get('/categories', async (req, res) => {
  const tree = await listCategoryTree();
  res.setHeader('Cache-Control', 'public, max-age=60');
  ok(req, res, tree);
});
