import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { ApiError } from '../../utils/ApiError.js';
import { ok } from '../../utils/response.js';
import { recordAudit } from '../audit/audit.service.js';
import { reportList, runReport, toCsv, toXlsx } from './reports.service.js';
import { dateParam, z } from './shared.js';

export const reportsRouter = Router();

reportsRouter.get('/admin/reports', async (req, res) => ok(req, res, reportList(req.auth.permissions)));

reportsRouter.get('/admin/reports/:key', validate({
  params: { key: z.enum(['sales', 'products', 'sellers', 'orders', 'ledger', 'platform_earnings', 'settlements', 'payouts', 'seller_balances', 'reconciliation']) },
  query: z.object({ from: dateParam, to: dateParam, format: z.enum(['json', 'csv', 'xlsx']).default('json') }).strict()
    .refine((v) => v.from <= v.to, { message: 'The start must not be after the end.', path: ['from'] }),
}), async (req, res) => {
  const { format, from, to } = req.valid.query;
  if (format !== 'json' && !req.auth.permissions.includes('reports.export')) throw ApiError.forbidden('Your role can view reports but not export them.');
  const report = await runReport(req.auth, req.valid.params.key, { from, to });
  if (format === 'json') return ok(req, res, report);
  // Data leaving the system is recorded: who exported what, for which period.
  await recordAudit(req, { action: 'report.export', entityType: 'report', after: { report: report.key, format, from, to, rows: report.rows.length } });
  const name = `sakhi-cart-${report.key}-${from}-to-${to}.${format}`;
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.setHeader('Cache-Control', 'no-store');
  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    return res.send(toCsv(report));
  }
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  return res.send(await toXlsx(report));
});
