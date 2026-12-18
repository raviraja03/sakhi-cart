import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { models } from '../../src/db/models/index.js';
import { clearTransactionalData, prepareDatabase, reseed, sequelize } from '../helpers/db.js';
import { bearer, makeAccount, resetRoleCache, signIn } from '../helpers/auth.js';
import { placedOrder } from '../helpers/commerce.js';

const app = createApp();
async function staff(role) {
  const { token } = await signIn(app, 'admin', await makeAccount({ roles: [role] }));
  return { get: (p) => request(app).get(`/api/v1${p}`).set(bearer(token)), post: (p, b) => request(app).post(`/api/v1${p}`).set(bearer(token)).send(b) };
}
/** Rules apply only once someone other than their author approves them. */
async function approvedRule(author, approver, body) {
  const rule = (await author.post('/admin/finance/commission-rules', body).expect(201)).body.data;
  await approver.post(`/admin/finance/commission-rules/${rule.id}/approve`, {}).expect(200);
  return rule;
}
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
async function delivered(options = {}) {
  const o = await placedOrder({ status: 'DELIVERED', ...options });
  await o.sellerOrders[0].update({ status: 'DELIVERED' });
  return o;
}

describe('admin: finance', () => {
  before(async () => { await prepareDatabase(); await reseed(); });
  beforeEach(async () => {
    await clearTransactionalData();
    resetRoleCache();
    await models.SystemSetting.update({ value: 0 }, { where: { key: 'finance.settlement_hold_days' } });
  });
  after(async () => {
    await models.SystemSetting.update({ value: 7 }, { where: { key: 'finance.settlement_hold_days' } });
    await clearTransactionalData();
    await sequelize.close();
  });

  it('computes commissions only where a rule exists, most specific rule first', async () => {
    const a = await delivered({ quantity: 2 }); // 1,000.00
    const b = await delivered(); // another seller, 500.00
    const fin = await staff('FINANCE_MANAGER');
    const none = (await fin.post('/admin/finance/commissions/compute').expect(200)).body.data;
    assert.deepEqual([none.created.earnings, none.unpriced], [0, 2], 'no rates are assumed');

    const from = new Date(Date.now() - 86_400_000).toISOString();
    const approver = await staff('FINANCE_MANAGER');
    await approvedRule(fin, approver, { name: 'Platform 10%', scope: 'GLOBAL', rateBps: 1000, effectiveFrom: from });
    await approvedRule(fin, approver, { name: 'SHG 5% + Rs 2', scope: 'SELLER', sellerId: a.seller.id, rateBps: 500, fixedFeeMinor: 200, effectiveFrom: from });
    await fin.post('/admin/finance/commission-rules', { name: 'Bad', scope: 'SELLER', rateBps: 500, effectiveFrom: from }).expect(400);
    const done = (await fin.post('/admin/finance/commissions/compute').expect(200)).body.data;
    assert.equal(done.created.earnings, 2);
    const entries = (await fin.get('/admin/finance/commissions').expect(200)).body.data;
    const ea = entries.find((e) => e.orderNumber === a.order.orderNumber);
    assert.equal(ea.commissionMinor, 5000 + 400, 'seller rule beats the global one: 5% of 1,000 + Rs 2 per unit');
    assert.equal(ea.netMinor, 100000 - 5400);
    assert.equal(ea.status, 'ELIGIBLE');
    assert.equal(entries.find((e) => e.orderNumber === b.order.orderNumber).commissionMinor, 5000);
    assert.equal((await fin.post('/admin/finance/commissions/compute').expect(200)).body.data.created.earnings, 0, 'idempotent');
  });

  it('holds earnings for the returns window and deducts refunded items with a refund line', async () => {
    await models.SystemSetting.update({ value: 7 }, { where: { key: 'finance.settlement_hold_days' } });
    const a = await delivered();
    const fin = await staff('FINANCE_MANAGER');
    await approvedRule(fin, await staff('FINANCE_MANAGER'), { name: 'Platform', scope: 'GLOBAL', rateBps: 1000, effectiveFrom: new Date(Date.now() - 86_400_000).toISOString() });
    await fin.post('/admin/finance/commissions/compute').expect(200);
    assert.equal((await fin.get('/admin/finance/commissions').expect(200)).body.data[0].status, 'PENDING');
    await models.Refund.create({ paymentId: a.payment.id, orderId: a.order.id, orderItemId: a.items[0].id, amountMinor: 50000, status: 'COMPLETED', completedAt: new Date() });
    await a.items[0].update({ status: 'RETURNED' });
    assert.equal((await fin.post('/admin/finance/commissions/compute').expect(200)).body.data.created.refunds, 1);
    const lines = (await fin.get('/admin/finance/ledger').expect(200)).body.data;
    const refund = lines.find((l) => l.type === 'REFUND');
    assert.deepEqual([refund.grossMinor, refund.commissionMinor, refund.netMinor, refund.status], [-50000, -5000, -45000, 'PENDING'], 'waits with the earning it reverses');
    assert.equal(lines.reduce((n, l) => n + l.netMinor, 0), 0, 'nothing owed for a refunded item');
  });

  it('settles: generate, approve by someone else, refuse unverified bank, pay with UTR', async () => {
    const a = await delivered({ quantity: 2 });
    const generator = await staff('FINANCE_MANAGER');
    const approver = await staff('FINANCE_MANAGER');
    await approvedRule(generator, approver, { name: 'Platform', scope: 'GLOBAL', rateBps: 1000, effectiveFrom: new Date(Date.now() - 86_400_000).toISOString() });
    await generator.post('/admin/finance/commissions/compute').expect(200);
    const gen = (await generator.post('/admin/finance/settlements/generate', { periodStart: today(), periodEnd: today() }).expect(201)).body.data;
    assert.equal(gen.created, 1);
    const id = gen.ids[0];
    const detail = (await generator.get(`/admin/finance/settlements/${id}`).expect(200)).body.data;
    assert.deepEqual([detail.grossMinor, detail.commissionMinor, detail.netMinor, detail.lines.length, detail.status], [100000, 10000, 90000, 1, 'PENDING_APPROVAL']);
    assert.equal((await generator.post('/admin/finance/settlements/generate', { periodStart: today(), periodEnd: today() }).expect(201)).body.data.created, 0);

    assert.equal((await generator.post(`/admin/finance/settlements/${id}/approve`, {}).expect(403)).body.error.code, 'SEPARATION_OF_DUTIES');
    await approver.post(`/admin/finance/settlements/${id}/pay`, { utr: 'UTR12345678' }).expect(409);
    await approver.post(`/admin/finance/settlements/${id}/approve`, {}).expect(200);
    assert.equal((await approver.post(`/admin/finance/settlements/${id}/pay`, { utr: 'UTR12345678' }).expect(409)).body.error.code, 'NO_BANK_ACCOUNT');
    const bank = await models.SellerBankAccount.create({ sellerId: a.seller.id, accountHolderName: 'Meena', bankName: 'SBI', ifsc: 'SBIN0000001', accountNumberEncrypted: 'x', accountLast4: '1234', isPrimary: true, verificationStatus: 'PENDING' });
    assert.equal((await approver.post(`/admin/finance/settlements/${id}/pay`, { utr: 'UTR12345678' }).expect(409)).body.error.code, 'BANK_NOT_VERIFIED');
    await bank.update({ verificationStatus: 'VERIFIED', verifiedAt: new Date() });
    await approver.post(`/admin/finance/settlements/${id}/pay`, { utr: 'UTR12345678' }).expect(200);
    const paid = (await approver.get(`/admin/finance/settlements/${id}`).expect(200)).body.data;
    assert.equal(paid.status, 'PAID');
    assert.equal(paid.payouts[0].utr, 'UTR12345678');
    assert.equal((await approver.get('/admin/finance/commissions?status=SETTLED').expect(200)).body.data.length, 1);
    assert.equal((await approver.get('/admin/finance/payouts').expect(200)).body.data[0].amountMinor, 90000);
    const ops = await staff('ORDER_OPERATIONS');
    await ops.post(`/admin/finance/settlements/${id}/approve`, {}).expect(403);
  });

  it('reconciles money in and out and lists exceptions', async () => {
    const ok = await placedOrder();
    const cancelled = await placedOrder({ seller: ok, status: 'CANCELLED' });
    const mismatch = await placedOrder({ seller: ok });
    await mismatch.payment.update({ amountMinor: 40000 });
    await models.Refund.create({ paymentId: ok.payment.id, orderId: ok.order.id, amountMinor: 10000, status: 'COMPLETED', completedAt: new Date() });
    const fin = await staff('FINANCE_MANAGER');
    const r = (await fin.get(`/admin/finance/reconciliation?from=${today()}&to=${today()}`).expect(200)).body.data;
    assert.equal(r.capturedMinor, 140000);
    assert.equal(r.refundedMinor, 10000);
    assert.equal(r.netCollectedMinor, 130000);
    const kinds = r.exceptions.map((e) => `${e.kind}:${e.orderNumber}`).sort();
    assert.deepEqual(kinds, [`AMOUNT_MISMATCH:${mismatch.order.orderNumber}`, `CANCELLED_NOT_REFUNDED:${cancelled.order.orderNumber}`].sort());
    await fin.get('/admin/finance/reconciliation?from=2026-12-10&to=2026-12-01').expect(400);
    const support = await staff('SUPPORT_AGENT');
    await support.get(`/admin/finance/reconciliation?from=${today()}&to=${today()}`).expect(403);
  });
});
