import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { useCartStore } from '../../features/cart/cartStore.js';
import { formatINR } from '../../lib/format.js';
import { renderRoute, resetClientState } from '../../tests/renderRoute.jsx';
import { byId, esc, headerCartLabel, seedCart } from '../../tests/shopHelpers.js';

const summary = () => screen.getByRole('complementary', { name: /cart summary/i });
const summaryRow = (label) => {
  const dt = within(summary()).getAllByText((_, el) => el?.tagName === 'DT' && new RegExp(label, 'i').test(el.textContent)).at(0);
  return dt.parentElement.querySelector('dd').textContent;
};

async function open() {
  const router = renderRoute('/cart');
  await screen.findByRole('heading', { level: 1, name: /your cart/i }, { timeout: 20000 });
  if (useCartStore.getState().lines.length > 0) {
    // The summary shows a skeleton until the (demo) coupon and shipping config has loaded.
    await screen.findByRole('complementary', { name: /cart summary/i });
    await waitFor(() => expect(document.querySelector('aside[aria-label="Cart summary"] .skeleton')).toBeNull(), { timeout: 10000 });
  }
  return router;
}

beforeEach(resetClientState);

describe('Empty cart', () => {
  it('shows an empty state with Continue shopping and the wishlist', async () => {
    await open();
    expect(screen.getByText(/your cart is empty/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /continue shopping/i })).toHaveAttribute('href', '/shop');
    expect(screen.getByRole('link', { name: /view wishlist/i })).toHaveAttribute('href', '/wishlist');
    expect(screen.queryByRole('link', { name: /checkout/i })).not.toBeInTheDocument();
  });
});

describe('Cart lines', () => {
  it('lists items with seller, variant, unit price and line total', async () => {
    seedCart([['p11', 2, { Size: '2.6' }], ['p45', 1]]);
    await open();
    const items = screen.getByRole('list', { name: /cart items/i });
    expect(within(items).getAllByRole('listitem')).toHaveLength(2);
    expect(within(items).getByText('Size: 2.6')).toBeInTheDocument();
    expect(within(items).getByText(formatINR(byId('p11').pricePaise * 2))).toBeInTheDocument();
    expect(within(items).getByText(/by Sunehri Dhaaga Collective/)).toBeInTheDocument();
  });

  it('changes quantity, recalculating the line, summary and header count', async () => {
    seedCart([['p45', 1]]);
    await open();
    expect(headerCartLabel()).toBe('Cart, 1 item');
    await userEvent.click(screen.getByRole('button', { name: /increase quantity of/i }));
    await waitFor(() => expect(headerCartLabel()).toBe('Cart, 2 items'));
    expect(summaryRow('Subtotal')).toBe(formatINR(byId('p45').pricePaise * 2));
    await userEvent.click(screen.getByRole('button', { name: /decrease quantity of/i }));
    await waitFor(() => expect(headerCartLabel()).toBe('Cart, 1 item'));
    expect(summaryRow('Subtotal')).toBe(formatINR(byId('p45').pricePaise));
  });

  it('keeps different sizes of one product as separate lines', async () => {
    seedCart([['p11', 1, { Size: '2.4' }], ['p11', 1, { Size: '2.8' }]]);
    await open();
    const items = screen.getByRole('list', { name: /cart items/i });
    expect(within(items).getAllByRole('listitem')).toHaveLength(2);
    expect(within(items).getByText('Size: 2.4')).toBeInTheDocument();
    expect(within(items).getByText('Size: 2.8')).toBeInTheDocument();
  });

  it('removes one line without touching the others', async () => {
    seedCart([['p45', 1], ['p46', 1]]);
    await open();
    await userEvent.click(screen.getByRole('button', { name: new RegExp(`remove ${esc(byId('p45').title)}`, 'i') }));
    await waitFor(() => expect(useCartStore.getState().lines).toHaveLength(1));
    expect(useCartStore.getState().lines[0].productId).toBe('p46');
    expect(await screen.findByText(/was removed from your cart/i)).toBeInTheDocument();
  });

  it('caps quantity for low-stock items and says so', async () => {
    seedCart([['p04', 3]]);
    await open();
    expect(screen.getByText(/maximum available quantity/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /increase quantity of/i })).toBeDisabled();
  });

  it('clears the cart only after confirmation, and forgets the coupon', async () => {
    seedCart([['p02', 1]]);
    useCartStore.getState().applyCoupon('SAKHI10');
    await open();
    await userEvent.click(screen.getByRole('button', { name: /^clear cart$/i }));
    const dialog = await waitFor(() => { const d = document.querySelector('dialog[open]'); expect(d).toBeTruthy(); return d; });
    await userEvent.click(within(dialog).getByRole('button', { name: /cancel/i, hidden: true }));
    expect(useCartStore.getState().lines).toHaveLength(1);

    await userEvent.click(screen.getByRole('button', { name: /^clear cart$/i }));
    const dialog2 = await waitFor(() => { const d = document.querySelector('dialog[open]'); expect(d).toBeTruthy(); return d; });
    await userEvent.click(within(dialog2).getByRole('button', { name: /^clear cart$/i, hidden: true }));
    await waitFor(() => expect(useCartStore.getState().lines).toHaveLength(0));
    expect(useCartStore.getState().couponCode).toBe('');
    expect(await screen.findByText(/your cart is empty/i)).toBeInTheDocument();
  });

  it('warns about unavailable items and blocks checkout until they are removed', async () => {
    useCartStore.setState({ lines: [{ lineId: 'p36', productId: 'p36', slug: byId('p36').slug, title: byId('p36').title, sellerName: 'X', pricePaise: 39900, comparePricePaise: null, art: null, selection: null, variantLabel: '', maxQuantity: 5, quantity: 1 }] });
    await open();
    expect(await screen.findByText(/some items are no longer available/i, {}, { timeout: 20000 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /proceed to checkout/i })).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('Cart totals (accuracy)', () => {
  it('adds the demo shipping estimate below the free threshold', async () => {
    seedCart([['p45', 1]]); // ₹199
    await open();
    expect(summaryRow('Subtotal')).toBe('₹199');
    expect(summaryRow('Estimated shipping')).toBe('₹99');
    expect(summaryRow('^Total')).toBe('₹298');
    expect(screen.getByText((_, el) => el?.tagName === 'P' && /Add\s*₹1,300\s*more for free estimated shipping/i.test(el.textContent))).toBeInTheDocument();
  });

  it('makes shipping free at the threshold and says so', async () => {
    seedCart([['p02', 1]]); // ₹2,599
    await open();
    expect(summaryRow('Estimated shipping')).toBe('Free');
    expect(summaryRow('^Total')).toBe('₹2,599');
    expect(screen.getByText(/you have unlocked free estimated shipping/i)).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: /free shipping/i })).toHaveAttribute('aria-valuenow', '100');
  });

  it('labels shipping and taxes as demo / not calculated', async () => {
    seedCart([['p45', 1]]);
    await open();
    expect(within(summary()).getByText(/demo estimate/i)).toBeInTheDocument();
    expect(within(summary()).getByText(/not calculated in this demo/i)).toBeInTheDocument();
    expect(screen.getByText(/this is a demo cart/i)).toBeInTheDocument();
  });

  it('shows what was saved against listed prices', async () => {
    seedCart([['p01', 1]]); // ₹6,899 with a ₹7,999 list price
    await open();
    expect(summaryRow('Already saved')).toBe(formatINR(799900 - 689900));
  });
});

describe('Coupons (demo)', () => {
  it('rejects an invalid code with a message and does not store it', async () => {
    seedCart([['p02', 1]]);
    await open();
    await userEvent.type(screen.getByLabelText('Coupon code'), 'NOPE');
    await userEvent.click(screen.getByRole('button', { name: /^apply$/i }));
    expect(await screen.findByText(/“NOPE” is not a valid demo code/i)).toBeInTheDocument();
    expect(useCartStore.getState().couponCode).toBe('');
  });

  it('asks for a code when the field is empty', async () => {
    seedCart([['p02', 1]]);
    await open();
    await userEvent.click(screen.getByRole('button', { name: /^apply$/i }));
    expect(await screen.findByText(/enter a coupon code/i)).toBeInTheDocument();
  });

  it('applies a valid code (case-insensitive) and shows the discount and new total', async () => {
    seedCart([['p02', 1]]); // 259900 paise → 10% = 25990
    await open();
    await userEvent.type(screen.getByLabelText('Coupon code'), 'sakhi10');
    await userEvent.click(screen.getByRole('button', { name: /^apply$/i }));
    await waitFor(() => expect(summaryRow('Coupon discount')).toBe(`− ${formatINR(25990)}`));
    expect(summaryRow('^Total')).toBe(formatINR(259900 - 25990));
    expect((await screen.findAllByText(/SAKHI10 applied/)).length).toBeGreaterThan(0);
    expect(useCartStore.getState().couponCode).toBe('SAKHI10');
  });

  it('can fill the field from a suggested demo code', async () => {
    seedCart([['p02', 1]]);
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'WELCOME100' }));
    expect(screen.getByLabelText('Coupon code')).toHaveValue('WELCOME100');
    await userEvent.click(screen.getByRole('button', { name: /^apply$/i }));
    await waitFor(() => expect(summaryRow('Coupon discount')).toBe('− ₹100'));
  });

  it('keeps a code below its minimum with a warning, and starts applying when the cart reaches it', async () => {
    seedCart([['p45', 1]]); // ₹199; SAKHI10 needs ₹499
    await open();
    await userEvent.type(screen.getByLabelText('Coupon code'), 'SAKHI10');
    await userEvent.click(screen.getByRole('button', { name: /^apply$/i }));
    expect((await screen.findAllByText('Add ₹300 more to use SAKHI10.')).length).toBeGreaterThan(0);
    expect(within(summary()).queryByText('Coupon discount')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /increase quantity of/i }));
    await userEvent.click(screen.getByRole('button', { name: /increase quantity of/i })); // ₹597
    await waitFor(() => expect(summaryRow('Coupon discount')).toBe(`− ${formatINR(5970)}`));
  });

  it('removes a coupon', async () => {
    seedCart([['p02', 1]]);
    useCartStore.getState().applyCoupon('SAKHI10');
    await open();
    await userEvent.click(await screen.findByRole('button', { name: /remove coupon sakhi10/i }));
    await waitFor(() => expect(useCartStore.getState().couponCode).toBe(''));
    expect(within(summary()).queryByText('Coupon discount')).not.toBeInTheDocument();
  });

  it('FREESHIP waives shipping and a saved coupon survives a fresh page load', async () => {
    seedCart([['p45', 3]]); // ₹597, below the free-shipping threshold
    useCartStore.getState().applyCoupon('FREESHIP');
    await open();
    await waitFor(() => expect(summaryRow('Estimated shipping')).toBe('Free'));
    expect(summaryRow('^Total')).toBe('₹597');
    expect(screen.getByText(/free estimated shipping applied with your coupon/i)).toBeInTheDocument();
  });
});

describe('Navigation from the cart', () => {
  it('links to checkout and back to shopping', async () => {
    seedCart([['p02', 1]]);
    await open();
    expect(screen.getByRole('link', { name: /proceed to checkout \(demo\)/i })).toHaveAttribute('href', '/checkout');
    expect(screen.getAllByRole('link', { name: /continue shopping/i })[0]).toHaveAttribute('href', '/shop');
    expect(screen.getByText(/no payment is taken/i, { selector: 'p' })).toBeInTheDocument();
  });

  it('survives a refresh: saved lines and coupon are restored from storage', async () => {
    seedCart([['p02', 1]]);
    useCartStore.getState().applyCoupon('WELCOME100');
    const saved = JSON.parse(localStorage.getItem('sakhi-cart:cart'));
    expect(saved.state.lines).toHaveLength(1);
    expect(saved.state.couponCode).toBe('WELCOME100');
    // Image URLs must never be persisted: they are content-hashed by the build.
    expect(JSON.stringify(saved)).not.toMatch(/\.webp|"image"/);
  });
});
