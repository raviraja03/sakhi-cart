import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { toWishlistItem, wishlistApi } from '../../data/api/shopApi.js';
import { safeStorage } from '../../lib/safeStorage.js';

/**
 * Saved products. Guests (and the demo) keep them in this browser. With the live catalogue a signed-in customer's
 * wishlist lives on the server, so it follows them across devices and sessions: ShopSync merges what this browser saved
 * into the account at sign-in (`remote` becomes true), every change is sent to the server, and signing out clears the
 * list from this browser.
 */
export const useWishlistStore = create(
  persist(
    (set, get) => {
      const sync = (call) => {
        if (!get().remote) return;
        call().catch(async (error) => {
          set({ problem: { id: Date.now(), message: error?.message ?? 'We could not update your wishlist. Please try again.' } });
          try { set({ items: await wishlistApi.list() }); } catch { /* keep what is shown */ }
        });
      };
      return {
        items: [],
        remote: false,
        problem: null,
        has: (productId) => get().items.some((i) => i.productId === productId),
        /** Returns true when the product is now in the wishlist. */
        toggle(product) {
          const present = get().items.some((i) => i.productId === product.id);
          set((s) => ({
            items: present ? s.items.filter((i) => i.productId !== product.id) : [...s.items, toWishlistItem(product)],
          }));
          sync(() => (present ? wishlistApi.remove(product.id) : wishlistApi.add(product.id)));
          return !present;
        },
        remove(productId) {
          set((s) => ({ items: s.items.filter((i) => i.productId !== productId) }));
          sync(() => wishlistApi.remove(productId));
        },
        clear() {
          const ids = get().items.map((i) => i.productId);
          set({ items: [] });
          sync(() => Promise.all(ids.map((id) => wishlistApi.remove(id))));
        },
        // Used by ShopSync.
        async connect() {
          // Items saved while browsing the demo data have demo ids (p01...), not real product ids: they are not sent.
          const local = get().items.map((i) => i.productId).filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));
          const items = await wishlistApi.merge(local);
          set({ items, remote: true });
        },
        disconnect: () => set({ items: [], remote: false }),
        clearProblem: () => set({ problem: null }),
      };
    },
    {
      name: 'sakhi-cart:wishlist',
      version: 1,
      storage: createJSONStorage(() => safeStorage),
      // A signed-in customer's list is on the server; only a guest's list is kept in this browser.
      partialize: (state) => ({ items: state.remote ? [] : state.items }),
    },
  ),
);

export const selectWishlistCount = (s) => s.items.length;
