import { useMemo } from 'react';
import { useProductsByIds } from './queries.js';

/**
 * Fresh catalogue data for the products in a cart / wishlist / order, keyed by id. Used for images (which are
 * looked up at render time rather than stored) and for current stock. Missing products are simply absent.
 */
export function useProductMap(ids) {
  const unique = useMemo(() => [...new Set(ids)].sort(), [ids]);
  const query = useProductsByIds(unique);
  const map = useMemo(() => new Map((query.data ?? []).map((p) => [p.id, p])), [query.data]);
  return { map, query };
}
