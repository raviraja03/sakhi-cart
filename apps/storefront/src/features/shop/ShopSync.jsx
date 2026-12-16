import { useEffect, useRef } from 'react';
import { useToast } from '../../components/ui/toast/useToast.js';
import { useAuthStore } from '../auth/authStore.js';
import { useCartStore } from '../cart/cartStore.js';
import { useWishlistStore } from '../wishlist/wishlistStore.js';

/**
 * Keeps the server cart and wishlist in step with who is signed in (live catalogue only; mounted by the main layout).
 *  - Page load: restores the customer session first, so a signed-in customer never sees the guest cart flash by.
 *  - Guest: loads the guest cart (cookie).
 *  - Signed in (at load or after signing in): moves the guest cart into the customer's cart, and this browser's saved
 *    products into the customer's wishlist.
 *  - Signed out: the cart shown becomes the (empty) guest cart and the wishlist is cleared from this browser.
 * Problems from background cart or wishlist calls are shown once as a toast.
 */
export default function ShopSync() {
  const toast = useToast();
  const status = useAuthStore((s) => s.status);
  const restore = useAuthStore((s) => s.restore);
  const cartProblem = useCartStore((s) => s.problem);
  const wishlistProblem = useWishlistStore((s) => s.problem);
  const last = useRef(null);

  useEffect(() => { restore(); }, [restore]);

  useEffect(() => {
    if (status === 'loading' || status === 'off' || status === last.current) return;
    const previous = last.current;
    last.current = status;
    const cart = useCartStore.getState();
    const wishlist = useWishlistStore.getState();
    if (status === 'authenticated') {
      cart.merge().catch(() => cart.load().catch(() => toast.error('We could not load your cart. Please refresh the page.')));
      wishlist.connect().catch(() => toast.error('We could not load your wishlist. Please refresh the page.'));
    } else {
      if (previous === 'authenticated') wishlist.disconnect();
      cart.load().catch(() => toast.error('We could not load your cart. Please refresh the page.'));
    }
  }, [status, toast]);

  useEffect(() => {
    if (!cartProblem) return;
    toast.error(cartProblem.message);
    useCartStore.getState().clearProblem();
  }, [cartProblem, toast]);

  useEffect(() => {
    if (!wishlistProblem) return;
    toast.error(wishlistProblem.message);
    useWishlistStore.getState().clearProblem();
  }, [wishlistProblem, toast]);

  return null;
}
