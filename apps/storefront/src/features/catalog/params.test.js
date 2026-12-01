import { describe, expect, it } from 'vitest';
import { countActiveFilters, filtersToApi, parseCatalogParams, serializeCatalogParams, toggleFilterValue } from './params.js';

describe('parseCatalogParams', () => {
  it('reads repeated list filters, de-duplicates and trims', () => {
    const s = parseCatalogParams('category=home-decor&category=gifts-lifestyle&category=home-decor&region=%20rajasthan%20');
    expect(s.filters.category).toEqual(['home-decor', 'gifts-lifestyle']);
    expect(s.filters.region).toEqual(['rajasthan']);
  });

  it('reads price in rupees, swaps an inverted range and drops invalid numbers', () => {
    expect(parseCatalogParams('min=500&max=2000').filters).toMatchObject({ min: 500, max: 2000 });
    expect(parseCatalogParams('min=2000&max=500').filters).toMatchObject({ min: 500, max: 2000 });
    const bad = parseCatalogParams('min=abc&max=-5');
    expect(bad.filters.min).toBeUndefined();
    expect(bad.filters.max).toBeUndefined();
  });

  it('validates sort and page, never throwing on garbage', () => {
    expect(parseCatalogParams('sort=price-asc').sort).toBe('price-asc');
    expect(parseCatalogParams('sort=<script>').sort).toBeUndefined();
    expect(parseCatalogParams('page=0').page).toBe(1);
    expect(parseCatalogParams('page=-3').page).toBe(1);
    expect(parseCatalogParams('page=x').page).toBe(1);
    expect(parseCatalogParams('page=4').page).toBe(4);
  });

  it('reads the in-stock flag and the search query', () => {
    const s = parseCatalogParams('stock=1&q=%20saree%20');
    expect(s.filters.inStock).toBe(true);
    expect(s.q).toBe('saree');
    expect(parseCatalogParams('stock=0').filters.inStock).toBeUndefined();
  });
});

describe('serializeCatalogParams', () => {
  it('round-trips and omits defaults so URLs stay short', () => {
    const state = { q: 'saree', sort: 'newest', page: 3, filters: { category: ['a', 'b'], region: ['rajasthan'], material: ['cotton'], min: 100, max: 900, inStock: true } };
    const sp = serializeCatalogParams(state);
    expect(parseCatalogParams(sp)).toEqual(state);
    expect(serializeCatalogParams({ page: 1, filters: {} }).toString()).toBe('');
  });
});

describe('filters helpers', () => {
  it('converts rupees to paise for the API', () => {
    expect(filtersToApi({ min: 500, max: 2000, inStock: true, region: ['rajasthan'] })).toEqual({ minPrice: 50000, maxPrice: 200000, inStock: true, region: ['rajasthan'] });
    expect(filtersToApi({})).toEqual({});
  });

  it('counts each selected value once and a price range as one', () => {
    expect(countActiveFilters({ category: ['a', 'b'], region: ['r'], min: 1, max: 9, inStock: true })).toBe(5);
    expect(countActiveFilters({})).toBe(0);
  });

  it('toggles a value on and off without mutating, and removes empty groups', () => {
    const start = { region: ['rajasthan'] };
    const added = toggleFilterValue(start, 'region', 'gujarat');
    expect(added.region).toEqual(['rajasthan', 'gujarat']);
    expect(start.region).toEqual(['rajasthan']);
    const removed = toggleFilterValue(toggleFilterValue(start, 'region', 'rajasthan'), 'region', 'nothing');
    expect(removed.region).toEqual(['nothing']);
    expect('region' in toggleFilterValue(start, 'region', 'rajasthan')).toBe(false);
  });
});
