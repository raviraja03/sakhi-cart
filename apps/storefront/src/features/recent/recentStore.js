import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { safeStorage } from '../../lib/safeStorage.js';

export const MAX_RECENT = 12;

/** Pure: moves `id` to the front, removes duplicates, caps the list. */
export function pushRecent(ids, id) {
  return [id, ...ids.filter((x) => x !== id)].slice(0, MAX_RECENT);
}

/** Product ids the visitor has opened, most recent first. Stored only in this browser. */
export const useRecentStore = create(
  persist(
    (set) => ({
      ids: [],
      visit: (id) => set((s) => (s.ids[0] === id ? s : { ids: pushRecent(s.ids, id) })),
      clear: () => set({ ids: [] }),
    }),
    { name: 'sakhi-cart:recent', version: 1, storage: createJSONStorage(() => safeStorage), partialize: (s) => ({ ids: s.ids }) },
  ),
);
