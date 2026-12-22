import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { useCartStore } from '../../features/cart/cartStore.js';
import { useWishlistStore } from '../../features/wishlist/wishlistStore.js';
import { renderRoute, resetClientState } from '../../tests/renderRoute.jsx';
import { byId, headerCartLabel } from '../../tests/shopHelpers.js';

const saveToWishlist = (...ids) => ids.forEach((id) => useWishlistStore.getState().toggle(byId(id)));
const grid = () => screen.getByRole('list', { name: /wishlist items/i });

async function open() {
  const router = renderRoute('/wishlist');
  await screen.findByRole('heading', { level: 1, name: /your wishlist/i }, { timeout: 20000 });
  return router;
}

beforeEach(resetClientState);

describe('Wishlist page', () => {
  it('shows an empty state with a way to start browsing', async () => {
    await open();
    expect(screen.getByText(/your wishlist is empty/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /browse the shop/i })).toHaveAttribute('href', '/shop');
  });

  it('lists saved products with photo, seller, price and a demo-labelled rating', async () => {
    saveToWishlist('p02', 'p45');
    await open();
    await waitFor(() => expect(within(grid()).getAllByRole('article')).toHaveLength(2), { timeout: 20000 });
    expect(within(grid()).getByRole('link', { name: byId('p02').title })).toHaveAttribute('href', `/products/${byId('p02').slug}`);
    expect(within(grid()).getAllByText(/sample rating/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/saved in this browser only/i)).toBeInTheDocument();
  });

  it('persists across a refresh: the list is written to and restored from storage', async () => {
    saveToWishlist('p02');
    const saved = JSON.parse(localStorage.getItem('sakhi-cart:wishlist'));
    expect(saved.state.items.map((i) => i.productId)).toEqual(['p02']);
    // Simulate a refresh: wipe in-memory state, rehydrate from storage, then render.
    // Wiping the in-memory list also writes the empty list to storage, so keep a copy of what was saved
    // and put it back, as a browser refresh would find it.
    const raw = localStorage.getItem('sakhi-cart:wishlist');
    useWishlistStore.setState({ items: [] });
    localStorage.setItem('sakhi-cart:wishlist', raw);
    await useWishlistStore.persist.rehydrate();
    expect(useWishlistStore.getState().items).toHaveLength(1);
    await open();
    await waitFor(() => expect(within(grid()).getAllByRole('article')).toHaveLength(1), { timeout: 20000 });
  });

  it('moves an item to the cart: it appears in the cart, leaves the wishlist, and the header count updates', async () => {
    saveToWishlist('p02');
    await open();
    await userEvent.click(await screen.findByRole('button', { name: /^move to cart$/i }, { timeout: 20000 }));
    await waitFor(() => expect(useCartStore.getState().lines.map((l) => l.productId)).toEqual(['p02']));
    expect(useWishlistStore.getState().items).toHaveLength(0);
    expect(headerCartLabel()).toBe('Cart, 1 item');
    expect(await screen.findByText(/moved to your cart/i)).toBeInTheDocument();
    expect(await screen.findByText(/your wishlist is empty/i)).toBeInTheDocument();
  });

  it('asks for options before moving a product that has variants, and keeps it saved', async () => {
    saveToWishlist('p11');
    await open();
    await userEvent.click(await screen.findByRole('button', { name: /choose options/i }, { timeout: 20000 }));
    const dialog = await waitFor(() => { const d = document.querySelector('dialog[open]'); expect(d).toBeTruthy(); return d; });
    expect(within(dialog).getByRole('radio', { name: '2.4', hidden: true })).toBeInTheDocument();
    expect(useWishlistStore.getState().items).toHaveLength(1);
    expect(useCartStore.getState().lines).toHaveLength(0);
  });

  it('cannot move an out-of-stock item', async () => {
    saveToWishlist('p36');
    await open();
    const btn = await screen.findByRole('button', { name: /^out of stock$/i }, { timeout: 20000 });
    expect(btn).toBeDisabled();
  });

  it('removes an item with the heart button', async () => {
    saveToWishlist('p02', 'p45');
    await open();
    await userEvent.click(await screen.findByRole('button', { name: new RegExp(`remove ${byId('p02').title} from wishlist`, 'i') }, { timeout: 20000 }));
    await waitFor(() => expect(useWishlistStore.getState().items.map((i) => i.productId)).toEqual(['p45']));
    expect(await screen.findByText(/was removed from your wishlist/i)).toBeInTheDocument();
  });

  it('moves all available items, leaving ones that need options or are out of stock', async () => {
    saveToWishlist('p02', 'p11', 'p36');
    await open();
    await userEvent.click(await screen.findByRole('button', { name: /move all available to cart/i }, { timeout: 20000 }));
    await waitFor(() => expect(useCartStore.getState().lines.map((l) => l.productId)).toEqual(['p02']));
    expect(useWishlistStore.getState().items.map((i) => i.productId).sort()).toEqual(['p11', 'p36']);
    expect(await screen.findByText(/1 item moved to your cart\. 2 need your attention/i)).toBeInTheDocument();
  });

  it('clears the wishlist only after confirmation', async () => {
    saveToWishlist('p02', 'p45');
    await open();
    await userEvent.click(await screen.findByRole('button', { name: /^clear wishlist$/i }, { timeout: 20000 }));
    const dialog = await waitFor(() => { const d = document.querySelector('dialog[open]'); expect(d).toBeTruthy(); return d; });
    await userEvent.click(within(dialog).getByRole('button', { name: /cancel/i, hidden: true }));
    expect(useWishlistStore.getState().items).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: /^clear wishlist$/i }));
    const dialog2 = await waitFor(() => { const d = document.querySelector('dialog[open]'); expect(d).toBeTruthy(); return d; });
    await userEvent.click(within(dialog2).getByRole('button', { name: /^clear wishlist$/i, hidden: true }));
    await waitFor(() => expect(useWishlistStore.getState().items).toHaveLength(0));
  });
});

describe('Wishlist state elsewhere', () => {
  it('shows saved products as pressed hearts on listing pages, and the header count', async () => {
    saveToWishlist('p01');
    renderRoute('/shop');
    const heart = await screen.findByRole('button', { name: new RegExp(`remove ${byId('p01').title} from wishlist`, 'i') }, { timeout: 20000 });
    expect(heart).toHaveAttribute('aria-pressed', 'true');
    expect(within(screen.getByRole('banner')).getByRole('link', { name: /wishlist, 1 item/i })).toBeInTheDocument();
  });

  it('toggling a heart on a listing adds to the wishlist page and updates the count', async () => {
    const router = renderRoute('/shop');
    const [heart] = await screen.findAllByRole('button', { name: /^add .* to wishlist$/i }, { timeout: 20000 });
    await userEvent.click(heart);
    await waitFor(() => expect(useWishlistStore.getState().items).toHaveLength(1));
    expect(within(screen.getByRole('banner')).getByRole('link', { name: /wishlist, 1 item/i })).toBeInTheDocument();
    await router.navigate('/wishlist');
    await waitFor(() => expect(within(grid()).getAllByRole('article')).toHaveLength(1), { timeout: 20000 });
  });
});
