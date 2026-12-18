import { Router } from 'express';
import { requirePermission } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { ok } from '../../utils/response.js';
import { categoriesRouter } from './categories.routes.js';
import { cmsRouter } from './cms.routes.js';
import { couponsRouter } from './coupons.routes.js';
import { reportsRouter } from './reports.routes.js';
import { serviceRouter } from './service.routes.js';
import { settingsRouter } from './settings.routes.js';
import { customersRouter } from './customers.routes.js';
import { financeRouter } from './finance.routes.js';
import { ordersRouter } from './orders.routes.js';
import { getDashboard } from './dashboard.service.js';
import { sellerPerformance } from './sellers.service.js';
import { idParams, z } from './shared.js';
import { adminNotificationsRouter } from '../notifications/notifications.routes.js';

/**
 * Admin panel modules (dashboard, customers, orders, finance, content, enquiries, support, reports, settings).
 * Mounted inside adminRouter, so every route already requires an admin-portal session and MFA when enforced; each route
 * then checks its own permission.
 */
export const backofficeRouter = Router();

backofficeRouter.get('/admin/dashboard', validate({ query: z.object({ days: z.coerce.number().int().refine((d) => [7, 30, 90, 365].includes(d), 'Use 7, 30, 90 or 365.').default(30) }).strict() }), async (req, res) =>
  ok(req, res, await getDashboard(req.auth, req.valid.query)));

backofficeRouter.use(customersRouter);
backofficeRouter.use(categoriesRouter);
backofficeRouter.use(ordersRouter);
backofficeRouter.use(financeRouter);
backofficeRouter.use(cmsRouter);
backofficeRouter.use(serviceRouter);
backofficeRouter.use(reportsRouter);
backofficeRouter.use(settingsRouter);
backofficeRouter.use(couponsRouter);
backofficeRouter.use(adminNotificationsRouter);

backofficeRouter.get('/admin/sellers/:id/performance', requirePermission('sellers.view'), validate({
  params: idParams, query: z.object({ days: z.coerce.number().int().refine((d) => [30, 90, 365].includes(d), 'Use 30, 90 or 365.').default(90) }).strict(),
}), async (req, res) => ok(req, res, await sellerPerformance(req.valid.params.id, req.valid.query)));
