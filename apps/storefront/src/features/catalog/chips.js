import { formatINR } from '../../lib/format.js';

const FACET_FOR = { category: 'categories', seller: 'sellers', craft: 'crafts', region: 'regions', material: 'materials', identity: 'identity' };
const GROUP_LABEL = { category: 'Category', seller: 'Seller', craft: 'Craft', region: 'Region', material: 'Material', identity: 'Type' };

/** Builds the chip list from the active filters; labels come from the facet lists. */
export function buildChips(filters, facets) {
  const chips = [];
  for (const [key, facet] of Object.entries(FACET_FOR)) {
    for (const value of filters[key] ?? []) {
      const label = facets?.[facet]?.find((o) => o.value === value)?.label ?? value;
      chips.push({ id: `${key}:${value}`, group: GROUP_LABEL[key], label, remove: { type: 'toggle', key, value } });
    }
  }
  if (filters.min !== undefined || filters.max !== undefined) {
    const lo = filters.min !== undefined ? formatINR(filters.min * 100) : null;
    const hi = filters.max !== undefined ? formatINR(filters.max * 100) : null;
    const label = lo && hi ? `${lo} to ${hi}` : lo ? `${lo} and above` : `Up to ${hi}`;
    chips.push({ id: 'price', group: 'Price', label, remove: { type: 'price' } });
  }
  if (filters.inStock) chips.push({ id: 'stock', group: 'Availability', label: 'In stock only', remove: { type: 'stock' } });
  return chips;
}

