import { render } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { createQueryClient } from '../app/queryClient.js';
import { routes } from '../app/routes.jsx';
import ToastProvider from '../components/ui/toast/ToastProvider.jsx';
import { resetPlacedOrders } from '../data/api/checkout.js';
import { useCartStore } from '../features/cart/cartStore.js';
import { useOrderStore } from '../features/orders/orderStore.js';
import { useRecentStore } from '../features/recent/recentStore.js';
import { useWishlistStore } from '../features/wishlist/wishlistStore.js';

/** Renders the real route tree (layout, header, lazy pages) at `path`. Returns the router for assertions. */
export function renderRoute(path = '/') {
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

/** Resets all persisted client state so tests do not leak into each other. */
export function resetClientState() {
  useCartStore.setState({ lines: [], couponCode: '' });
  useWishlistStore.setState({ items: [] });
  useRecentStore.setState({ ids: [] });
  useOrderStore.setState({ orders: [] });
  resetPlacedOrders();
  window.history.replaceState({}, '', '/');
}

/** First price (in rupees) shown in a product card. */
export function priceOf(article) {
  const m = article.textContent.match(/₹([\d,]+(?:\.\d+)?)/);
  return m ? Number(m[1].replace(/,/g, '')) : NaN;
}
