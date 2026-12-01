import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { safeStorage } from '../../lib/safeStorage.js';
import { addLine, countItems, removeLine, savingsPaise, setLineQuantity, subtotalPaise } from './cartLogic.js';
import { normalizeCode } from './pricing.js';

/**
 * Cart + applied coupon code, persisted in this browser only.
 *
 * Lines hold stable ids and a price snapshot for display. They deliberately do NOT store image URLs: those are
 * content-hashed by the build and would break for a returning visitor after the next deploy. Images are looked up
 * fresh by product id wherever they are shown.
 */
export const useCartStore = create(
  persist(
    (set) => ({
      lines: [],
      couponCode: '',
      /** Returns the status string so callers can show the right message. */
      add(product, quantity = 1, selection = null) {
        let status = 'added';
        set((state) => {
          const result = addLine(state.lines, product, quantity, selection);
          status = result.status;
          return { lines: result.lines };
        });
        return status;
      },
      setQuantity: (lineId, quantity) => set((s) => ({ lines: setLineQuantity(s.lines, lineId, quantity) })),
      remove: (lineId) => set((s) => ({ lines: removeLine(s.lines, lineId) })),
      /** Empties the cart and forgets the coupon. */
      clear: () => set({ lines: [], couponCode: '' }),
      applyCoupon: (code) => set({ couponCode: normalizeCode(code) }),
      removeCoupon: () => set({ couponCode: '' }),
    }),
    {
      name: 'sakhi-cart:cart',
      // v2: lines gained lineId / selection / variantLabel.  v3: coupon code added; image snapshots removed.
      version: 3,
      migrate: (state) => ({
        couponCode: state?.couponCode ?? '',
        lines: (state?.lines ?? []).map(({ image: _image, ...l }) => ({ selection: null, variantLabel: '', ...l, lineId: l.lineId ?? l.productId })),
      }),
      storage: createJSONStorage(() => safeStorage),
      partialize: (state) => ({ lines: state.lines, couponCode: state.couponCode }),
    },
  ),
);

export const selectCartCount = (s) => countItems(s.lines);
export const selectCartSubtotal = (s) => subtotalPaise(s.lines);
export const selectCartSavings = (s) => savingsPaise(s.lines);
