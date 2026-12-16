import { coupons, demoShipping, paymentMethods } from '../demo/coupons.js';
import { computeTotals } from '../../features/cart/pricing.js';
import { checkoutSchema } from '../../features/checkout/schema.js';
import { ApiError } from './client.js';
import { cartApi, toLine } from './shopApi.js';

/**
 * Places a DEMO order from the server cart (live catalogue). Real checkout (orders on the server, payment) is a later
 * phase; until then this behaves like the server must:
 *  - it re-validates the contact and address (never trusting the browser),
 *  - it IGNORES prices and totals sent by the browser and uses the server cart, which re-checks every price and stock
 *    level; anything unavailable, reduced or re-priced stops the order with CART_CHANGED so the customer can review it,
 *  - it is idempotent on `idempotencyKey`, so a double submit never creates two orders.
 * It does not process payment. The order is returned with paymentStatus NOT_COLLECTED and kept in this browser.
 */
const placed = new Map();

function newOrderNumber() {
  const time = Date.now().toString(36).toUpperCase().slice(-5);
  const rand = Math.random().toString(36).toUpperCase().slice(2, 5);
  return `DEMO-${time}${rand}`;
}

/** Test hook: forgets placed orders. */
export const resetPlacedOrders = () => placed.clear();

export async function placeDemoOrder(payload) {
  const { lines = [], couponCode = '', contact, address, paymentMethod, idempotencyKey } = payload ?? {};
  if (!idempotencyKey) throw new ApiError('BAD_REQUEST', 'Missing idempotency key.', 400);
  if (placed.has(idempotencyKey)) return placed.get(idempotencyKey);

  const parsed = checkoutSchema.safeParse({ ...contact, ...address, paymentMethod, consent: true });
  if (!parsed.success) {
    const fields = {};
    parsed.error.issues.forEach((i) => { fields[i.path[0]] = i.message; });
    throw new ApiError('VALIDATION_ERROR', 'Please correct the highlighted fields.', 422, { fields });
  }

  const cart = await cartApi.get();
  if (cart.items.length === 0) throw new ApiError('EMPTY_CART', 'Your cart is empty.', 422);
  const seen = new Map(lines.map((l) => [l.lineId, l]));
  const issues = [];
  for (const item of cart.items) {
    if (item.status === 'unavailable') issues.push({ productId: item.productId, title: item.title, problem: 'no longer available' });
    else if (item.status === 'out_of_stock') issues.push({ productId: item.productId, title: item.title, problem: 'out of stock' });
    else if (!seen.has(item.variantId)) issues.push({ productId: item.productId, title: item.title, problem: 'was added in another window' });
    else if (seen.get(item.variantId).quantity !== item.quantity) issues.push({ productId: item.productId, title: item.title, problem: `only ${item.quantity} available` });
    else if (seen.get(item.variantId).pricePaise !== item.priceMinor) issues.push({ productId: item.productId, title: item.title, problem: 'price changed' });
  }
  for (const line of lines) if (!cart.items.some((i) => i.variantId === line.lineId)) issues.push({ productId: line.productId, title: line.title, problem: 'is no longer in your cart' });
  if (issues.length) throw new ApiError('CART_CHANGED', 'Some items in your cart changed. Please review your cart.', 409, { issues });

  const items = cart.items.map((item) => {
    const line = toLine(item);
    return {
      productId: line.productId, slug: line.slug, title: line.title, sellerName: line.sellerName, selection: line.selection, variantLabel: line.variantLabel,
      quantity: line.quantity, pricePaise: line.pricePaise, comparePricePaise: line.comparePricePaise,
    };
  });
  const totals = computeTotals(items, { couponCode, coupons, shipping: demoShipping });
  const method = paymentMethods.find((m) => m.id === paymentMethod);
  const order = {
    id: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    number: newOrderNumber(),
    placedAt: new Date().toISOString(),
    isDemo: true,
    status: 'DEMO_ORDER',
    paymentMethod: { id: method.id, label: method.label },
    paymentStatus: 'NOT_COLLECTED', // never "paid": no payment is taken
    contact: { fullName: parsed.data.fullName, email: parsed.data.email, phone: parsed.data.phone },
    address: {
      line1: parsed.data.line1, line2: parsed.data.line2 ?? '', landmark: parsed.data.landmark ?? '',
      city: parsed.data.city, state: parsed.data.state, pin: parsed.data.pin,
    },
    items: items.map((i) => ({ ...i, linePaise: i.pricePaise * i.quantity })),
    totals: {
      itemCount: totals.itemCount,
      subtotalPaise: totals.subtotalPaise,
      discountPaise: totals.discountPaise,
      couponCode: totals.coupon.status === 'applied' ? totals.coupon.code : '',
      shippingPaise: totals.shippingPaise,
      shippingFree: totals.shippingFree,
      totalPaise: totals.totalPaise,
    },
  };
  placed.set(idempotencyKey, order);
  return order;
}
