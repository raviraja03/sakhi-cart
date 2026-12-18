import { Router } from 'express';
import { env } from '../../config/env.js';
import { authenticate } from '../../middleware/authenticate.js';
import { requireAudience, requireSeller } from '../../middleware/authorize.js';
import { createRateLimiter } from '../../middleware/security.js';
import { validate } from '../../middleware/validate.js';
import { ApiError } from '../../utils/ApiError.js';
import { created, ok, okPaginated } from '../../utils/response.js';
import { recordAudit } from '../audit/audit.service.js';
import { imageUpload } from '../backoffice/images.js';
import { toCsv } from '../backoffice/reports.service.js';
import { sellerCatalogueRouter } from '../catalogue/catalogue.routes.js';
import { sellerDashboard } from './dashboard.service.js';
import * as earnings from './earnings.service.js';
import * as fulfilment from './fulfilment.service.js';
import { runSellerReport, sellerReportList } from './reports.service.js';
import * as returns from './returns.service.js';
import * as s from './seller.schemas.js';
import * as svc from './seller.service.js';
import { removeStoreImage, setStoreImage } from './store.service.js';

/**
 * The seller portal API. Every route is behind authenticate + the seller audience + requireSeller(), which takes the
 * seller from the signed-in membership (never from the request body or path). Services put that id in every query.
 */
export const sellerRouter = Router();
sellerRouter.use('/seller', authenticate, requireAudience('seller'));

const paged = (req, res, { items, total, ...meta }) =>
  okPaginated(req, res, items, { page: req.valid.query.page, pageSize: req.valid.query.pageSize, total }, meta);
const sid = (req) => req.seller.id;

sellerRouter.get('/seller/me', requireSeller(), async (req, res) =>
  ok(req, res, await svc.getSellerProfile(req.seller.id, req.seller)));
sellerRouter.get('/seller/dashboard', requireSeller(), async (req, res) => ok(req, res, await sellerDashboard(req.seller)));

// ---- Staff ---------------------------------------------------------------------------------------------------------
sellerRouter.get('/seller/staff', requireSeller({ permission: 'seller_profile.manage' }), async (req, res) =>
  ok(req, res, await svc.listStaff(req.seller.id)));
sellerRouter.post('/seller/staff', requireSeller({ permission: 'seller_profile.manage' }), validate({ body: s.createStaffBody }), async (req, res) =>
  created(req, res, await svc.createStaff(req, req.valid.body)));
sellerRouter.patch('/seller/staff/:userId', requireSeller({ permission: 'seller_profile.manage' }), validate({ params: s.userIdParams, body: s.updateStaffBody }), async (req, res) =>
  ok(req, res, await svc.updateStaff(req, req.valid.params.userId, req.valid.body)));

// ---- Store images (profile picture and cover) ------------------------------------------------------------------------
const profile = requireSeller({ permission: 'seller_profile.manage' });
const uploadLimiter = createRateLimiter({ windowMs: 60 * 60_000, limit: env.isTest ? 100_000 : 30, keyGenerator: (req) => req.auth.userId });
sellerRouter.post('/seller/profile/images/:kind', profile, uploadLimiter, validate({ params: s.imageParams }), imageUpload, async (req, res) =>
  created(req, res, await setStoreImage(req, sid(req), req.valid.params.kind, req.file.buffer)));
sellerRouter.delete('/seller/profile/images/:kind', profile, validate({ params: s.imageParams }), async (req, res) =>
  ok(req, res, await removeStoreImage(req, sid(req), req.valid.params.kind)));

// Products, variants, photographs, provenance claims and stock: modules/catalogue.
sellerRouter.use(sellerCatalogueRouter);

// ---- Orders and shipping ---------------------------------------------------------------------------------------------
const orders = requireSeller({ permission: 'seller_orders.manage' });
sellerRouter.get('/seller/orders', orders, validate({ query: s.listOrdersQuery }), async (req, res) => paged(req, res, await fulfilment.listOrders(sid(req), req.valid.query)));
sellerRouter.get('/seller/orders/:id', orders, validate({ params: s.idParams }), async (req, res) => ok(req, res, await fulfilment.getOrder(sid(req), req.valid.params.id)));
sellerRouter.post('/seller/orders/:id/accept', orders, validate({ params: s.idParams }), async (req, res) => ok(req, res, await fulfilment.acceptOrder(req, sid(req), req.valid.params.id)));
sellerRouter.post('/seller/orders/:id/pack', orders, validate({ params: s.idParams }), async (req, res) => ok(req, res, await fulfilment.packOrder(req, sid(req), req.valid.params.id)));
sellerRouter.post('/seller/orders/:id/dispatch', orders, validate({ params: s.idParams, body: s.dispatchBody }), async (req, res) =>
  ok(req, res, await fulfilment.dispatchOrder(req, sid(req), req.valid.params.id, req.valid.body)));
sellerRouter.patch('/seller/orders/:id/shipments/:shipmentId', orders, validate({ params: s.shipmentParams, body: s.shipmentUpdateBody }), async (req, res) =>
  ok(req, res, await fulfilment.updateShipment(req, sid(req), req.valid.params.id, req.valid.params.shipmentId, req.valid.body)));
sellerRouter.post('/seller/orders/:id/cancel', orders, validate({ params: s.idParams, body: s.cancelBody }), async (req, res) =>
  ok(req, res, await fulfilment.cancelOrder(req, sid(req), req.valid.params.id, req.valid.body)));

// ---- Returns ---------------------------------------------------------------------------------------------------------
sellerRouter.get('/seller/returns', orders, validate({ query: s.listReturnsQuery }), async (req, res) => paged(req, res, await returns.listReturns(sid(req), req.valid.query)));
sellerRouter.get('/seller/returns/:id', orders, validate({ params: s.idParams }), async (req, res) => ok(req, res, await returns.getReturn(sid(req), req.valid.params.id)));
sellerRouter.post('/seller/returns/:id/:action', orders, validate({ params: s.returnActionParams, body: s.returnActionBody }), async (req, res) => {
  const { id, action } = req.valid.params;
  if (action === 'reject' && !req.valid.body.note) throw ApiError.validation({ note: 'Tell the customer why the return is not accepted.' });
  ok(req, res, await returns.sellerReturnAction(req, sid(req), id, action, req.valid.body));
});

// ---- Earnings and payouts (owner) ------------------------------------------------------------------------------------
const finance = requireSeller({ permission: 'seller_finance.view' });
sellerRouter.get('/seller/earnings', finance, async (req, res) => ok(req, res, await earnings.earningsSummary(sid(req))));
sellerRouter.get('/seller/earnings/entries', finance, validate({ query: s.entriesQuery }), async (req, res) => paged(req, res, await earnings.listEntries(sid(req), req.valid.query)));
sellerRouter.get('/seller/settlements', finance, validate({ query: s.settlementsQuery }), async (req, res) => paged(req, res, await earnings.listSettlements(sid(req), req.valid.query)));
sellerRouter.get('/seller/earnings/commissions', finance, async (req, res) => ok(req, res, await earnings.commissionSummary(sid(req))));
sellerRouter.get('/seller/settlements/:id', finance, validate({ params: s.idParams }), async (req, res) => ok(req, res, await earnings.getSettlement(sid(req), req.valid.params.id)));
sellerRouter.get('/seller/settlements/:id/statement', finance, validate({ params: s.idParams }), async (req, res) => {
  const { settlementNumber, csv } = await earnings.settlementCsv(sid(req), req.valid.params.id);
  await recordAudit(req, { action: 'seller.statement_export', entityType: 'seller_settlement', entityId: req.valid.params.id });
  res.setHeader('Content-Disposition', `attachment; filename="sakhi-cart-statement-${settlementNumber}.csv"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  return res.send(csv);
});
sellerRouter.get('/seller/payouts', finance, validate({ query: s.payoutsQuery }), async (req, res) => paged(req, res, await earnings.listPayouts(sid(req), req.valid.query)));

// ---- Reports ---------------------------------------------------------------------------------------------------------
sellerRouter.get('/seller/reports', requireSeller(), async (req, res) => ok(req, res, sellerReportList(req.seller.permissions)));
sellerRouter.get('/seller/reports/:key', requireSeller(), validate({ params: s.reportParams, query: s.reportQuery }), async (req, res) => {
  const { format, from, to } = req.valid.query;
  const report = await runSellerReport(req.seller, req.valid.params.key, { from, to });
  if (format === 'json') return ok(req, res, report);
  await recordAudit(req, { action: 'seller.report_export', entityType: 'seller', entityId: sid(req), after: { report: report.key, format, from, to, rows: report.rows.length } });
  res.setHeader('Content-Disposition', `attachment; filename="sakhi-cart-${report.key}-${from}-to-${to}.csv"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  return res.send(toCsv(report));
});
