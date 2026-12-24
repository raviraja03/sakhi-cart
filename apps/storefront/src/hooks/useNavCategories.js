import { useMemo } from 'react';
import { categories as builtIn } from '../constants/navigation.js';
import { catalogueSource } from '../data/api/catalog.js';
import { useCategories } from './queries.js';

/**
 * Top-level categories for the menus. With the live catalogue they come from the API (cached with the rest of the
 * catalogue queries), so a category the admin hides or adds is reflected; the built-in list is shown while that loads or
 * if it fails, so the menu never waits on the network.
 */
export function useNavCategories() {
  const query = useCategories();
  return useMemo(() => {
    if (catalogueSource !== 'api' || !query.data) return builtIn;
    return query.data.map(({ name, slug }) => ({ name, slug, labelKey: `taxonomy.category.${slug}`, to: `/category/${slug}` }));
  }, [query.data]);
}
