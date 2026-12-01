import { beforeEach, describe, expect, it } from 'vitest';
import { placeDemoOrder, resetPlacedOrders } from '../../data/api/checkout.js';
import { products } from '../../data/demo/index.js';
import { checkoutSchema, contactSchema, addressSchema } from './schema.js';

const valid = {
  fullName: 'Asha Rao', email: 'asha@example.com', phone: '9876543210',
  line1: '12 MG Road', line2: '', landmark: '', city: 'Bengaluru', state: 'Karnataka', pin: '560001',
};
const byId = (id) => products.find((p) => p.id === id);
const payload = (over = {}) => ({
  idempotencyKey: 'key-1',
  couponCode: '',
  lines: [{ productId: 'p02', quantity: 1, selection: null, title: 'x' }],
  contact: { fullName: valid.fullName, email: valid.email, phone: valid.phone },
  address: { line1: valid.line1, line2: '', landmark: '', city: valid.city, state: valid.state, pin: valid.pin },
  paymentMethod: 'cod',
  ...over,
});

beforeEach(resetPlacedOrders);

describe('checkout validation', () => {
  it('accepts a complete, valid form', () => {
    expect(checkoutSchema.safeParse({ ...valid, paymentMethod: 'upi', consent: true }).success).toBe(true);
  });

  it('validates the mobile number as a 10-digit Indian number', () => {
    const phone = (v) => contactSchema.safeParse({ ...valid, phone: v }).success;
    expect(phone('9876543210')).toBe(true);
    expect(phone('5876543210')).toBe(false); // must start 6-9
    expect(phone('987654321')).toBe(false);
    expect(phone('98765432101')).toBe(false);
    expect(phone('98765abcde')).toBe(false);
  });

  it('validates PIN codes (6 digits, not starting with 0)', () => {
    const pin = (v) => addressSchema.safeParse({ ...valid, pin: v }).success;
    expect(pin('560001')).toBe(true);
    expect(pin('060001')).toBe(false);
    expect(pin('56000')).toBe(false);
    expect(pin('5600011')).toBe(false);
  });

  it('requires a real state, a valid email, a payment choice and the demo acknowledgement', () => {
    const issues = (over) => checkoutSchema.safeParse({ ...valid, paymentMethod: 'cod', consent: true, ...over });
    expect(issues({ state: 'Atlantis' }).success).toBe(false);
    expect(issues({ email: 'nope' }).success).toBe(false);
    expect(issues({ paymentMethod: '' }).success).toBe(false);
    expect(issues({ paymentMethod: 'bitcoin' }).success).toBe(false);
    expect(issues({ consent: false }).success).toBe(false);
    expect(issues({ fullName: 'A' }).success).toBe(false);
  });

  it('has NO card, UPI or bank detail fields in the schema', () => {
    const keys = Object.keys(checkoutSchema.shape);
    for (const forbidden of ['cardNumber', 'cvv', 'expiry', 'upiId', 'vpa', 'accountNumber', 'ifsc']) {
      expect(keys).not.toContain(forbidden);
    }
  });
});

describe('placeDemoOrder (mock server)', () => {
  it('creates a DEMO order that is never marked as paid', async () => {
    const order = await placeDemoOrder(payload());
    expect(order.isDemo).toBe(true);
    expect(order.status).toBe('DEMO_ORDER');
    expect(order.paymentStatus).toBe('NOT_COLLECTED');
    expect(order.number).toMatch(/^DEMO-[A-Z0-9]+$/);
    expect(JSON.stringify(order)).not.toMatch(/"paid"|payment[_ ]?success|PAID/i);
  });

  it('computes totals from catalogue prices and IGNORES prices sent by the browser', async () => {
    const p = byId('p02');
    const order = await placeDemoOrder(payload({ lines: [{ productId: 'p02', quantity: 2, selection: null, pricePaise: 1, totalPaise: 1 }] }));
    expect(order.items[0].pricePaise).toBe(p.pricePaise);
    expect(order.totals.subtotalPaise).toBe(p.pricePaise * 2);
    expect(order.totals.totalPaise).toBeGreaterThanOrEqual(p.pricePaise * 2);
  });

  it('applies a valid coupon and totals add up', async () => {
    const p = byId('p02'); // 2,599 rupees
    const order = await placeDemoOrder(payload({ couponCode: 'SAKHI10', lines: [{ productId: 'p02', quantity: 1 }] }));
    expect(order.totals.couponCode).toBe('SAKHI10');
    expect(order.totals.discountPaise).toBe(Math.min(Math.round(p.pricePaise * 0.1), 50000));
    expect(order.totals.totalPaise).toBe(p.pricePaise - order.totals.discountPaise + order.totals.shippingPaise);
  });

  it('is idempotent: the same key returns the same order, never a duplicate', async () => {
    const a = await placeDemoOrder(payload({ idempotencyKey: 'dup' }));
    const b = await placeDemoOrder(payload({ idempotencyKey: 'dup' }));
    expect(b.id).toBe(a.id);
    expect(b.number).toBe(a.number);
    const c = await placeDemoOrder(payload({ idempotencyKey: 'other' }));
    expect(c.id).not.toBe(a.id);
  });

  it('requires an idempotency key', async () => {
    await expect(placeDemoOrder(payload({ idempotencyKey: '' }))).rejects.toMatchObject({ status: 400 });
  });

  it('rejects an empty cart', async () => {
    await expect(placeDemoOrder(payload({ lines: [] }))).rejects.toMatchObject({ code: 'EMPTY_CART', status: 422 });
  });

  it('re-validates contact details and reports field errors', async () => {
    const err = await placeDemoOrder(payload({ contact: { fullName: 'A', email: 'bad', phone: '1' } })).catch((e) => e);
    expect(err.code).toBe('VALIDATION_ERROR');
    expect(err.status).toBe(422);
    expect(Object.keys(err.details.fields)).toEqual(expect.arrayContaining(['fullName', 'email', 'phone']));
  });

  it('rejects out-of-stock items and over-limit quantities with the offending items listed', async () => {
    const oos = products.find((p) => p.stockStatus === 'out_of_stock');
    const low = products.find((p) => p.stockStatus === 'low_stock');
    const err = await placeDemoOrder(payload({ lines: [{ productId: oos.id, quantity: 1 }, { productId: low.id, quantity: 9 }, { productId: 'ghost', quantity: 1, title: 'Ghost' }] })).catch((e) => e);
    expect(err.code).toBe('CART_CHANGED');
    expect(err.status).toBe(409);
    const problems = Object.fromEntries(err.details.issues.map((i) => [i.productId, i.problem]));
    expect(problems[oos.id]).toBe('out of stock');
    expect(problems[low.id]).toMatch(/only 3 available/);
    expect(problems.ghost).toBe('no longer available');
  });

  it('rejects an unknown payment method', async () => {
    await expect(placeDemoOrder(payload({ paymentMethod: 'bitcoin' }))).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('records variants chosen by the customer', async () => {
    const order = await placeDemoOrder(payload({ lines: [{ productId: 'p11', quantity: 1, selection: { Size: '2.6' } }] }));
    expect(order.items[0].variantLabel).toBe('Size: 2.6');
  });
});
