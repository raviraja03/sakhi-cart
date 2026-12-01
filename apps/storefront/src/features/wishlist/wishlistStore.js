import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { safeStorage } from '../../lib/safeStorage.js';

const snapshot = (p) => ({
  productId: p.id,
  slug: p.slug,
  title: p.title,
  sellerName: p.sellerName,
  pricePaise: p.pricePaise,
  comparePricePaise: p.comparePricePaise ?? null,
  art: p.art ?? null,
  stockStatus: p.stockStatus,
});

export const useWishlistStore = create(
  persist(
    (set, get) => ({
      items: [],
      has: (productId) => get().items.some((i) => i.productId === productId),
      /** Returns true when the product is now in the wishlist. */
      toggle(product) {
        const present = get().items.some((i) => i.productId === product.id);
        set((s) => ({
          items: present ? s.items.filter((i) => i.productId !== product.id) : [...s.items, snapshot(product)],
        }));
        return !present;
      },
      remove: (productId) => set((s) => ({ items: s.items.filter((i) => i.productId !== productId) })),
      clear: () => set({ items: [] }),
    }),
    {
      name: 'sakhi-cart:wishlist',
      version: 1,
      storage: createJSONStorage(() => safeStorage),
      partialize: (state) => ({ items: state.items }),
    },
  ),
);

export const selectWishlistCount = (s) => s.items.length;
