import { SORTS } from './query.js';

/**
 * URL <-> filter state for catalogue pages. The URL is the single source of truth, so every filtered view
 * is shareable, bookmarkable and works with the back button.
 *
 *   /shop?category=home-decor&category=gifts-lifestyle&region=rajasthan&min=500&max=2000&stock=1&sort=price-asc&page=2
 *
 * Prices are rupees in the URL (human readable) and paise in the API.
 */
export const LIST_KEYS = ['category', 'seller', 'craft', 'region', 'material', 'identity'];
export const SORT_LABELS = {
  relevance: 'Relevance',
  popularity: 'Popularity',
  newest: 'Newest',
  'price-asc': 'Price: low to high',
  'price-desc': 'Price: high to low',
};

const toNumber = (v) => {
  if (v === null || v === undefined || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
};

/** Parses URLSearchParams into a clean state object. Never throws on bad input. */
export function parseCatalogParams(searchParams) {
  const sp = searchParams instanceof URLSearchParams ? searchParams : new URLSearchParams(searchParams);
  const filters = {};
  for (const key of LIST_KEYS) {
    const values = [...new Set(sp.getAll(key).map((v) => v.trim()).filter(Boolean))];
    if (values.length) filters[key] = values;
  }
  let min = toNumber(sp.get('min'));
  let max = toNumber(sp.get('max'));
  if (min !== undefined && max !== undefined && min > max) [min, max] = [max, min];
  if (min !== undefined) filters.min = min;
  if (max !== undefined) filters.max = max;
  if (sp.get('stock') === '1') filters.inStock = true;

  const sort = SORTS.includes(sp.get('sort')) ? sp.get('sort') : undefined;
  const page = Math.max(toNumber(sp.get('page')) ?? 1, 1);
  const q = (sp.get('q') ?? '').trim();
  return { q, sort, page, filters };
}

/** Inverse of parseCatalogParams. Omits defaults so URLs stay short. */
export function serializeCatalogParams({ q, sort, page, filters = {} }) {
  const sp = new URLSearchParams();
  if (q) sp.set('q', q);
  for (const key of LIST_KEYS) (filters[key] ?? []).forEach((v) => sp.append(key, v));
  if (filters.min !== undefined) sp.set('min', String(filters.min));
  if (filters.max !== undefined) sp.set('max', String(filters.max));
  if (filters.inStock) sp.set('stock', '1');
  if (sort) sp.set('sort', sort);
  if (page && page > 1) sp.set('page', String(page));
  return sp;
}

/** Converts UI filters (rupees) into the API's filter parameters (paise). */
export function filtersToApi(filters = {}) {
  const api = {};
  for (const key of LIST_KEYS) if (filters[key]?.length) api[key] = filters[key];
  if (filters.min !== undefined) api.minPrice = filters.min * 100;
  if (filters.max !== undefined) api.maxPrice = filters.max * 100;
  if (filters.inStock) api.inStock = true;
  return api;
}

/** Number of individual active filters (each selected value counts once; a price range counts as one). */
export function countActiveFilters(filters = {}) {
  let n = 0;
  for (const key of LIST_KEYS) n += filters[key]?.length ?? 0;
  if (filters.min !== undefined || filters.max !== undefined) n += 1;
  if (filters.inStock) n += 1;
  return n;
}

/** Returns a new filters object with `value` toggled in the list for `key`. */
export function toggleFilterValue(filters, key, value) {
  const current = filters[key] ?? [];
  const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
  const copy = { ...filters };
  if (next.length) copy[key] = next;
  else delete copy[key];
  return copy;
}
