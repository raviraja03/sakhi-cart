// Marketplace finance, end to end against PostgreSQL: commission rules (approval, versions, history), the append-only
// ledger (earnings, discounts, shipping, partial refunds, adjustments), settlements (periods, review, approval, rejection,
// minimum payout), payouts (idempotency, concurrency, failures, retries, duplicate UTRs), reconciliation, reports, the
// seller's view and permissions.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { models } from '../../src/db/models/index.js';
import { earningFor, refundFor } from '../../src/modules/finance/calculations.js';
import { clearTransactionalData, prepareDatabase, reseed, sequelize } from '../helpers/db.js';
import { bearer, makeAccount, makeStaffMember, resetRoleCache, signIn } from '../helpers/auth.js';
import { placedOrder } from '../helpers/commerce.js';
import { makeSeller } from '../helpers/factories.js';

const app = createApp();
const day = (offset = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + offset * 86_400_000));
const today = () => day(0);
const client = (token) => {
  const call = (method) => (path, body, headers = {}) => {
    const r = request(app)[method](`/api/v1${path}`).set(bearer(token)).set(headers);
    return body === undefined ? r : r.send(body);
  };
  return { get: call('get'), post: call('post'), patch: call('patch') };
};
async function staff(role = 'FINANCE_MANAGER') {
  const user = await makeAccount({ roles: [role] });
  return { ...client((await signIn(app, 'admin', user)).token), user };
}
const asOwner = async (o) => client((await signIn(app, 'seller', o.owner)).token);
const sql = (text, replacements) => sequelize.query(text, { replacements });
const rejects = (promise, pattern) => assert.rejects(promise, (e) => pattern.test(`${e.message} ${e.parent?.message ?? ''} ${e.parent?.constraint ?? ''}`));
const setting = (key, value) => models.SystemSetting.upsert({ key, value, isPublic: false });
const yesterday = () => new Date(Date.now() - 86_400_000).toISOString();

async function approvedRule(author, approver, body) {
  const rule = (await author.post('/admin/finance/commission-rules', { effectiveFrom: yesterday(), ...body }).expect(201)).body.data;
  return (await approver.post(`/admin/finance/commission-rules/${rule.id}/approve`, {}).expect(200)).body.data;
}

/**
 * A delivered order (one seller, one item), optionally with a discount, a coupon and a delivery charge.
 *
 * The delivery is recorded the way the order workflow records it, as a DELIVERED status-history row, at a fixed moment a
 * minute ago. The ledger takes the delivery time from that row; without it, it falls back to seller_orders.updated_at,
 * which a trigger stamps with PostgreSQL's clock, while postLedger compares eligibility with Node's clock. The two
 * clocks differ by a few milliseconds, so an earning posted milliseconds after delivery could be "not yet eligible"
 * (PENDING) with a zero-day hold, and the settlement tests then found nothing to settle (Phase 7.2, D-03).
 */
async function delivered({ quantity = 1, seller, discountMinor = 0, shippingMinor = 0, coupon = null, deliveredAt = new Date(Date.now() - 60_000) } = {}) {
  const o = await placedOrder({ quantity, seller, status: 'DELIVERED' });
  const item = o.items[0];
  const so = o.sellerOrders[0];
  if (discountMinor || shippingMinor || coupon) {
    await item.update({ discountMinor, lineTotalMinor: item.unitPriceMinor * item.quantity - discountMinor });
    await so.update({ discountMinor, shippingMinor, totalMinor: so.subtotalMinor - discountMinor + shippingMinor });
    await o.order.update({ discountMinor, shippingMinor, totalMinor: o.order.subtotalMinor - discountMinor + shippingMinor, couponId: coupon?.id ?? null });
    await o.payment.update({ amountMinor: o.order.totalMinor });
  }
  await so.update({ status: 'DELIVERED' });
  await sql(
    "INSERT INTO order_status_history (order_id, seller_order_id, from_status, to_status, note, created_at) VALUES (:orderId, :sellerOrderId, 'SHIPPED', 'DELIVERED', 'Delivered (test)', :deliveredAt)",
    { orderId: o.order.id, sellerOrderId: so.id, deliveredAt },
  );
  return { ...o, item: await item.reload() };
}
const refund = (o, amountMinor, { item = true } = {}) => models.Refund.create({
  paymentId: o.payment.id, orderId: o.order.id, orderItemId: item ? o.items[0].id : null, amountMinor, status: 'COMPLETED', completedAt: new Date(),
});
const verifiedBank = (o) => models.SellerBankAccount.create({
  sellerId: o.seller.id, accountHolderName: 'Meena Devi', bankName: 'SBI', ifsc: 'SBIN0000001', accountNumberEncrypted: 'ENCRYPTED-ACCOUNT-NUMBER', accountLast4: '4321', isPrimary: true,
  verificationStatus: 'VERIFIED', verifiedAt: new Date(),
});
const post = (fin) => fin.post('/admin/finance/ledger/post').expect(200).then((r) => r.body.data);
const ledgerOf = async (fin, sellerId) => (await fin.get(`/admin/finance/ledger?sellerId=${sellerId}&pageSize=100`).expect(200)).body.data;
const sumNet = (lines) => lines.reduce((n, l) => n + l.netMinor, 0);

describe('marketplace finance', () => {
  before(async () => { await prepareDatabase(); await reseed(); });
  beforeEach(async () => {
    await clearTransactionalData();
    resetRoleCache();
    await setting('finance.settlement_hold_days', 0);
    await setting('finance.settlement_cycle', 'WEEKLY');
    await setting('finance.minimum_payout_minor', 0);
    await setting('finance.platform_coupon_funded_by', 'PLATFORM');
    await setting('finance.refund_commission', 'REVERSE');
    await setting('finance.shipping_to_seller', true);
  });
  after(async () => {
    await setting('finance.settlement_hold_days', 7);
    await clearTransactionalData();
    await sequelize.close();
  });

  describe('commission rules', () => {
    it('apply only once someone else approves them, and keep their terms for ever', async () => {
      const o = await delivered();
      const a = await staff();
      const b = await staff();
      const rule = (await a.post('/admin/finance/commission-rules', { name: 'Platform 10%', scope: 'GLOBAL', rateBps: 1000, effectiveFrom: yesterday() }).expect(201)).body.data;
      assert.equal(rule.status, 'PENDING_APPROVAL');
      assert.equal((await post(a)).unpriced, 1, 'a proposal prices nothing');

      assert.equal((await a.post(`/admin/finance/commission-rules/${rule.id}/approve`, {}).expect(403)).body.error.code, 'SEPARATION_OF_DUTIES');
      const ops = await staff('ORDER_OPERATIONS');
      await ops.post(`/admin/finance/commission-rules/${rule.id}/approve`, {}).expect(403);
      await ops.post('/admin/finance/commission-rules', { name: 'Sneaky', scope: 'GLOBAL', rateBps: 0, effectiveFrom: yesterday() }).expect(403);
      const approved = (await b.post(`/admin/finance/commission-rules/${rule.id}/approve`, { note: 'Agreed with the client' }).expect(200)).body.data;
      assert.equal(approved.status, 'ACTIVE');
      assert.equal(approved.approvedBy, b.user.fullName);
      assert.equal((await post(a)).created.earnings, 1);
      assert.equal((await ledgerOf(a, o.seller.id))[0].commissionMinor, 5000);

      await rejects(sql('UPDATE commission_rules SET rate_bps = 1 WHERE id = :id', { id: rule.id }), /fixed once decided/);
      await rejects(sql('DELETE FROM commission_rules WHERE id = :id', { id: rule.id }), /cannot be deleted/);
      await rejects(sql("UPDATE commission_rules SET status = 'PENDING_APPROVAL' WHERE id = :id", { id: rule.id }), /cannot go from ACTIVE/);
      await b.post(`/admin/finance/commission-rules/${rule.id}/approve`, {}).expect(409);
    });

    it('changes a decided rule only through a new approved version, and keeps the history', async () => {
      const a = await staff();
      const b = await staff();
      const v1 = await approvedRule(a, b, { name: 'Platform', scope: 'GLOBAL', rateBps: 1000 });
      await a.patch(`/admin/finance/commission-rules/${v1.id}`, { rateBps: 1200, effectiveFrom: yesterday() }).expect(400);
      const from = new Date(`${day(1)}T00:00:00+05:30`).toISOString();
      const v2 = (await a.patch(`/admin/finance/commission-rules/${v1.id}`, { rateBps: 1200, effectiveFrom: from }).expect(200)).body.data;
      assert.deepEqual([v2.status, v2.replacesRuleId, v2.rateBps, v2.scope], ['PENDING_APPROVAL', v1.id, 1200, 'GLOBAL']);
      await a.patch(`/admin/finance/commission-rules/${v1.id}`, { rateBps: 1300, effectiveFrom: from }).expect(409);
      // A proposal can still be edited before approval.
      assert.equal((await a.patch(`/admin/finance/commission-rules/${v2.id}`, { rateBps: 1150 }).expect(200)).body.data.rateBps, 1150);
      await b.post(`/admin/finance/commission-rules/${v2.id}/approve`, {}).expect(200);

      const list = (await a.get('/admin/finance/commission-rules').expect(200)).body.data;
      const old = list.find((r) => r.id === v1.id);
      assert.equal(new Date(old.effectiveTo).toISOString(), from, 'the old version ends when the new one starts');
      assert.equal(old.rateBps, 1000, 'and keeps its own terms');
      await rejects(sql('UPDATE commission_rules SET effective_to = NULL WHERE id = :id', { id: v1.id }), /only be ended earlier/);

      const history = (await a.get(`/admin/finance/commission-rules/${v2.id}/history`).expect(200)).body.data;
      assert.deepEqual(history.versions.map((v) => v.rateBps), [1000, 1150]);
      assert.deepEqual(history.audit.map((x) => x.action), ['commission_rule.propose', 'commission_rule.approve', 'commission_rule.propose_version', 'commission_rule.edit', 'commission_rule.approve']);
      const at = (when) => a.post('/admin/finance/commission-rules/preview', { unitPriceMinor: 100000, quantity: 1, at: when }).expect(200).then((r) => r.body.data.breakdown.commissionMinor);
      assert.equal(await at(new Date().toISOString()), 10000);
      assert.equal(await at(new Date(Date.now() + 3 * 86_400_000).toISOString()), 11500);
    });

    it('refuses ambiguous, unapproved-seller and unreasoned decisions, and ends rules', async () => {
      const a = await staff();
      const b = await staff();
      await approvedRule(a, b, { name: 'Platform', scope: 'GLOBAL', rateBps: 1000 });
      const clash = (await a.post('/admin/finance/commission-rules', { name: 'Another default', scope: 'GLOBAL', rateBps: 800, effectiveFrom: yesterday() }).expect(201)).body.data;
      assert.equal((await b.post(`/admin/finance/commission-rules/${clash.id}/approve`, {}).expect(409)).body.error.code, 'RULE_OVERLAP');
      await b.post(`/admin/finance/commission-rules/${clash.id}/reject`, {}).expect(400);
      assert.equal((await b.post(`/admin/finance/commission-rules/${clash.id}/reject`, { note: 'Duplicate default' }).expect(200)).body.data.status, 'REJECTED');
      const promo = await approvedRule(a, b, { name: 'Festive default', scope: 'GLOBAL', rateBps: 500, priority: 5 });

      const pending = await makeSeller({ verificationStatus: 'SUBMITTED', status: 'PENDING', approvedAt: null });
      await a.post('/admin/finance/commission-rules', { name: 'Early rate', scope: 'SELLER', sellerId: pending.id, rateBps: 500, effectiveFrom: yesterday() }).expect(400);

      const ended = (await a.post(`/admin/finance/commission-rules/${promo.id}/end`, { note: 'Festival over' }).expect(200)).body.data;
      assert.equal(ended.status, 'RETIRED');
      assert.equal((await a.post('/admin/finance/commission-rules/preview', { unitPriceMinor: 100000, quantity: 1 }).expect(200)).body.data.rule.name, 'Platform');
      await a.post(`/admin/finance/commission-rules/${promo.id}/end`, {}).expect(409);
    });
  });

  describe('ledger', () => {
    it('records gross, discounts (by who funds them), commission, shipping and platform earnings', async () => {
      const a = await staff();
      const b = await staff();
      await approvedRule(a, b, { name: 'Platform 10%', scope: 'GLOBAL', rateBps: 1000 });
      const platformCoupon = await delivered({ quantity: 2, discountMinor: 10000, shippingMinor: 4900 }); // 1,000 - 100 coupon + 49 delivery
      const r = await post(a);
      assert.deepEqual(r.created, { earnings: 1, shipping: 1, refunds: 0 });
      const lines = await ledgerOf(a, platformCoupon.seller.id);
      const sale = lines.find((l) => l.type === 'EARNING');
      const expected = earningFor({ unitPriceMinor: 50000, quantity: 2, discountMinor: 10000 }, { rateBps: 1000, fixedFeeMinor: 0, basis: 'ITEM_PRICE_AFTER_DISCOUNT' }, { platformCouponFundedBy: 'PLATFORM' });
      assert.deepEqual(
        [sale.grossMinor, sale.discountMinor, sale.platformDiscountMinor, sale.commissionMinor, sale.netMinor, sale.platformEarningMinor],
        [100000, 0, 10000, 9000, 91000, -1000],
      );
      assert.equal(sale.netMinor, expected.netMinor);
      assert.equal(sale.rule.name, 'Platform 10%');
      const ship = lines.find((l) => l.type === 'SHIPPING');
      assert.deepEqual([ship.grossMinor, ship.commissionMinor, ship.netMinor], [4900, 0, 4900]);

      await setting('finance.platform_coupon_funded_by', 'SELLER');
      const sellerFunded = await delivered({ discountMinor: 5000 });
      const ownCoupon = await models.Coupon.create({ code: 'OWN50', discountType: 'FIXED', discountValue: 5000, sellerId: (await makeSeller()).id });
      await setting('finance.platform_coupon_funded_by', 'PLATFORM');
      const sellersOwn = await delivered({ discountMinor: 5000, coupon: ownCoupon });
      await setting('finance.platform_coupon_funded_by', 'SELLER');
      await post(a);
      for (const o of [sellerFunded, sellersOwn]) {
        const [e] = await ledgerOf(a, o.seller.id);
        assert.deepEqual([e.discountMinor, e.platformDiscountMinor, e.commissionMinor, e.netMinor], [5000, 0, 4500, 40500], 'the seller funds it');
      }
      assert.deepEqual((await post(a)).created, { earnings: 0, shipping: 0, refunds: 0 }, 'idempotent');
    });

    it('is append-only: amounts, references and history cannot be changed or deleted', async () => {
      const a = await staff();
      await approvedRule(a, await staff(), { name: 'Platform', scope: 'GLOBAL', rateBps: 1000 });
      const o = await delivered();
      await post(a);
      const [entry] = await ledgerOf(a, o.seller.id);
      await rejects(sql('UPDATE commission_entries SET net_minor = net_minor + 1, gross_minor = gross_minor + 1 WHERE id = :id', { id: entry.id }), /append-only/);
      await rejects(sql("UPDATE commission_entries SET note = 'edited' WHERE id = :id", { id: entry.id }), /append-only/);
      await rejects(sql('DELETE FROM commission_entries WHERE id = :id', { id: entry.id }), /append-only/);
      await rejects(sql("UPDATE commission_entries SET status = 'PENDING' WHERE id = :id", { id: entry.id }), /cannot go from ELIGIBLE to PENDING/);
      await rejects(sql("UPDATE commission_entries SET status = 'VOID' WHERE id = :id", { id: entry.id }), /cannot go from/);
      await rejects(models.CommissionEntry.create({ entryType: 'EARNING', orderItemId: o.items[0].id, orderId: o.order.id, sellerOrderId: o.sellerOrders[0].id, sellerId: o.seller.id, ruleSnapshot: {}, grossMinor: 1, commissionMinor: 0, netMinor: 1 }), /commission_entries_one_earning|unique/i);
      await rejects(models.CommissionEntry.create({ entryType: 'ADJUSTMENT', sellerId: o.seller.id, ruleSnapshot: {}, grossMinor: 0, commissionMinor: 0, adjustmentMinor: 100, netMinor: 100 }), /commission_entries_shape/);
    });

    it('deducts partial refunds exactly, and refunds after payout from the next settlement', async () => {
      const a = await staff();
      const b = await staff();
      await approvedRule(a, b, { name: 'Platform 12.5% + Rs 1', scope: 'GLOBAL', rateBps: 1250, fixedFeeMinor: 100 });
      const o = await delivered({ quantity: 3 }); // 3 x 500.00
      await post(a);
      const [sale] = await ledgerOf(a, o.seller.id);
      assert.equal(sale.commissionMinor, 18750 + 300);

      // Three partial refunds of the same item: their lines add up to exactly the earning.
      for (const amount of [33333, 66667, 50000]) {
        await refund(o, amount);
        assert.equal((await post(a)).created.refunds, 1);
      }
      const lines = await ledgerOf(a, o.seller.id);
      const refunds = lines.filter((l) => l.type === 'REFUND');
      assert.equal(refunds.length, 3);
      assert.equal(refunds.reduce((n, l) => n + l.commissionMinor, 0), -sale.commissionMinor);
      assert.equal(sumNet(lines), 0, 'a fully refunded item owes the seller nothing');
      const first = refundFor({ ...sale, platformDiscountMinor: 0 }, { refundMinor: 33333 });
      assert.equal(refunds.find((l) => l.netMinor === first.entry.netMinor)?.netMinor, first.entry.netMinor, 'matches the pure calculation');
      assert.equal((await post(a)).created.refunds, 0, 'each refund is posted once');
    });

    it('carries a refund made after payout into the next settlement', async () => {
      const a = await staff();
      const b = await staff();
      await approvedRule(a, b, { name: 'Platform', scope: 'GLOBAL', rateBps: 1000 });
      const o = await delivered();
      await verifiedBank(o);
      await post(a);
      const first = (await a.post('/admin/finance/settlements/generate', { periodStart: today(), periodEnd: today() }).expect(201)).body.data.ids[0];
      await b.post(`/admin/finance/settlements/${first}/approve`, {}).expect(200);
      await b.post(`/admin/finance/settlements/${first}/pay`, { utr: 'SBIN000111' }).expect(200);

      await refund(o, 50000);
      await post(a);
      const refundLine = (await ledgerOf(a, o.seller.id)).find((l) => l.type === 'REFUND');
      assert.deepEqual([refundLine.status, refundLine.netMinor], ['ELIGIBLE', -45000], 'deducted at once: the sale was already paid');
      const owed = (await a.post('/admin/finance/settlements/generate', { periodStart: day(-1), periodEnd: today() }).expect(201)).body.data;
      assert.deepEqual([owed.created, owed.skipped[0].reason, owed.skipped[0].netMinor], [0, 'NOTHING_TO_PAY', -45000], 'carried forward, never a negative payout');

      await delivered({ quantity: 2, seller: o });
      await post(a);
      const next = (await a.post('/admin/finance/settlements/generate', { periodStart: day(-2), periodEnd: today() }).expect(201)).body.data.ids[0];
      const st = (await a.get(`/admin/finance/settlements/${next}`).expect(200)).body.data;
      assert.deepEqual(
        [st.grossMinor, st.commissionMinor, st.refundMinor, st.adjustmentMinor, st.netMinor, st.sections.refunds.length, st.sections.sales.length],
        [100000, 10000 - 5000, 50000, 0, 90000 - 45000, 1, 1],
      );
    });
  });

  describe('settlements and payouts', () => {
    async function ready({ sellers = 1 } = {}) {
      const a = await staff();
      const b = await staff();
      await approvedRule(a, b, { name: 'Platform', scope: 'GLOBAL', rateBps: 1000 });
      const orders = [];
      for (let i = 0; i < sellers; i += 1) orders.push(await delivered({ quantity: i + 1 }));
      await post(a);
      return { a, b, orders };
    }
    const generate = (fin, body = { periodStart: today(), periodEnd: today() }) => fin.post('/admin/finance/settlements/generate', body).expect(201).then((r) => r.body.data);

    it('generates one settlement per seller for review, with a statement and the terms used', async () => {
      const { a, b, orders } = await ready({ sellers: 2 });
      const [g, again] = await Promise.all([generate(a), generate(a)]);
      assert.equal(g.created + again.created, 2, 'concurrent runs never settle an entry twice');
      const ids = [...g.ids, ...again.ids];
      const list = (await a.get('/admin/finance/settlements?status=PENDING_APPROVAL').expect(200)).body.data;
      assert.equal(list.length, 2);
      const st = (await a.get(`/admin/finance/settlements/${list.find((s) => s.sellerId === orders[0].seller.id).id}`).expect(200)).body.data;
      assert.deepEqual([st.status, st.grossMinor, st.commissionMinor, st.netMinor, st.entryCount, st.terms.cycle, st.terms.refundCommission], ['PENDING_APPROVAL', 50000, 5000, 45000, 1, 'WEEKLY', 'REVERSE']);
      assert.ok(st.settlementNumber.startsWith(`ST-${today().replace(/-/g, '')}-`));
      const csv = await a.get(`/admin/finance/settlements/${st.id}/statement`).expect(200).expect('content-type', /text\/csv/);
      assert.ok(csv.text.startsWith('\uFEFF'));
      assert.match(csv.text, new RegExp(`Net payable \\(${st.settlementNumber}\\),,,0\\.00,0\\.00,0\\.00,0\\.00,450\\.00`));
      assert.equal((await generate(a)).skipped.length, 0, 'nothing left to settle');

      await rejects(sql('UPDATE seller_settlements SET net_minor = net_minor + 100, gross_minor = gross_minor + 100 WHERE id = :id', { id: st.id }), /fixed once generated/);
      await rejects(sql('DELETE FROM seller_settlements WHERE id = :id', { id: st.id }), /append-only/);
      await rejects(sql('UPDATE seller_settlements SET status = \'APPROVED\', approved_by = created_by, approved_at = now() WHERE id = :id', { id: st.id }), /seller_settlements_decisions/);
      await rejects(sql('DELETE FROM settlement_items WHERE settlement_id = :id', { id: st.id }), /append-only/);
      const periods = (await a.get('/admin/finance/settlement-periods').expect(200)).body.data;
      assert.equal(periods.cycle, 'WEEKLY');
      assert.equal(periods.open.toApprove, 2);
      assert.ok(ids.length === 2 && b);
    });

    it('approves by someone else, rejects with a reason, and releases rejected lines for the next run', async () => {
      const { a, b, orders } = await ready({ sellers: 2 });
      const g = await generate(a);
      const [s1, s2] = await Promise.all(g.ids.map((id) => a.get(`/admin/finance/settlements/${id}`).then((r) => r.body.data)));
      assert.equal((await a.post(`/admin/finance/settlements/${s1.id}/approve`, {}).expect(403)).body.error.code, 'SEPARATION_OF_DUTIES');
      await b.post(`/admin/finance/settlements/${s1.id}/approve`, {}).expect(200);
      await b.post(`/admin/finance/settlements/${s1.id}/reject`, { note: 'Too late' }).expect(409);
      await b.post(`/admin/finance/settlements/${s2.id}/reject`, {}).expect(400);
      const rejected = (await b.post(`/admin/finance/settlements/${s2.id}/reject`, { note: 'Seller disputes a sale' }).expect(200)).body.data;
      assert.deepEqual([rejected.status, rejected.rejectionReason, rejected.rejectedBy], ['REJECTED', 'Seller disputes a sale', b.user.fullName]);
      const again = await generate(a);
      assert.equal(again.created, 1, 'the rejected seller is settled again');
      const regenerated = (await a.get(`/admin/finance/settlements/${again.ids[0]}`).expect(200)).body.data;
      assert.deepEqual([regenerated.sellerId, regenerated.netMinor], [s2.sellerId, s2.netMinor]);
      const old = (await a.get(`/admin/finance/settlements/${s2.id}`).expect(200)).body.data;
      assert.equal(old.lines.every((l) => l.lineActive === false), true, 'the rejected statement keeps its lines as history');
      const ops = await staff('ORDER_OPERATIONS');
      await ops.post(`/admin/finance/settlements/${again.ids[0]}/approve`, {}).expect(403);
      assert.ok(orders.length === 2);
    });

    it('pays once: idempotent requests, one live payout, failures, retries and unique UTRs', async () => {
      const { a, b, orders } = await ready({ sellers: 2 });
      const g = await generate(a);
      for (const id of g.ids) await b.post(`/admin/finance/settlements/${id}/approve`, {}).expect(200);
      const byseller = Object.fromEntries(await Promise.all(g.ids.map(async (id) => [(await a.get(`/admin/finance/settlements/${id}`)).body.data.sellerId, id])));
      const s1 = byseller[orders[0].seller.id];
      const s2 = byseller[orders[1].seller.id];
      assert.equal((await b.post(`/admin/finance/settlements/${s1}/payout`, {}).expect(409)).body.error.code, 'NO_BANK_ACCOUNT');
      await verifiedBank(orders[0]);
      await verifiedBank(orders[1]);

      const key = { 'Idempotency-Key': 'payout-request-0001' };
      const first = (await b.post(`/admin/finance/settlements/${s1}/payout`, {}, key).expect(201)).body.data;
      assert.deepEqual([first.status, first.provider, first.attempt, first.replay, first.bank.accountLast4], ['PROCESSING', 'MANUAL', 1, false, '4321']);
      const replay = (await b.post(`/admin/finance/settlements/${s1}/payout`, {}, key).expect(201)).body.data;
      assert.deepEqual([replay.id, replay.replay], [first.id, true], 'the same request returns the same payout');
      assert.equal((await b.post(`/admin/finance/settlements/${s1}/payout`, {}).expect(409)).body.error.code, 'PAYOUT_EXISTS');

      const racing = await Promise.all([1, 2, 3].map(() => b.post(`/admin/finance/settlements/${s2}/payout`, {})));
      assert.deepEqual(racing.map((r) => r.status).sort(), [201, 409, 409], 'concurrent requests start exactly one payout');
      const p2 = racing.find((r) => r.status === 201).body.data;

      const failed = (await b.post(`/admin/finance/payouts/${first.id}/fail`, { reason: 'Account closed, bank returned it' }).expect(200)).body.data;
      assert.equal(failed.status, 'FAILED');
      assert.equal((await a.get(`/admin/finance/settlements/${s1}`).expect(200)).body.data.status, 'FAILED');
      const retry = (await b.post(`/admin/finance/settlements/${s1}/payout`, {}).expect(201)).body.data;
      assert.equal(retry.attempt, 2);
      const done = (await b.post(`/admin/finance/payouts/${retry.id}/complete`, { utr: 'hdfcr52026121800012' }).expect(200)).body.data;
      assert.deepEqual([done.status, done.utr, done.completedBy], ['COMPLETED', 'HDFCR52026121800012', b.user.fullName]);
      const paid = (await a.get(`/admin/finance/settlements/${s1}`).expect(200)).body.data;
      assert.deepEqual([paid.status, paid.payoutReference, paid.payouts.length], ['PAID', 'HDFCR52026121800012', 2]);
      assert.ok(paid.lines.every((l) => l.status === 'SETTLED'));
      assert.deepEqual(paid.history.map((h) => h.action).filter((x) => x.startsWith('payout.')), ['payout.initiate', 'payout.fail', 'payout.initiate', 'payout.complete']);

      assert.equal((await b.post(`/admin/finance/payouts/${p2.id}/complete`, { utr: 'HDFCR52026121800012' }).expect(409)).body.error.code, 'DUPLICATE_UTR');
      await b.post(`/admin/finance/payouts/${retry.id}/complete`, { utr: 'ANOTHER123' }).expect(409);
      await b.post(`/admin/finance/settlements/${s1}/cancel`, { note: 'Changed my mind' }).expect(409);
      await b.post(`/admin/finance/payouts/${p2.id}/complete`, { utr: 'x' }).expect(400);

      await rejects(sql('UPDATE payout_transactions SET amount_minor = amount_minor + 1 WHERE id = :id', { id: retry.id }), /append-only/);
      await rejects(sql("UPDATE payout_transactions SET utr = 'CHANGED001' WHERE id = :id", { id: retry.id }), /append-only/);
      await rejects(sql("UPDATE payout_transactions SET status = 'PROCESSING' WHERE id = :id", { id: retry.id }), /cannot go from COMPLETED/);
      await rejects(sql('DELETE FROM payout_transactions WHERE id = :id', { id: first.id }), /append-only/);
      await rejects(models.PayoutTransaction.create({ settlementId: s1, sellerBankAccountId: retry.bank && (await models.SellerBankAccount.findOne({ where: { sellerId: orders[0].seller.id } })).id, amountMinor: 1, status: 'PROCESSING' }), /payout_transactions_one_live|unique/i);
      const ops = await staff('ORDER_OPERATIONS');
      await ops.post(`/admin/finance/payouts/${p2.id}/complete`, { utr: 'OPS1234567' }).expect(403);
    });

    it('carries sellers below the minimum payout, and puts adjustments (with reason and actor) on the statement', async () => {
      const { a, b, orders } = await ready({ sellers: 2 }); // nets 450.00 and 900.00
      await setting('finance.minimum_payout_minor', 60000);
      const g = await generate(a);
      assert.equal(g.created, 1);
      assert.deepEqual(g.skipped.map((s) => [s.sellerId, s.reason]), [[orders[0].seller.id, 'BELOW_MINIMUM']]);

      await a.post('/admin/finance/adjustments', { sellerId: orders[0].seller.id, amountMinor: 20000, kind: 'GOODWILL', reason: 'short' }).expect(400);
      const ops = await staff('ORDER_OPERATIONS');
      await ops.post('/admin/finance/adjustments', { sellerId: orders[0].seller.id, amountMinor: 20000, kind: 'GOODWILL', reason: 'Packaging reimbursed by agreement' }).expect(403);
      const credit = (await a.post('/admin/finance/adjustments', { sellerId: orders[0].seller.id, amountMinor: 20000, kind: 'GOODWILL', reason: 'Packaging reimbursed by agreement', orderId: orders[0].order.id }).expect(201)).body.data;
      assert.deepEqual([credit.type, credit.adjustmentMinor, credit.netMinor, credit.reason, credit.createdBy, credit.status], ['ADJUSTMENT', 20000, 20000, 'Packaging reimbursed by agreement', a.user.fullName, 'ELIGIBLE']);
      await a.post('/admin/finance/adjustments', { sellerId: orders[0].seller.id, amountMinor: -500, kind: 'OTHER', reason: 'Order of another seller', orderId: orders[1].order.id }).expect(400);
      const debit = (await a.post('/admin/finance/adjustments', { sellerId: orders[0].seller.id, amountMinor: -1500, kind: 'PENALTY', reason: 'Late dispatch, as per seller agreement' }).expect(201)).body.data;
      const reversal = (await a.post(`/admin/finance/adjustments/${debit.id}/reverse`, { reason: 'Penalty waived by the manager' }).expect(201)).body.data;
      assert.deepEqual([reversal.type, reversal.adjustmentMinor, reversal.reversesEntryId], ['REVERSAL', 1500, debit.id]);
      await a.post(`/admin/finance/adjustments/${debit.id}/reverse`, { reason: 'Again, by mistake' }).expect(409);
      const sale = (await ledgerOf(a, orders[0].seller.id)).find((l) => l.type === 'EARNING');
      await a.post(`/admin/finance/adjustments/${sale.id}/reverse`, { reason: 'Not an adjustment' }).expect(409);

      const next = await generate(a, { periodStart: day(-1), periodEnd: today() });
      assert.equal(next.created, 1, 'now above the minimum: 450 + 200 - 15 + 15');
      const st = (await a.get(`/admin/finance/settlements/${next.ids[0]}`).expect(200)).body.data;
      assert.deepEqual([st.adjustmentMinor, st.netMinor, st.sections.adjustments.length], [20000, 65000, 3]);
      assert.ok(st.sections.adjustments.every((l) => l.reason && l.createdBy === a.user.fullName));
      const audit = await models.AuditLog.findAll({ where: { action: ['ledger.adjustment', 'ledger.reversal'] } });
      assert.equal(audit.length, 3);
      assert.ok(b);
    });
  });

  describe('reconciliation, reports and the seller\'s view', () => {
    it('matches bank statement lines to payouts and lists payout and refund exceptions', async () => {
      const a = await staff();
      const b = await staff();
      await approvedRule(a, b, { name: 'Platform', scope: 'GLOBAL', rateBps: 1000 });
      const o1 = await delivered();
      const o2 = await delivered({ quantity: 2 });
      await verifiedBank(o1);
      await verifiedBank(o2);
      await post(a);
      const g = (await a.post('/admin/finance/settlements/generate', { periodStart: today(), periodEnd: today() }).expect(201)).body.data;
      const payouts = [];
      for (const id of g.ids) {
        await b.post(`/admin/finance/settlements/${id}/approve`, {}).expect(200);
        payouts.push((await b.post(`/admin/finance/settlements/${id}/payout`, {}).expect(201)).body.data);
      }
      const [p1, p2] = payouts;
      const statement = (lines) => b.post('/admin/finance/payouts/reconcile', { statementRef: 'SBI-2026-12-18', lines }).expect(200).then((r) => r.body.data);
      const r1 = await statement([
        { reference: p1.reference, utr: 'SBIN26121800001', amountMinor: p1.amountMinor, paidOn: today() },
        { reference: p2.settlementNumber, utr: 'SBIN26121800002', amountMinor: p2.amountMinor + 1 },
        { reference: 'ST-NOPE-1', utr: 'SBIN26121800003', amountMinor: 100 },
      ]);
      assert.deepEqual(r1.results.map((x) => x.outcome), ['COMPLETED_AND_RECONCILED', 'AMOUNT_MISMATCH', 'NOT_FOUND']);
      const again = await statement([{ reference: p1.reference, utr: 'SBIN26121800001', amountMinor: p1.amountMinor }]);
      assert.equal(again.results[0].outcome, 'ALREADY_RECONCILED');
      await b.post(`/admin/finance/payouts/${p2.id}/complete`, { utr: 'SBIN26121800002' }).expect(200);
      const mismatch = await statement([{ reference: p2.reference, utr: 'SBIN26121899999', amountMinor: p2.amountMinor }]);
      assert.equal(mismatch.results[0].outcome, 'UTR_MISMATCH');
      const ok = await statement([{ reference: p2.reference, utr: 'SBIN26121800002', amountMinor: p2.amountMinor }]);
      assert.equal(ok.results[0].outcome, 'RECONCILED');
      const list = (await a.get('/admin/finance/payouts?reconciled=yes').expect(200)).body.data;
      assert.equal(list.length, 2);
      assert.equal(list[0].reconciliationRef.startsWith('SBI-2026-12-18'), true);
      const support = await staff('SUPPORT_AGENT');
      await support.post('/admin/finance/payouts/reconcile', { statementRef: 'X-1', lines: [{ reference: p1.reference, utr: 'SBIN1234567', amountMinor: 1 }] }).expect(403);

      // An order-level refund on a delivered order is not charged to any seller until finance decides.
      await refund(o1, 2000, { item: false });
      const rec = (await a.get(`/admin/finance/reconciliation?from=${today()}&to=${today()}`).expect(200)).body.data;
      assert.equal(rec.refundsNotCharged.length, 1);
      assert.equal(rec.platformEarningMinor, 5000 + 10000);
      assert.equal(rec.paidOutMinor, 45000 + 90000);
      const [notCharged] = rec.refundsNotCharged;
      await a.post('/admin/finance/adjustments', { sellerId: o1.seller.id, amountMinor: -2000, kind: 'REFUND_RECOVERY', reason: 'Goodwill refund caused by the seller', refundId: notCharged.refundId }).expect(201);
      assert.equal((await a.get('/admin/finance/refunds-not-charged').expect(200)).body.data.length, 0);
      const overview = (await a.get('/admin/finance/overview').expect(200)).body.data;
      assert.deepEqual([overview.payoutProvider.name, overview.policy.cycle, overview.balances.settledMinor], ['MANUAL', 'WEEKLY', 135000]);
    });

    it('reports the ledger, platform earnings, settlements, payouts and balances to finance only', async () => {
      const a = await staff();
      const b = await staff();
      await approvedRule(a, b, { name: 'Platform', scope: 'GLOBAL', rateBps: 1000 });
      const o = await delivered({ discountMinor: 5000 });
      await post(a);
      await a.post('/admin/finance/settlements/generate', { periodStart: today(), periodEnd: today() }).expect(201);
      const range = `from=${today()}&to=${today()}`;
      const earnings = (await a.get(`/admin/reports/platform_earnings?${range}`).expect(200)).body.data;
      assert.deepEqual(earnings.rows[0], {
        seller: o.seller.displayName, items: 1, gross: 50000, discount: 0, platformDiscount: 5000, commission: 4500, refunds: 0, adjustments: 0, sellerNet: 45500, platformEarning: -500,
      });
      for (const key of ['ledger', 'settlements', 'payouts', 'seller_balances']) {
        const r = (await a.get(`/admin/reports/${key}?${range}`).expect(200)).body.data;
        assert.ok(Array.isArray(r.rows), key);
      }
      assert.equal((await a.get(`/admin/reports/seller_balances?${range}`).expect(200)).body.data.rows[0].inSettlement, 45500);
      const csv = await a.get(`/admin/reports/ledger?${range}&format=csv`).expect(200);
      assert.match(csv.text, /Platform earning \(INR\)/);
      const ops = await staff('ORDER_OPERATIONS');
      await ops.get(`/admin/reports/platform_earnings?${range}`).expect(403);
      await ops.get('/admin/finance/ledger').expect(403);
      assert.ok(!(await ops.get('/admin/reports').expect(200)).body.data.some((r) => ['ledger', 'platform_earnings', 'payouts'].includes(r.key)));
    });

    it('shows sellers their own commissions, statements and payouts, and nothing of anyone else', async () => {
      const a = await staff();
      const b = await staff();
      await approvedRule(a, b, { name: 'Platform 10%', scope: 'GLOBAL', rateBps: 1000 });
      const mine = await delivered({ quantity: 2, shippingMinor: 4000 });
      const theirs = await delivered();
      await verifiedBank(mine);
      await post(a);
      await a.post('/admin/finance/adjustments', { sellerId: mine.seller.id, amountMinor: -1000, kind: 'PENALTY', reason: 'Late dispatch on order, as agreed' }).expect(201);
      const g = (await a.post('/admin/finance/settlements/generate', { periodStart: today(), periodEnd: today() }).expect(201)).body.data;
      const myId = (await a.get(`/admin/finance/settlements?sellerId=${mine.seller.id}`).expect(200)).body.data[0].id;
      const theirId = g.ids.find((id) => id !== myId);
      await b.post(`/admin/finance/settlements/${myId}/approve`, {}).expect(200);
      await b.post(`/admin/finance/settlements/${myId}/pay`, { utr: 'UTR20261218A' }).expect(200);
      await b.post(`/admin/finance/settlements/${theirId}/reject`, { note: 'Checking a dispute' }).expect(200);

      const me = await asOwner(mine);
      const summary = (await me.get('/seller/earnings').expect(200)).body.data;
      assert.deepEqual(summary.ledger, { grossMinor: 104000, discountMinor: 0, commissionMinor: 10000, refundMinor: 0, adjustmentMinor: -1000, netMinor: 93000 });
      assert.equal(summary.paidOutMinor, 93000);
      const commissions = (await me.get('/seller/earnings/commissions').expect(200)).body.data;
      assert.deepEqual(commissions.map((c) => [c.rule, c.ratePercent, c.items, c.commissionMinor]), [['Platform 10%', 10, 1, 10000]]);
      const adjustments = (await me.get('/seller/earnings/entries?type=ADJUSTMENT').expect(200)).body.data;
      assert.deepEqual(adjustments.map((x) => [x.netMinor, x.reason]), [[-1000, 'Late dispatch on order, as agreed']]);
      const st = (await me.get(`/seller/settlements/${myId}`).expect(200)).body.data;
      assert.deepEqual([st.status, st.netMinor, st.sections.shipping.length, st.payouts[0].utr], ['PAID', 93000, 1, 'UTR20261218A']);
      const text = JSON.stringify(st);
      for (const secret of [a.user.fullName, b.user.fullName, 'SBIN0000001', 'ENCRYPTED', '"terms"']) assert.ok(!text.includes(secret), `no ${secret} for the seller`);
      const csv = await me.get(`/seller/settlements/${myId}/statement`).expect(200).expect('content-type', /text\/csv/);
      assert.match(csv.text, /Net payable/);
      const payouts = (await me.get('/seller/payouts').expect(200)).body.data;
      assert.equal(payouts[0].initiatedBy, undefined);

      await me.get(`/seller/settlements/${theirId}`).expect(404);
      const other = await asOwner(theirs);
      await other.get(`/seller/settlements/${theirId}`).expect(404); // a rejected statement is internal
      await other.get(`/seller/settlements/${myId}`).expect(404);
      await other.get(`/seller/settlements/${myId}/statement`).expect(404);
      assert.equal((await other.get('/seller/settlements').expect(200)).body.data.length, 0);
      const staffer = client((await signIn(app, 'seller', await makeStaffMember(mine.seller, ['seller_orders.manage']))).token);
      await staffer.get('/seller/earnings/commissions').expect(403);
      await staffer.get(`/seller/settlements/${myId}/statement`).expect(403);
      await me.get('/admin/finance/ledger').expect((r) => assert.ok([401, 403].includes(r.status)));
    });
  });
});
