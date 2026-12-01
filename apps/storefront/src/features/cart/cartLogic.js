/**
 * Pure cart logic (no React, no storage) so it can be unit tested.
 *
 * Lines snapshot the product at add-time. In Milestone 2 the server re-validates price, status and stock
 * on every cart update and at checkout (TRD §5.4); the browser snapshot is for display only.
 *
 * A line is identified by `lineId`: the product id, plus the chosen variant options when there are any, so
 * the same product in two sizes is two lines.
 */
export const MAX_PER_LINE = 10;
export const LOW_STOCK_CAP = 3;

export function maxQuantityFor(product) {
  if (product.stockStatus === 'out_of_stock') return 0;
  if (product.stockStatus === 'low_stock') return LOW_STOCK_CAP;
  return MAX_PER_LINE;
}

/** selection: { Size: '2.4', Colour: 'Red' } or null */
export function lineIdFor(productId, selection) {
  const entries = Object.entries(selection ?? {}).sort(([a], [b]) => a.localeCompare(b));
  return entries.length ? `${productId}::${entries.map(([k, v]) => `${k}=${v}`).join('|')}` : productId;
}

export const variantLabel = (selection) =>
  Object.entries(selection ?? {}).map(([k, v]) => `${k}: ${v}`).join(' · ');

export const toLine = (product, quantity, selection = null) => ({
  lineId: lineIdFor(product.id, selection),
  productId: product.id,
  slug: product.slug,
  title: product.title,
  sellerName: product.sellerName,
  pricePaise: product.pricePaise,
  comparePricePaise: product.comparePricePaise ?? null,
  art: product.art ?? null,
  selection,
  variantLabel: variantLabel(selection),
  maxQuantity: maxQuantityFor(product),
  quantity,
});

/** Returns { lines, status } where status is 'added' | 'updated' | 'capped' | 'unavailable'. */
export function addLine(lines, product, quantity = 1, selection = null) {
  const max = maxQuantityFor(product);
  if (max === 0) return { lines, status: 'unavailable' };
  const lineId = lineIdFor(product.id, selection);
  const existing = lines.find((l) => l.lineId === lineId);
  if (!existing) {
    const q = Math.min(quantity, max);
    return { lines: [...lines, toLine(product, q, selection)], status: q < quantity ? 'capped' : 'added' };
  }
  const wanted = existing.quantity + quantity;
  const q = Math.min(wanted, max);
  return {
    lines: lines.map((l) => (l.lineId === lineId ? { ...l, quantity: q } : l)),
    status: q < wanted ? 'capped' : 'updated',
  };
}

export function setLineQuantity(lines, lineId, quantity) {
  if (quantity <= 0) return lines.filter((l) => l.lineId !== lineId);
  return lines.map((l) => (l.lineId === lineId ? { ...l, quantity: Math.min(Math.floor(quantity), l.maxQuantity) } : l));
}

export const removeLine = (lines, lineId) => lines.filter((l) => l.lineId !== lineId);
export const countItems = (lines) => lines.reduce((n, l) => n + l.quantity, 0);
export const subtotalPaise = (lines) => lines.reduce((sum, l) => sum + l.pricePaise * l.quantity, 0);
export const savingsPaise = (lines) =>
  lines.reduce((sum, l) => sum + (l.comparePricePaise && l.comparePricePaise > l.pricePaise ? (l.comparePricePaise - l.pricePaise) * l.quantity : 0), 0);
