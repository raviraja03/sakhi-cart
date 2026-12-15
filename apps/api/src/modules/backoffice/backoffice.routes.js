import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { ok } from '../../utils/response.js';
import { customersRouter } from './customers.routes.js';
import { getDashboard } from './dashboard.service.js';

/**
 * Admin panel modules (dashboard, customers, orders, finance, content, enquiries, support, reports, settings).
 * Mounted inside adminRouter, so every route already requires an admin-portal session and MFA when enforced; each route
 * then checks its own permission.
 */
export const backofficeRouter = Router();

backofficeRouter.get('/admin/dashboard', validate({ query: z.object({ days: z.coerce.number().int().refine((d) => [7, 30, 90, 365].includes(d), 'Use 7, 30, 90 or 365.').default(30) }).strict() }), async (req, res) =>
  ok(req, res, await getDashboard(req.auth, req.valid.query)));

backofficeRouter.use(customersRouter);
