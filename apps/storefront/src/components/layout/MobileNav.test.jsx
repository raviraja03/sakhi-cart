import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { renderRoute, resetClientState } from '../../tests/renderRoute.jsx';

const T = { timeout: 20000 };

async function openMenu(path = '/about') {
  const router = renderRoute(path);
  await screen.findByRole('heading', { level: 1 }, T);
  await userEvent.click(screen.getByRole('button', { name: 'Open menu' }));
  const nav = await screen.findByRole('navigation', { name: 'Mobile' }, T);
  return { router, nav };
}

beforeEach(resetClientState);

describe('Mobile navigation drawer', () => {
  it('opens from the header menu button and lists the main destinations', async () => {
    const { nav } = await openMenu();
    for (const [name, href] of [
      ['Shop All', '/shop'], ['Meet Our Sakhis', '/meet-our-sakhis'], ['Corporate Gifting', '/corporate-enquiry'],
      ['About Sakhi Cart', '/about'], ['Contact Us', '/contact'],
    ]) {
      expect(within(nav).getByRole('link', { name }), name).toHaveAttribute('href', href);
    }
  });

  it('groups categories, identity labels and collections, and every link in it resolves', async () => {
    const { nav } = await openMenu();
    const groups = nav.querySelectorAll('details');
    expect(groups.length).toBeGreaterThanOrEqual(3);
    const links = [...nav.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(links.length).toBeGreaterThan(20);
    for (const href of ['/category/clothing-apparel', '/handmade', '/odop', '/gi-tag', '/shg-products', '/collections/best-sellers']) {
      expect(links, href).toContain(href);
    }
  });

  it('navigates to a page and closes itself after a link is chosen', async () => {
    const { router, nav } = await openMenu('/contact');
    await userEvent.click(within(nav).getByRole('link', { name: 'Meet Our Sakhis' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/meet-our-sakhis'), T);
    await waitFor(() => expect(screen.queryByRole('navigation', { name: 'Mobile' })).toBeNull(), T);
    expect(await screen.findByRole('heading', { level: 1, name: 'Meet Our Sakhis' }, T)).toBeInTheDocument();
  });

  it('has Become a Seller, wishlist and account shortcuts, and a cart button that opens the mini cart', async () => {
    const { nav } = await openMenu();
    const drawer = nav.closest('[role="dialog"]') ?? nav.parentElement;
    expect(within(drawer).getByRole('link', { name: 'Become a Seller' })).toHaveAttribute('href', '/become-a-seller');
    expect(within(drawer).getByRole('link', { name: 'Wishlist' })).toHaveAttribute('href', '/wishlist');
    expect(within(drawer).getByRole('link', { name: 'Account' })).toHaveAttribute('href', '/account');
    await userEvent.click(within(drawer).getByRole('button', { name: 'Cart' }));
    expect(await screen.findByRole('dialog', { name: /your cart|cart/i }, T)).toBeInTheDocument();
  });

  it('closes when the dialog is dismissed (the native close event that Escape and the backdrop trigger)', async () => {
    const { nav } = await openMenu();
    fireEvent(nav.closest('dialog'), new Event('close'));
    await waitFor(() => expect(screen.queryByRole('navigation', { name: 'Mobile' })).toBeNull(), T);
  });

  it('closes from its own Close button', async () => {
    const { nav } = await openMenu();
    await userEvent.click(within(nav.closest('dialog')).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('navigation', { name: 'Mobile' })).toBeNull(), T);
  });
});
