import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { safeStorage } from '../../lib/safeStorage.js';

export const MAX_DEMO_ORDERS = 5;

/**
 * DEMO orders, kept in this browser only so the confirmation page survives a refresh. Nothing is sent anywhere.
 * An order holds the delivery details the visitor typed, so the confirmation page offers "Clear demo data".
 */
export const useOrderStore = create(
  persist(
    (set) => ({
      orders: [],
      /** Idempotent: re-saving an order with an existing id replaces it rather than duplicating it. */
      save: (order) =>
        set((s) => ({ orders: [order, ...s.orders.filter((o) => o.id !== order.id)].slice(0, MAX_DEMO_ORDERS) })),
      clear: () => set({ orders: [] }),
    }),
    { name: 'sakhi-cart:demo-orders', version: 1, storage: createJSONStorage(() => safeStorage), partialize: (s) => ({ orders: s.orders }) },
  ),
);
