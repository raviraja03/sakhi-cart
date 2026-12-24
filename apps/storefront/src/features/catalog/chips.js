import { formatINR } from '../../lib/format.js';
import { getT } from '../../i18n/useT.js';

const FACET_FOR = { category: 'categories', seller: 'sellers', craft: 'crafts', region: 'regions', material: 'materials', identity: 'identity' };

/** The visitor-language label of a facet option: seeded names by slug, identity marks by key, anything else as given. */
export function facetLabel(t, key, value, fallback) {
  if (key === 'category') return t.taxonomy('category', value, fallback);
  if (key === 'region') return t.taxonomy('region', value, fallback);
  if (key === 'craft') return t.taxonomy('craft', value, fallback);
  if (key === 'identity') return t.or(`product.provenance.${value}`, fallback);
  return fallback;
}

/** Builds the chip list from the active filters; labels come from the facet lists, in the visitor's language. */
export function buildChips(filters, facets, t = getT('en')) {
  const group = (k) => t(`catalog.active.groups.${k}`);
  const chips = [];
  for (const [key, facet] of Object.entries(FACET_FOR)) {
    for (const value of filters[key] ?? []) {
      const label = facetLabel(t, key, value, facets?.[facet]?.find((o) => o.value === value)?.label ?? value);
      chips.push({ id: `${key}:${value}`, group: group(key), label, remove: { type: 'toggle', key, value } });
    }
  }
  if (filters.min !== undefined || filters.max !== undefined) {
    const lo = filters.min !== undefined ? formatINR(filters.min * 100) : null;
    const hi = filters.max !== undefined ? formatINR(filters.max * 100) : null;
    const label = lo && hi ? t('catalog.active.priceRange', { lo, hi }) : lo ? t('catalog.active.priceFrom', { lo }) : t('catalog.active.priceTo', { hi });
    chips.push({ id: 'price', group: group('price'), label, remove: { type: 'price' } });
  }
  if (filters.inStock) chips.push({ id: 'stock', group: group('availability'), label: t('catalog.panel.inStockOnly'), remove: { type: 'stock' } });
  return chips;
}

