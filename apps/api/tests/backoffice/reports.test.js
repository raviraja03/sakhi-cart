import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { models } from '../../src/db/models/index.js';
import { safeCell } from '../../src/modules/backoffice/reports.service.js';
import { clearTransactionalData, prepareDatabase, reseed, sequelize } from '../helpers/db.js';
import { bearer, makeAccount, resetRoleCache, signIn } from '../helpers/auth.js';
import { placedOrder } from '../helpers/commerce.js';

const app = createApp();
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
async function as(role) {
  const { token } = await signIn(app, 'admin', await makeAccount({ roles: [role] }));
  return (p) => request(app).get(`/api/v1${p}`).set(bearer(token));
}
const binary = (res, cb) => { const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); };

describe('admin: reports and exports', () => {
  before(async () => { await prepareDatabase(); await reseed(); });
  beforeEach(async () => { await clearTransactionalData(); resetRoleCache(); });
  after(async () => { await clearTransactionalData(); await sequelize.close(); });

  it('reports sales, products, sellers and orders for a period', async () => {
    const customer = await makeAccount({ fullName: '=HYPERLINK("http://evil")' });
    const a = await placedOrder({ customer, quantity: 2 });
    const c = await placedOrder({ seller: a, status: 'CANCELLED' });
    await c.sellerOrders[0].update({ status: 'CANCELLED' }); // cancellation cancels the seller's part too
    await models.Refund.create({ paymentId: a.payment.id, orderId: a.order.id, amountMinor: 20000, status: 'COMPLETED', completedAt: new Date() });
    const get = await as('FINANCE_MANAGER');
    const d = today();
    const sales = (await get(`/admin/reports/sales?from=${d}&to=${d}`).expect(200)).body.data;
    assert.deepEqual(sales.rows, [{ date: d, orders: 2, cancelled: 1, gross: 100000, discounts: 0, shipping: 0, refunds: 20000, net: 80000 }]);
    assert.equal(sales.totals.net, 80000);
    const products = (await get(`/admin/reports/products?from=${d}&to=${d}`).expect(200)).body.data;
    assert.equal(products.rows[0].units, 2);
    const sellers = (await get(`/admin/reports/sellers?from=${d}&to=${d}`).expect(200)).body.data;
    assert.deepEqual([sellers.rows[0].orders, sellers.rows[0].cancelled, sellers.rows[0].sales], [2, 1, 100000]);
    const orders = (await get(`/admin/reports/orders?from=${d}&to=${d}`).expect(200)).body.data;
    assert.equal(orders.rows.length, 2);
    assert.equal(orders.rows.find((r) => r.status !== 'CANCELLED').refunded, 20000);
    await get(`/admin/reports/sales?from=${d}&to=2020-01-01`).expect(400);
    await get(`/admin/reports/nope?from=${d}&to=${d}`).expect(400);
  });

  it('exports CSV and XLSX with formula injection neutralised, and audits the export', async () => {
    await placedOrder({ customer: await makeAccount({ fullName: '=HYPERLINK("http://evil")' }) });
    const get = await as('FINANCE_MANAGER');
    const d = today();
    const csv = await get(`/admin/reports/orders?from=${d}&to=${d}&format=csv`).expect(200).expect('Content-Type', /text\/csv/);
    assert.match(csv.headers['content-disposition'], /attachment; filename="sakhi-cart-orders-/);
    assert.ok(csv.text.startsWith('﻿Order,'));
    assert.match(csv.text, /"'=HYPERLINK\(""http:\/\/evil""\)"/);
    assert.match(csv.text, /,500\.00,/, 'money in rupees');
    const xlsx = await get(`/admin/reports/orders?from=${d}&to=${d}&format=xlsx`).buffer(true).parse(binary).expect(200);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(xlsx.body);
    const sheet = book.getWorksheet('Orders');
    assert.equal(sheet.getRow(1).getCell(1).value, 'Order');
    assert.equal(String(sheet.getRow(2).getCell(3).value), `'=HYPERLINK("http://evil")`);
    assert.ok(await models.AuditLog.findOne({ where: { action: 'report.export' } }));
    assert.equal(safeCell('-1+1'), "'-1+1");
    assert.equal(safeCell(12), 12);
  });

  it('separates viewing from exporting, and hides finance reconciliation from operations', async () => {
    const d = today();
    const ops = await as('ORDER_OPERATIONS');
    await ops(`/admin/reports/sales?from=${d}&to=${d}`).expect(200);
    await ops(`/admin/reports/sales?from=${d}&to=${d}&format=csv`).expect(403);
    await ops(`/admin/reports/reconciliation?from=${d}&to=${d}`).expect(403);
    assert.ok(!(await ops('/admin/reports').expect(200)).body.data.some((r) => r.key === 'reconciliation'));
    const content = await as('CONTENT_MANAGER');
    assert.deepEqual((await content('/admin/reports').expect(200)).body.data, []);
    await content(`/admin/reports/sales?from=${d}&to=${d}`).expect(403);
  });
});
