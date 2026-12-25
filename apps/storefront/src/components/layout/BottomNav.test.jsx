import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { useLangStore } from '../../i18n/langStore.js';
import { renderRoute, resetClientState } from '../../tests/renderRoute.jsx';
import { byId, seedCart } from '../../tests/shopHelpers.js';
import { activeItem, bottomNavHidden } from './bottomNavRoutes.js';

const T = { timeout: 20000 };

async function open(path) {
  const router = renderRoute(path);
  await screen.findByRole('heading', { level: 1 }, T);
  return { router, nav: screen.queryByRole('navigation', { name: 'Quick navigation' }) };
}

beforeEach(resetClientState);

describe('bottom navigation route rules', () => {
  it('marks the item each existing route belongs to', () => {
    expect(activeItem('/')).toBe('home');
    for (const p of ['/shop', '/category/home-decor', '/category/home-decor/lamps', '/collections/best-sellers', '/odop', '/gi-tag']) expect(activeItem(p), p).toBe('categories');
    expect(activeItem('/wishlist')).toBe('wishlist');
    for (const p of ['/account', '/account/orders/SC-1', '/sign-in', '/sign-up']) expect(activeItem(p), p).toBe('account');
    expect(activeItem('/cart')).toBe('cart');
    for (const p of ['/about', '/contact', '/products/x', '/sellers/x']) expect(activeItem(p), p).toBeNull();
  });

  it('is hidden on the product page, checkout and the seller portal, and shown on a seller shop page', () => {
    for (const p of ['/products/x', '/checkout', '/seller', '/seller/orders', '/admin/x']) expect(bottomNavHidden(p), p).toBe(true);
    for (const p of ['/', '/sellers/x', '/cart', '/account', '/shop']) expect(bottomNavHidden(p), p).toBe(false);
  });
});

describe('Bottom navigation', () => {
  it('links to the existing routes, with Categories as a button, and reserves its height', async () => {
    const { nav } = await open('/about');
    expect(nav).not.toBeNull();
    expect(within(nav).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
    expect(within(nav).getByRole('link', { name: 'Wishlist' })).toHaveAttribute('href', '/wishlist');
    expect(within(nav).getByRole('link', { name: 'Account' })).toHaveAttribute('href', '/account');
    expect(within(nav).getByRole('link', { name: 'Cart' })).toHaveAttribute('href', '/cart');
    expect(within(nav).getByRole('button', { name: 'Categories' })).toHaveAttribute('aria-haspopup', 'dialog');
    // An information page belongs to no item.
    expect(nav.querySelector('[aria-current="page"]')).toBeNull();
    expect(document.documentElement.getAttribute('data-bottom-bar')).toBe('nav');
  });

  it('marks the current item and shows the cart and wishlist counts in the names', async () => {
    seedCart([['p02', 2]]);
    const { nav } = await open('/wishlist');
    expect(within(nav).getByRole('link', { name: 'Wishlist' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Cart, 2 items' })).toHaveAttribute('href', '/cart');
  });

  it('opens a category sheet whose links go to the category pages, and closes it after a choice', async () => {
    const { router, nav } = await open('/about');
    await userEvent.click(within(nav).getByRole('button', { name: 'Categories' }));
    const sheet = await screen.findByRole('dialog', { name: 'Shop by category' }, T);
    expect(within(sheet).getByRole('link', { name: 'Shop All' })).toHaveAttribute('href', '/shop');
    const hrefs = within(sheet).getAllByRole('link').map((a) => a.getAttribute('href'));
    for (const href of ['/category/clothing-apparel', '/handmade', '/odop', '/gi-tag', '/shg-products']) expect(hrefs, href).toContain(href);
    await userEvent.click(within(sheet).getByRole('link', { name: 'GI Tag' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/gi-tag'), T);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Shop by category' })).toBeNull(), T);
    expect(within(screen.getByRole('navigation', { name: 'Quick navigation' })).getByRole('button', { name: 'Categories' })).toBeInTheDocument();
  });

  it('gives way to the purchase bar on a product page', async () => {
    await open(`/products/${byId('p02').slug}`);
    expect(screen.queryByRole('navigation', { name: 'Quick navigation' })).toBeNull();
    expect(document.documentElement.getAttribute('data-bottom-bar')).toBe('product');
  });

  it('is labelled in Hindi when Hindi is chosen', async () => {
    useLangStore.getState().setLang('hi');
    renderRoute('/about');
    const nav = await screen.findByRole('navigation', { name: 'त्वरित नेविगेशन' }, T);
    for (const name of ['होम', 'विशलिस्ट', 'खाता', 'कार्ट']) expect(within(nav).getByRole('link', { name }), name).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: 'श्रेणियाँ' })).toBeInTheDocument();
  });
});
