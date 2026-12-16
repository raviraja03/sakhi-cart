import { products } from '../demo/index.js';
import { coupons, demoShipping, paymentMethods } from '../demo/coupons.js';
import { maxQuantityFor, variantLabel } from '../../features/cart/cartLogic.js';
import { computeTotals } from '../../features/cart/pricing.js';
import { checkoutSchema } from '../../features/checkout/schema.js';
import { ApiError, respond } from './client.js';

// Stands in for the server's idempotency-key table (TRD §6.1): the same key always returns the same order.
const placed = new Map();

function newOrderNumber() {
  const time = Date.now().toString(36).toUpperCase().slice(-5);
  const rand = Math.random().toString(36).toUpperCase().slice(2, 5);
  return `DEMO-${time}${rand}`;
}

/** Test hook: forgets placed orders. */
export const resetPlacedOrders = () => placed.clear();

/**
 * Places a DEMO order. This stands in for POST /api/v1/checkout/orders and behaves like the real server must:
 *  - it re-validates the contact and address (never trusting the browser),
 *  - it IGNORES prices, discounts and totals sent by the browser and reloads authoritative prices and stock,
 *  - it is idempotent on `idempotencyKey`, so a double submit never creates two orders.
 *
 * It does not process payment. The order is returned with paymentStatus NOT_COLLECTED.
 */
export const placeDemoOrder = (payload) =>
  respond(
    () => {
      const { lines = [], couponCode = '', contact, address, paymentMethod, idempotencyKey } = payload ?? {};
      if (!idempotencyKey) throw new ApiError('BAD_REQUEST', 'Missing idempotency key.', 400);
      if (placed.has(idempotencyKey)) return placed.get(idempotencyKey);

      const parsed = checkoutSchema.safeParse({ ...contact, ...address, paymentMethod, consent: true });
      if (!parsed.success) {
        const fields = {};
        parsed.error.issues.forEach((i) => { fields[i.path[0]] = i.message; });
        throw new ApiError('VALIDATION_ERROR', 'Please correct the highlighted fields.', 422, { fields });
      }
      if (lines.length === 0) throw new ApiError('EMPTY_CART', 'Your cart is empty.', 422);

      // Authoritative lines: price and stock come from the catalogue, not from the browser.
      const items = [];
      const issues = [];
      for (const l of lines) {
        const product = products.find((p) => p.id === l.productId);
        const quantity = Math.floor(Number(l.quantity));
        if (!product) issues.push({ productId: l.productId, title: l.title, problem: 'no longer available' });
        else if (maxQuantityFor(product) === 0) issues.push({ productId: product.id, title: product.title, problem: 'out of stock' });
        else if (!(quantity >= 1) || quantity > maxQuantityFor(product)) issues.push({ productId: product.id, title: product.title, problem: `only ${maxQuantityFor(product)} available` });
        else {
          items.push({
            productId: product.id, slug: product.slug, title: product.title, sellerName: product.sellerName,
            selection: l.selection ?? null, variantLabel: variantLabel(l.selection), quantity,
            pricePaise: product.pricePaise, comparePricePaise: product.comparePricePaise,
          });
        }
      }
      if (issues.length) {
        throw new ApiError('CART_CHANGED', 'Some items in your cart changed. Please review your cart.', 409, { issues });
      }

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
    },
    { delay: 900 },
  );
