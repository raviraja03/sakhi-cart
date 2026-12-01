import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { countActiveFilters, parseCatalogParams, serializeCatalogParams, toggleFilterValue } from './params.js';

/**
 * Reads catalogue state from the URL and returns setters that write it back.
 * Changing any filter or the sort resets to page 1. Filter and sort changes replace the history entry
 * (so Back leaves the listing); page changes push one (so Back returns to the previous page).
 */
export function useCatalogParams({ fixedQuery } = {}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const key = searchParams.toString();
  const state = useMemo(() => {
    const parsed = parseCatalogParams(new URLSearchParams(key));
    return fixedQuery !== undefined ? { ...parsed, q: fixedQuery } : parsed;
  }, [key, fixedQuery]);

  const commit = useCallback(
    (next, { replace = true } = {}) => setSearchParams(serializeCatalogParams(next), { replace }),
    [setSearchParams],
  );

  const toggle = useCallback((filterKey, value) => commit({ ...state, page: 1, filters: toggleFilterValue(state.filters, filterKey, value) }), [commit, state]);
  const setPrice = useCallback(
    (min, max) => {
      const filters = { ...state.filters };
      delete filters.min;
      delete filters.max;
      if (min !== undefined) filters.min = min;
      if (max !== undefined) filters.max = max;
      commit({ ...state, page: 1, filters });
    },
    [commit, state],
  );
  const setInStock = useCallback((on) => {
    const filters = { ...state.filters };
    if (on) filters.inStock = true; else delete filters.inStock;
    commit({ ...state, page: 1, filters });
  }, [commit, state]);
  const setSort = useCallback((sort) => commit({ ...state, page: 1, sort }), [commit, state]);
  const setPage = useCallback((page) => commit({ ...state, page }, { replace: false }), [commit, state]);
  const clearAll = useCallback(() => commit({ q: state.q, sort: state.sort, page: 1, filters: {} }), [commit, state]);
  const clearGroup = useCallback((filterKeys) => {
    const filters = { ...state.filters };
    filterKeys.forEach((k) => delete filters[k]);
    commit({ ...state, page: 1, filters });
  }, [commit, state]);

  return {
    ...state,
    activeCount: countActiveFilters(state.filters),
    toggle, setPrice, setInStock, setSort, setPage, clearAll, clearGroup,
  };
}
