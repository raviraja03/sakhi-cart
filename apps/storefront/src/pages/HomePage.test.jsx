import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createMemoryRouter, matchRoutes } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { createQueryClient } from '../app/queryClient.js';
import { routes } from '../app/routes.jsx';
import ToastProvider from '../components/ui/toast/ToastProvider.jsx';
import { useCartStore } from '../features/cart/cartStore.js';
import { useWishlistStore } from '../features/wishlist/wishlistStore.js';

function renderHome(path = '/') {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return router;
}

async function homeReady() {
  // Wait for the slowest data-driven sections to finish loading.
  await screen.findByRole('heading', { name: /made by women/i }, { timeout: 15000 });
  await screen.findAllByRole('button', { name: /^add to cart$/i }, { timeout: 15000 });
  await screen.findByText(/sample seller groups/i, {}, { timeout: 15000 });
  await screen.findAllByRole('link', { name: /explore products/i }, { timeout: 15000 });
}

beforeEach(() => {
  useCartStore.setState({ lines: [] });
  useWishlistStore.setState({ items: [] });
});

describe('Homepage', () => {
  it('renders all 19 requested sections', async () => {
    renderHome();
    await homeReady();

    // 1 announcement, 2 header, 19 footer (landmarks)
    expect(screen.getByRole('button', { name: /dismiss announcement/i })).toBeInTheDocument();
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();

    const headings = [
      /made by women/i, // 3 hero
      /shop by category/i, // 4
      /know exactly what you are buying/i, // 5
      /best sellers/i, // 6
      /regional treasures/i, // 7
      /meet our sakhis/i, // 8
      /new arrivals/i, // 9
      /gifts that carry a story/i, // 10
      /commerce that puts women makers first/i, // 11
      /how sakhi cart works/i, // 12
      /demo catalogue at a glance/i, // 13
      /what customers say/i, // 14
      /stories from the craft/i, // 15
      /become a seller/i, // 16
      /gifting for teams and events/i, // 17
      /new makers, new stories/i, // 18
    ];
    for (const name of headings) {
      expect(screen.getAllByRole('heading', { name }).length, String(name)).toBeGreaterThan(0);
    }
  });

  it('shows the eight requested categories and four identity cards', async () => {
    renderHome();
    await homeReady();
    const categoriesSection = screen.getByRole('region', { name: /shop by category/i });
    for (const name of ['Clothing & Apparel', 'Jewellery & Accessories', 'Home Decor', 'Kitchen & Dining', 'Handicrafts', 'Beauty & Personal Care', 'Bags & Accessories', 'Gifts & Lifestyle']) {
      expect(within(categoriesSection).getByText(name)).toBeInTheDocument();
    }
    const identity = screen.getByRole('region', { name: /know exactly what you are buying/i });
    for (const name of ['Handmade', 'ODOP', 'GI Tagged', 'SHG Products']) {
      expect(within(identity).getByRole('heading', { name })).toBeInTheDocument();
    }
  });

  it('labels all illustrative content as demo', async () => {
    renderHome();
    await homeReady();
    expect(screen.getByText(/not real platform data/i)).toBeInTheDocument();
    expect(screen.getByText(/sample testimonials written for the demo/i)).toBeInTheDocument();
    expect(screen.getAllByText('Sample').length).toBeGreaterThanOrEqual(3);
    expect(screen.getAllByText('Sample group').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Demo').length).toBeGreaterThan(0);
  });

  it('every internal link on the page resolves to a real route (no 404s)', async () => {
    renderHome();
    await homeReady();
    const hrefs = [...new Set([...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')))];
    const internal = hrefs.filter((h) => h.startsWith('/'));
    expect(internal.length).toBeGreaterThan(60);

    const broken = internal.filter((href) => {
      const matches = matchRoutes(routes, href.split('?')[0].split('#')[0]);
      return !matches || matches.at(-1).route.path === '*';
    });
    expect(broken).toEqual([]);

    // Required primary destinations are all linked from the page.
    for (const required of ['/shop', '/handmade', '/odop', '/gi-tag', '/shg-products', '/meet-our-sakhis', '/corporate-enquiry', '/become-a-seller', '/about', '/contact', '/faq', '/shipping-policy', '/returns-and-exchange', '/refund-policy', '/privacy-policy', '/terms', '/wishlist']) {
      expect(internal, required).toContain(required);
    }
  });

  it('add to cart updates the live header count and persists to the store', async () => {
    renderHome();
    await homeReady();
    const header = screen.getByRole('banner');
    expect(within(header).getByRole('button', { name: /^cart$/i })).toBeInTheDocument();

    const [first] = await screen.findAllByRole('button', { name: /^add to cart$/i });
    await userEvent.click(first);
    await waitFor(() => expect(within(header).getByRole('button', { name: /cart, 1 item/i })).toBeInTheDocument());
    expect(useCartStore.getState().lines).toHaveLength(1);
    expect(await screen.findByText(/added to your cart/i)).toBeInTheDocument();
  });

  it('wishlist toggles, counts and un-toggles', async () => {
    renderHome();
    await homeReady();
    const header = screen.getByRole('banner');
    const [firstHeart] = await screen.findAllByRole('button', { name: /^add .* to wishlist$/i });
    await userEvent.click(firstHeart);
    await waitFor(() => expect(within(header).getByRole('link', { name: /wishlist, 1 item/i })).toBeInTheDocument());
    const [saved] = await screen.findAllByRole('button', { name: /^remove .* from wishlist$/i });
    expect(saved).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(saved);
    await waitFor(() => expect(useWishlistStore.getState().items).toHaveLength(0));
  });

  it('opens the mini cart from the header and lets you change quantity and remove', async () => {
    renderHome();
    await homeReady();
    const [first] = await screen.findAllByRole('button', { name: /^add to cart$/i });
    await userEvent.click(first);
    const header = screen.getByRole('banner');
    await userEvent.click(await within(header).findByRole('button', { name: /cart, 1 item/i }));
    const dialog = await screen.findByRole('dialog', { name: /your cart/i, hidden: true });
    await userEvent.click(within(dialog).getByRole('button', { name: /increase quantity of/i, hidden: true }));
    await waitFor(() => expect(useCartStore.getState().lines[0].quantity).toBe(2));
    await userEvent.click(within(dialog).getByRole('button', { name: /remove .* from cart/i, hidden: true }));
    await waitFor(() => expect(useCartStore.getState().lines).toHaveLength(0));
    expect(within(dialog).getByText(/your cart is empty/i)).toBeInTheDocument();
  });

  it('quick view opens with product details and can add to cart', async () => {
    renderHome();
    await homeReady();
    const [qv] = await screen.findAllByRole('button', { name: /^quick view:/i });
    await userEvent.click(qv);
    // The page holds several <dialog>s (menu, cart, quick view); only the quick view is open.
    await waitFor(() => expect(document.querySelectorAll('dialog[open]')).toHaveLength(1));
    const dialog = document.querySelector('dialog[open]');
    expect(within(dialog).getByRole('link', { name: /view full details/i, hidden: true })).toHaveAttribute('href', expect.stringMatching(/^\/products\//));
    await userEvent.click(within(dialog).getByRole('button', { name: /^add to cart$/i, hidden: true }));
    await waitFor(() => expect(useCartStore.getState().lines).toHaveLength(1));
  });

  it('navigates from a header search to /search', async () => {
    const router = renderHome();
    await homeReady();
    const header = screen.getByRole('banner');
    const box = within(header).getAllByRole('combobox')[0];
    await userEvent.type(box, 'saree{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/search'));
    expect(router.state.location.search).toBe('?q=saree');
  });
});

describe('Newsletter form', () => {
  async function openForm() {
    renderHome();
    await homeReady();
    return screen.getByRole('region', { name: /new makers, new stories/i });
  }

  it('validates email and requires explicit consent', async () => {
    const section = await openForm();
    await userEvent.click(within(section).getByRole('button', { name: /subscribe/i }));
    expect(await within(section).findByText(/enter your email address/i)).toBeInTheDocument();

    await userEvent.type(within(section).getByLabelText(/email address/i), 'not-an-email');
    await userEvent.click(within(section).getByRole('button', { name: /subscribe/i }));
    expect(await within(section).findByText(/enter a valid email address/i)).toBeInTheDocument();

    await userEvent.clear(within(section).getByLabelText(/email address/i));
    await userEvent.type(within(section).getByLabelText(/email address/i), 'asha@example.com');
    await userEvent.click(within(section).getByRole('button', { name: /subscribe/i }));
    expect(await within(section).findByText(/tick the box to agree/i)).toBeInTheDocument();
    expect(within(section).getByRole('checkbox')).not.toBeChecked(); // never pre-ticked
  });

  it('shows an honest demo success state and does not store anything', async () => {
    const section = await openForm();
    await userEvent.type(within(section).getByLabelText(/email address/i), 'asha@example.com');
    await userEvent.click(within(section).getByRole('checkbox'));
    await userEvent.click(within(section).getByRole('button', { name: /subscribe/i }));
    expect(await within(section).findByText(/nothing was sent or stored/i)).toBeInTheDocument();
    expect(localStorage.getItem('asha@example.com')).toBeNull();
  });
});
