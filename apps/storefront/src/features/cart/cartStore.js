import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { liveData } from '../../data/api/source.js';
import { cartApi, fromServerCart } from '../../data/api/shopApi.js';
import { safeStorage } from '../../lib/safeStorage.js';
import { addLine, countItems, maxQuantityFor, removeLine, savingsPaise, setLineQuantity, subtotalPaise, variantLabel } from './cartLogic.js';
import { normalizeCode } from './pricing.js';

/**
 * The cart, with one interface for both data sources: lines, add / setQuantity / remove / clear, and the coupon code.
 *
 * Demo data: kept in this browser only (localStorage). Lines hold stable ids and a price snapshot for display. They
 * deliberately do NOT store image URLs: those are content-hashed by the build and would break for a returning visitor
 * after the next deploy. Images are looked up fresh by product id wherever they are shown.
 *
 * Live catalogue: the cart lives on the server (a guest cart by cookie, or the signed-in customer's cart), so it survives
 * devices and sign-in. Changes show at once (optimistic) and the server's answer, with re-checked prices and stock,
 * then replaces the lines. Nothing is kept in localStorage. features/shop/ShopSync.jsx loads and merges it.
 */

const COUPON_KEY = 'sakhi-cart:coupon';

/** The variant a product + selection refers to, with what the browser knows of its price and stock. */
export function resolveVariant(product, selection = null) {
  if (product.skus?.length) {
    const sku = selection && Object.keys(selection).length
      ? product.skus.find((s) => Object.entries(selection).every(([k, v]) => s.options?.[k] === v))
      : product.skus.find((s) => s.isDefault) ?? product.skus[0];
    if (!sku) return null;
    return { variantId: sku.id, pricePaise: sku.priceMinor, comparePricePaise: sku.compareAtPriceMinor ?? null, maxQuantity: sku.inStock === false ? 0 : sku.maxQuantity ?? maxQuantityFor(product) };
  }
  if (!product.defaultVariantId) return null;
  return { variantId: product.defaultVariantId, pricePaise: product.pricePaise, comparePricePaise: product.comparePricePaise ?? null, maxQuantity: maxQuantityFor(product) };
}

function demoCart(set) {
  return {
    lines: [],
    couponCode: '',
    notices: [],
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
    dismissNotices: () => set({ notices: [] }),
  };
}

function liveCart(set, get) {
  /** Applies the server's cart; a failed call reloads it and reports the problem once (ShopSync shows it). */
  const apply = (cart) => set({ ...fromServerCart(cart), ready: true });
  const fail = (error) => {
    set({ problem: { id: Date.now(), message: error?.message ?? 'We could not update your cart. Please try again.' } });
    return cartApi.get().then(apply).catch(() => {});
  };
  const savedCoupon = () => {
    try { return safeStorage.getItem(COUPON_KEY) ?? ''; } catch { return ''; }
  };
  const saveCoupon = (code) => {
    try { if (code) safeStorage.setItem(COUPON_KEY, code); else safeStorage.removeItem(COUPON_KEY); } catch { /* storage unavailable */ }
  };

  return {
    lines: [],
    couponCode: savedCoupon(),
    notices: [],
    ready: false,
    problem: null,
    // The server's own totals and coupon for this cart (live catalogue): what checkout will charge, before delivery.
    serverTotals: null,
    serverCoupon: null,
    add(product, quantity = 1, selection = null) {
      const variant = resolveVariant(product, selection);
      if (!variant || variant.maxQuantity === 0) return 'unavailable';
      const existing = get().lines.find((l) => l.lineId === variant.variantId);
      const wanted = (existing?.quantity ?? 0) + quantity;
      const next = Math.min(wanted, variant.maxQuantity);
      const status = next < wanted ? 'capped' : existing ? 'updated' : 'added';
      const options = selection && Object.keys(selection).length ? selection : null;
      set((s) => ({
        lines: existing
          ? s.lines.map((l) => (l.lineId === variant.variantId ? { ...l, quantity: next } : l))
          : [...s.lines, {
            lineId: variant.variantId, variantId: variant.variantId, productId: product.id, slug: product.slug, title: product.title, sellerName: product.sellerName,
            pricePaise: variant.pricePaise, comparePricePaise: variant.comparePricePaise, art: product.art ?? null, selection: options, variantLabel: variantLabel(options),
            maxQuantity: variant.maxQuantity, quantity: next, status: 'available',
          }],
      }));
      if (next > (existing?.quantity ?? 0)) {
        cartApi.add(variant.variantId, next - (existing?.quantity ?? 0))
          .then((res) => {
            apply(res.cart);
            if (res.status === 'capped' && status !== 'capped') set({ problem: { id: Date.now(), message: 'Fewer are available than you asked for, so your cart has the most we can send.' } });
          })
          .catch(fail);
      }
      return status;
    },
    setQuantity(lineId, quantity) {
      const q = Math.max(0, Math.floor(quantity));
      set((s) => ({ lines: q === 0 ? s.lines.filter((l) => l.lineId !== lineId) : s.lines.map((l) => (l.lineId === lineId ? { ...l, quantity: Math.min(q, l.maxQuantity) } : l)) }));
      cartApi.setQuantity(lineId, q).then(apply).catch(fail);
    },
    remove(lineId) {
      set((s) => ({ lines: s.lines.filter((l) => l.lineId !== lineId) }));
      cartApi.remove(lineId).then(apply).catch(fail);
    },
    clear() {
      set({ lines: [], couponCode: '', notices: [] });
      saveCoupon('');
      cartApi.clear().catch(fail);
    },
    applyCoupon: (code) => { const c = normalizeCode(code); saveCoupon(c); set({ couponCode: c }); },
    removeCoupon: () => { saveCoupon(''); set({ couponCode: '' }); },
    dismissNotices: () => set({ notices: [] }),
    /** Puts a coupon on the server cart. Rejects with the server's reason when it does not apply. */
    applyServerCoupon: (code) => cartApi.applyCoupon(code).then(apply),
    removeServerCoupon: () => cartApi.removeCoupon().then(apply).catch(fail),
    // Used by ShopSync.
    load: () => cartApi.get().then(apply),
    merge: () => cartApi.merge().then((res) => apply(res.cart)),
    clearProblem: () => set({ problem: null }),
  };
}

export const useCartStore = liveData
  ? create(liveCart)
  : create(
    persist(demoCart, {
      name: 'sakhi-cart:cart',
      // v2: lines gained lineId / selection / variantLabel.  v3: coupon code added; image snapshots removed.
      version: 3,
      migrate: (state) => ({
        couponCode: state?.couponCode ?? '',
        lines: (state?.lines ?? []).map(({ image: _image, ...l }) => ({ selection: null, variantLabel: '', ...l, lineId: l.lineId ?? l.productId })),
      }),
      storage: createJSONStorage(() => safeStorage),
      partialize: (state) => ({ lines: state.lines, couponCode: state.couponCode }),
    }),
  );

/** Lines that can be bought now (the server marks the others; demo lines have no status). */
const buyable = (lines) => lines.filter((l) => !l.status || l.status === 'available');
export const selectCartCount = (s) => countItems(buyable(s.lines));
export const selectCartSubtotal = (s) => subtotalPaise(buyable(s.lines));
export const selectCartSavings = (s) => savingsPaise(buyable(s.lines));
export const buyableLines = buyable;
