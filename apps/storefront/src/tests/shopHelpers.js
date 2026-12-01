import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { products } from '../data/demo/index.js';
import { useCartStore } from '../features/cart/cartStore.js';

export const byId = (id) => products.find((p) => p.id === id);

/** Puts products in the saved cart directly: [['p02', 1], ['p11', 2, { Size: '2.4' }]] */
export function seedCart(entries) {
  for (const [id, qty = 1, selection = null] of entries) useCartStore.getState().add(byId(id), qty, selection);
}

export const user = {
  fullName: 'Asha Rao', email: 'asha@example.com', phone: '9876543210',
  line1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pin: '560001',
};

/** Fills the demo checkout form. Skips any field you pass as `null`. */
export async function fillCheckout(overrides = {}, { payment = 'Cash on delivery', consent = true } = {}) {
  const v = { ...user, ...overrides };
  const type = async (label, value) => {
    if (value === null || value === undefined) return;
    const el = screen.getByLabelText(label);
    await userEvent.clear(el);
    if (value !== '') await userEvent.type(el, value);
  };
  await type(/full name/i, v.fullName);
  await type(/email address/i, v.email);
  await type(/mobile number/i, v.phone);
  await type(/house number and street/i, v.line1);
  await type(/city or town/i, v.city);
  if (v.state) await userEvent.selectOptions(screen.getByLabelText(/^state/i), v.state);
  await type(/^pin code/i, v.pin);
  if (payment) await userEvent.click(screen.getByRole('radio', { name: new RegExp(payment, 'i') }));
  if (consent) await userEvent.click(screen.getByRole('checkbox', { name: /i understand this is a demo/i }));
}

export const placeButton = () => screen.getByRole('button', { name: /place demo order/i });
export const headerCartLabel = () => screen.getByRole('banner').querySelector('button[aria-label^="Cart"]')?.getAttribute('aria-label');

/** Escapes a string for use inside a RegExp (product titles contain parentheses). */
export const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
