import { useCallback } from 'react';
import { useToast } from '../../components/ui/toast/useToast.js';
import { useCartStore } from '../cart/cartStore.js';
import { useWishlistStore } from '../wishlist/wishlistStore.js';

/** Cart and wishlist actions with user feedback. One place so every card behaves the same. */
export function useShopActions() {
  const toast = useToast();
  const add = useCartStore((s) => s.add);
  const toggle = useWishlistStore((s) => s.toggle);

  const addToCart = useCallback(
    (product, quantity = 1, selection = null) => {
      const status = add(product, quantity, selection);
      const detail = selection ? ` (${Object.values(selection).join(', ')})` : '';
      if (status === 'unavailable') toast.error('This item is out of stock right now.', { title: product.title });
      else if (status === 'capped') toast.info('You have reached the maximum quantity available for this item.', { title: product.title });
      else toast.success(status === 'updated' ? `Quantity updated in your cart${detail}.` : `Added to your cart${detail}.`, { title: product.title });
      return status;
    },
    [add, toast],
  );

  const toggleWishlist = useCallback(
    (product) => {
      const nowSaved = toggle(product);
      toast.success(nowSaved ? 'Saved to your wishlist.' : 'Removed from your wishlist.', { title: product.title });
      return nowSaved;
    },
    [toggle, toast],
  );

  return { addToCart, toggleWishlist };
}
