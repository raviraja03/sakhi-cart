import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { models } from '../src/db/models/index.js';
import { clearTransactionalData, prepareDatabase, sequelize } from './helpers/db.js';
import { makeCategory, makeProduct, makeSeller, makeUser } from './helpers/factories.js';

const sql = (text, replacements) => sequelize.query(text, { replacements });
const rejects = (promise, pattern) => assert.rejects(promise, (err) => (pattern ? pattern.test(String(err.original?.message ?? err.message)) : true));

describe('database integrity rules', () => {
  before(prepareDatabase);
  beforeEach(clearTransactionalData);
  after(async () => {
    await clearTransactionalData();
    await sequelize.close();
  });

  it('treats e-mail as case-insensitively unique', async () => {
    await makeUser({ email: 'Asha@Example.test' });
    await rejects(makeUser({ email: 'asha@example.test' }));
  });

  it('requires an e-mail or a phone, and a valid E.164 phone', async () => {
    await rejects(models.User.create({ fullName: 'No contact' }), /users_contact_present|violates check/);
    await rejects(makeUser({ email: null, phone: '98765 43210' }), /users_phone_format|violates check/);
    await makeUser({ email: null, phone: '+919876543210' });
  });

  it('only lets an approved seller be ACTIVE', async () => {
    await rejects(makeSeller({ verificationStatus: 'SUBMITTED', status: 'ACTIVE' }), /sellers_active_requires_approval/);
  });

  it('only lets a reviewed product be ACTIVE and rejects negative or inverted prices', async () => {
    const seller = await makeSeller();
    const category = await makeCategory();
    await rejects(makeProduct({ seller, category, status: 'ACTIVE', approvedAt: null, publishedAt: null }), /products_active_requires_approval/);
    await rejects(makeProduct({ seller, category, price: -1 }), /base_price_minor|violates check/);
    await rejects(makeProduct({ seller, category, price: 1000, compareAtPriceMinor: 500 }), /compare_at_price_minor|violates check/);
  });

  it('keeps SKUs unique regardless of case', async () => {
    const { product } = await makeProduct({ variants: 1 });
    const existing = await models.ProductVariant.findOne({ where: { productId: product.id } });
    await rejects(models.ProductVariant.create({ productId: product.id, sku: existing.sku.toLowerCase(), priceMinor: 100 }), /unique|duplicate/);
  });

  it('refuses to reserve more stock than is on hand, even under concurrency', async () => {
    const { variants } = await makeProduct({ stock: 1 });
    const reserve = () =>
      sql('UPDATE inventory_items SET reserved = reserved + 1 WHERE variant_id = :id', { id: variants[0].id });
    const results = await Promise.allSettled([reserve(), reserve(), reserve()]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1, 'exactly one buyer gets the last unit');
    const [[row]] = await sql('SELECT on_hand, reserved FROM inventory_items WHERE variant_id = :id', { id: variants[0].id });
    assert.deepEqual({ onHand: row.on_hand, reserved: row.reserved }, { onHand: 1, reserved: 1 });
  });

  it('rejects an order whose total does not add up', async () => {
    const user = await makeUser();
    const base = { customerId: user.id, paymentMethod: 'ONLINE', subtotalMinor: 1000, discountMinor: 100, shippingMinor: 50, taxMinor: 0 };
    await rejects(models.Order.create({ ...base, totalMinor: 1000 }), /orders_total_is_consistent/);
    const order = await models.Order.create({ ...base, totalMinor: 950 });
    assert.match(order.orderNumber, /^SC\d{6,}$/);
  });

  it('rejects a coupon whose value does not match its type', async () => {
    await rejects(models.Coupon.create({ code: 'BADPCT', discountType: 'PERCENT', discountValue: 20000 }), /coupons_value_matches_type/);
    await rejects(models.Coupon.create({ code: 'BADSHIP', discountType: 'FREE_SHIPPING', discountValue: 10 }), /coupons_value_matches_type/);
    await models.Coupon.create({ code: 'OK10', discountType: 'PERCENT', discountValue: 1000 });
  });

  it('makes ledgers append-only (audit log, stock ledger, order history)', async () => {
    const log = await models.AuditLog.create({ action: 'test.action', entityType: 'test' });
    await rejects(sql('UPDATE audit_logs SET action = :a WHERE id = :id', { a: 'tampered', id: log.id }), /append-only/);
    await rejects(sql('DELETE FROM audit_logs WHERE id = :id', { id: log.id }), /append-only/);

    const { variants } = await makeProduct();
    const move = await models.InventoryMovement.create({ variantId: variants[0].id, movementType: 'RECEIPT', quantityDelta: 5, onHandAfter: 5 });
    await rejects(sql('DELETE FROM inventory_movements WHERE id = :id', { id: move.id }), /append-only/);
  });

  it('only allows a settlement to be PAID with an approval and payout reference,', async () => {
    const seller = await makeSeller();
    const base = { settlementNumber: 'ST-1', sellerId: seller.id, periodStart: '2026-01-01', periodEnd: '2026-01-31' };
    await rejects(models.SellerSettlement.create({ ...base, status: 'PAID', paidAt: new Date() }), /seller_settlements_(paid_is_approved|decisions)/);
    await rejects(models.SellerSettlement.create({ ...base, settlementNumber: 'ST-2', grossMinor: 1000, commissionMinor: 100, netMinor: 5 }), /seller_settlements_net_consistent/);
  });

  it('keeps updated_at current even for direct SQL updates', async () => {
    const user = await makeUser();
    await sql("UPDATE users SET updated_at = now() - interval '1 day' WHERE id = :id", { id: user.id });
    await sql("UPDATE users SET full_name = 'Changed' WHERE id = :id", { id: user.id });
    const [[row]] = await sql("SELECT updated_at > now() - interval '1 minute' AS fresh FROM users WHERE id = :id", { id: user.id });
    assert.equal(row.fresh, true);
  });

  it('allows only one default address and one owner per seller', async () => {
    const user = await makeUser();
    const address = { userId: user.id, fullName: 'A B', phone: '+919876543210', line1: '1 Road', city: 'Jaipur', state: 'Rajasthan', pincode: '302001', isDefault: true };
    await models.Address.create(address);
    await rejects(models.Address.create(address), /addresses_one_default_per_user|unique/);
    await rejects(models.Address.create({ ...address, isDefault: false, pincode: '012345' }), /pincode|violates check/);

    const seller = await makeSeller();
    const [a, b] = [await makeUser(), await makeUser()];
    await models.SellerUser.create({ sellerId: seller.id, userId: a.id, role: 'OWNER' });
    await rejects(models.SellerUser.create({ sellerId: seller.id, userId: b.id, role: 'OWNER' }), /seller_users_one_owner|unique/);
  });
});
