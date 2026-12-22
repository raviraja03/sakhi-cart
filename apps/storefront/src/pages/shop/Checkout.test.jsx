import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { useCartStore } from '../../features/cart/cartStore.js';
import { useOrderStore } from '../../features/orders/orderStore.js';
import { formatINR } from '../../lib/format.js';
import { renderRoute, resetClientState } from '../../tests/renderRoute.jsx';
import { byId, fillCheckout, headerCartLabel, placeButton, seedCart, user } from '../../tests/shopHelpers.js';

async function open() {
  const router = renderRoute('/checkout');
  await screen.findByRole('heading', { level: 1, name: /^checkout$/i }, { timeout: 20000 });
  // Payment options come from the (demo) checkout config, which loads a moment after the page.
  if (useCartStore.getState().lines.length > 0) await screen.findByRole('radio', { name: /cash on delivery/i }, { timeout: 10000 });
  return router;
}
const orders = () => useOrderStore.getState().orders;
const onConfirmation = (router) => router.state.location.pathname.startsWith('/order-confirmation/');

beforeEach(resetClientState);

describe('Checkout page', () => {
  it('shows an empty state and no form when the cart is empty', async () => {
    await open();
    expect(screen.getByText(/your cart is empty/i)).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: /demo checkout form/i })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /continue shopping/i })).toHaveAttribute('href', '/shop');
  });

  it('identifies itself as a demo, plainly and more than once', async () => {
    seedCart([['p02', 1]]);
    await open();
    expect(screen.getByText(/this is a demo checkout/i)).toBeInTheDocument();
    expect(screen.getByText(/no payment is taken, nothing will be shipped/i)).toBeInTheDocument();
    expect(screen.getByText(/do not enter real personal details/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /place demo order/i })).toBeInTheDocument();
  });

  it('asks for contact, address, PIN code, payment method and shows the order summary', async () => {
    seedCart([['p02', 1]]);
    await open();
    for (const label of [/full name/i, /email address/i, /mobile number/i, /house number and street/i, /city or town/i, /^state/i, /^pin code/i]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    expect(screen.getByRole('radio', { name: /cash on delivery/i })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^upi/i })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /card/i })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /net banking/i })).toBeInTheDocument();
    const summary = screen.getByRole('complementary', { name: /order summary/i });
    expect(within(summary).getAllByText(formatINR(byId('p02').pricePaise), { selector: 'dd' }).length).toBeGreaterThan(0);
  });

  it('NEVER asks for card, UPI or bank details', async () => {
    seedCart([['p02', 1]]);
    await open();
    const fields = [...document.querySelectorAll('input, select, textarea')].filter((el) => el.type !== 'radio');
    for (const el of fields) {
      const id = `${el.name} ${el.id} ${el.autocomplete} ${el.getAttribute('aria-label') ?? ''}`.toLowerCase();
      expect(id, id).not.toMatch(/cc-|card|cvv|cvc|expiry|upi|vpa|account|ifsc|iban|password/);
    }
    // The payment choice is radios only, and the page says nothing is collected.
    expect(screen.getByText(/no card, upi or bank details are asked for or stored/i)).toBeInTheDocument();
    expect(screen.getByText(/no payment page opens/i)).toBeInTheDocument();
  });

  it('validates every required field and does not place an order', async () => {
    seedCart([['p02', 1]]);
    const router = await open();
    await userEvent.click(placeButton());
    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThanOrEqual(8));
    // Read the messages from the alerts themselves (the same words also appear in field labels).
    const alertText = screen.getAllByRole('alert').map((a) => a.textContent).join(' | ');
    for (const msg of [/enter your full name/i, /enter your email address/i, /valid 10-digit mobile number/i, /house number and street/i, /city or town/i, /choose your state/i, /valid 6-digit pin code/i, /choose a payment method/i, /confirm that you understand this is a demo/i]) {
      expect(alertText).toMatch(msg);
    }
    expect(orders()).toHaveLength(0);
    expect(onConfirmation(router)).toBe(false);
    expect(useCartStore.getState().lines).toHaveLength(1);
  });

  it('rejects an invalid mobile number, email and PIN code', async () => {
    seedCart([['p02', 1]]);
    await open();
    await fillCheckout({ phone: '12345', email: 'not-an-email', pin: '012345' });
    await userEvent.click(placeButton());
    expect(await screen.findByText(/valid 10-digit mobile number/i)).toBeInTheDocument();
    expect(screen.getByText(/enter a valid email address/i)).toBeInTheDocument();
    expect(screen.getByText(/valid 6-digit pin code/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/mobile number/i)).toHaveAttribute('aria-invalid', 'true');
    expect(orders()).toHaveLength(0);
  });

  it('requires the demo acknowledgement', async () => {
    seedCart([['p02', 1]]);
    await open();
    await fillCheckout({}, { consent: false });
    await userEvent.click(placeButton());
    expect(await screen.findByText(/confirm that you understand this is a demo/i)).toBeInTheDocument();
    expect(orders()).toHaveLength(0);
  });

  it('shows the same totals as the cart, including a coupon', async () => {
    seedCart([['p02', 1]]);
    useCartStore.getState().applyCoupon('SAKHI10');
    await open();
    const summary = screen.getByRole('complementary', { name: /order summary/i });
    await waitFor(() => expect(within(summary).getByText(`− ${formatINR(25990)}`)).toBeInTheDocument());
    expect(within(summary).getByText(formatINR(259900 - 25990), { selector: 'dd' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: new RegExp(`place demo order \\(${formatINR(259900 - 25990).replace(/[.₹]/g, (c) => `\\${c}`)}\\)`, 'i') })).toBeInTheDocument();
  });
});

describe('Placing a demo order', () => {
  it('records a DEMO order, empties the cart, and lands on a clearly-demo confirmation', async () => {
    seedCart([['p11', 1, { Size: '2.6' }], ['p45', 1]]);
    const router = await open();
    await fillCheckout({}, { payment: 'UPI' });
    await userEvent.click(placeButton());
    await waitFor(() => expect(onConfirmation(router)).toBe(true), { timeout: 15000 });

    expect(orders()).toHaveLength(1);
    expect(orders()[0]).toMatchObject({ isDemo: true, status: 'DEMO_ORDER', paymentStatus: 'NOT_COLLECTED', paymentMethod: { id: 'upi' } });
    expect(useCartStore.getState().lines).toHaveLength(0);
    expect(useCartStore.getState().couponCode).toBe('');
    expect(headerCartLabel()).toBe('Cart');

    expect(await screen.findByRole('heading', { level: 1, name: /demo order recorded/i }, { timeout: 20000 })).toBeInTheDocument();
    expect(screen.getByText('DEMO ORDER')).toBeInTheDocument();
    expect(screen.getByText('Payment not collected')).toBeInTheDocument();
    expect(screen.getByTestId('order-number')).toHaveTextContent(/^DEMO-[A-Z0-9]+$/);
    expect(screen.getByText(/no real order was placed/i)).toBeInTheDocument();
    expect(screen.getByText(/no payment was taken/i, { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByText(/no money was charged/i)).toBeInTheDocument();
  });

  it('never claims a payment succeeded or that a real purchase happened', async () => {
    seedCart([['p02', 1]]);
    const router = await open();
    await fillCheckout();
    await userEvent.click(placeButton());
    await waitFor(() => expect(onConfirmation(router)).toBe(true), { timeout: 15000 });
    await screen.findByRole('heading', { level: 1, name: /demo order recorded/i }, { timeout: 20000 });
    const text = document.body.textContent;
    expect(text).not.toMatch(/payment (was )?successful/i);
    expect(text).not.toMatch(/thank you for (your|the) (purchase|order)/i);
    expect(text).not.toMatch(/order (is )?confirmed(?! only)/i);
    expect(text).not.toMatch(/\bpaid\b/i);
    expect(text).not.toMatch(/will be delivered|arriving|out for delivery/i);
  });

  it('shows what was ordered, where to, which method, and the totals, matching the checkout', async () => {
    seedCart([['p02', 1]]);
    useCartStore.getState().applyCoupon('SAKHI10');
    const router = await open();
    await fillCheckout({}, { payment: 'Net banking' });
    await userEvent.click(placeButton());
    await waitFor(() => expect(onConfirmation(router)).toBe(true), { timeout: 15000 });
    await screen.findByRole('heading', { level: 1, name: /demo order recorded/i }, { timeout: 20000 });

    expect(screen.getByRole('link', { name: byId('p02').title })).toBeInTheDocument();
    expect(screen.getByText(user.fullName)).toBeInTheDocument();
    expect(screen.getByText(/12 MG Road/)).toBeInTheDocument();
    expect(screen.getByText(/Bengaluru, Karnataka 560001/)).toBeInTheDocument();
    expect(screen.getByText(/Method chosen:/).textContent).toMatch(/Net banking/);
    const totals = screen.getByRole('complementary', { name: /order totals/i });
    expect(within(totals).getByText(`− ${formatINR(25990)}`)).toBeInTheDocument();
    expect(within(totals).getByText('SAKHI10 (demo)')).toBeInTheDocument();
    expect(within(totals).getByText(formatINR(259900 - 25990), { selector: 'dd' })).toBeInTheDocument();
  });

  it('cannot create two orders from a double click', async () => {
    seedCart([['p02', 1]]);
    const router = await open();
    await fillCheckout();
    const btn = placeButton();
    await userEvent.dblClick(btn);
    await waitFor(() => expect(onConfirmation(router)).toBe(true), { timeout: 15000 });
    expect(orders()).toHaveLength(1);
  });

  it('shows an error, keeps the cart and the typed details, and lets you retry when the server fails', async () => {
    seedCart([['p02', 1]]);
    const router = await open();
    await fillCheckout();
    window.history.replaceState({}, '', '/?demoError=1');
    await userEvent.click(placeButton());
    const alert = await screen.findByText(/we could not place your demo order just now/i, {}, { timeout: 15000 });
    expect(alert).toBeInTheDocument();
    expect(screen.getByText(/nothing was charged/i)).toBeInTheDocument();
    expect(orders()).toHaveLength(0);
    expect(useCartStore.getState().lines).toHaveLength(1);
    expect(screen.getByLabelText(/full name/i)).toHaveValue(user.fullName);
    expect(placeButton()).toBeEnabled();

    window.history.replaceState({}, '', '/');
    await userEvent.click(placeButton());
    await waitFor(() => expect(onConfirmation(router)).toBe(true), { timeout: 15000 });
    expect(orders()).toHaveLength(1);
  });

  it('explains when the cart changed (item no longer available) and links back to the cart', async () => {
    useCartStore.setState({ lines: [{ lineId: 'p36', productId: 'p36', slug: byId('p36').slug, title: byId('p36').title, sellerName: 'X', pricePaise: 39900, comparePricePaise: null, art: null, selection: null, variantLabel: '', maxQuantity: 5, quantity: 1 }] });
    const router = await open();
    await fillCheckout();
    await userEvent.click(placeButton());
    expect(await screen.findByText('Your cart changed', {}, { timeout: 15000 })).toBeInTheDocument();
    expect(screen.getByText(/out of stock/i, { selector: 'li' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /review your cart/i })).toHaveAttribute('href', '/cart');
    expect(orders()).toHaveLength(0);
    expect(onConfirmation(router)).toBe(false);
  });
});

describe('Demo order confirmation page', () => {
  it('says plainly when a demo order cannot be found', async () => {
    renderRoute('/order-confirmation/does-not-exist');
    expect(await screen.findByText(/couldn't find that demo order/i, {}, { timeout: 20000 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /continue shopping/i })).toHaveAttribute('href', '/shop');
  });

  it('survives a refresh and can clear the demo data (including the typed address)', async () => {
    seedCart([['p02', 1]]);
    const router = await open();
    await fillCheckout();
    await userEvent.click(placeButton());
    await waitFor(() => expect(onConfirmation(router)).toBe(true), { timeout: 15000 });
    await screen.findByRole('heading', { level: 1, name: /demo order recorded/i }, { timeout: 20000 });
    expect(localStorage.getItem('sakhi-cart:demo-orders')).toContain('Bengaluru');

    await userEvent.click(screen.getByRole('button', { name: /clear demo data/i }));
    const dialog = await waitFor(() => { const d = document.querySelector('dialog[open]'); expect(d).toBeTruthy(); return d; });
    await userEvent.click(within(dialog).getByRole('button', { name: /^clear demo data$/i, hidden: true }));
    await waitFor(() => expect(orders()).toHaveLength(0));
    expect(localStorage.getItem('sakhi-cart:demo-orders')).not.toContain('Bengaluru');
    await waitFor(() => expect(router.state.location.pathname).toBe('/'), { timeout: 20000 });
  });
});

describe('Complete journey: listing → cart → coupon → checkout → demo order', () => {
  it('works end to end with live header counts', async () => {
    const router = renderRoute('/shop');

    // 1. Add two products from the listing.
    const addButtons = await screen.findAllByRole('button', { name: /^add to cart$/i }, { timeout: 20000 });
    await userEvent.click(addButtons[0]);
    await waitFor(() => expect(headerCartLabel()).toBe('Cart, 1 item'));
    await userEvent.click(screen.getAllByRole('button', { name: /^add to cart$/i })[1]);
    await waitFor(() => expect(headerCartLabel()).toBe('Cart, 2 items'));

    // 2. Open the mini cart, go to the cart page.
    await userEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /cart, 2 items/i }));
    const drawer = await waitFor(() => { const d = document.querySelector('dialog[open]'); expect(d).toBeTruthy(); return d; });
    await userEvent.click(within(drawer).getByRole('link', { name: /view cart/i, hidden: true }));
    await screen.findByRole('heading', { level: 1, name: /your cart/i }, { timeout: 20000 });
    expect(within(screen.getByRole('list', { name: /cart items/i })).getAllByRole('listitem')).toHaveLength(2);

    // 3. Apply a coupon.
    await userEvent.type(await screen.findByLabelText('Coupon code'), 'SAKHI10');
    await userEvent.click(screen.getByRole('button', { name: /^apply$/i }));
    await screen.findAllByText(/SAKHI10 applied/);

    // 4. Proceed to checkout and place the demo order.
    await userEvent.click(screen.getByRole('link', { name: /proceed to checkout \(demo\)/i }));
    await screen.findByRole('heading', { level: 1, name: /^checkout$/i }, { timeout: 20000 });
    await fillCheckout();
    await userEvent.click(placeButton());

    // 5. Demo confirmation, empty cart, saved order.
    await waitFor(() => expect(onConfirmation(router)).toBe(true), { timeout: 15000 });
    await screen.findByRole('heading', { level: 1, name: /demo order recorded/i }, { timeout: 20000 });
    expect(headerCartLabel()).toBe('Cart');
    expect(orders()).toHaveLength(1);
    expect(orders()[0].items).toHaveLength(2);
    expect(orders()[0].totals.couponCode).toBe('SAKHI10');
    expect(orders()[0].paymentStatus).toBe('NOT_COLLECTED');
  });
});
