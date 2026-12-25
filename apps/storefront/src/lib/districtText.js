// District names come from the district master in both languages. The visitor's language comes first; the other
// language is shown alongside it, so a district can be recognised in either script.

export const districtName = (d, lang) => (lang === 'hi' ? d.nameHi || d.name : d.name || d.nameHi);

/** The name in the other language, or null when it would repeat the main name. */
export function districtAltName(d, lang) {
  const alt = lang === 'hi' ? d.name : d.nameHi;
  return alt && alt !== districtName(d, lang) ? alt : null;
}

export const altLang = (lang) => (lang === 'hi' ? 'en' : 'hi');

export const districtPath = (d) => `/districts/${d.state.slug}/${d.slug}`;

/** Districts with products first (most first), then the rest in master order. Stable. */
export const browseOrder = (list) =>
  list.map((d, i) => [d, i]).sort(([a, i], [b, j]) => (b.productCount > 0) - (a.productCount > 0) || b.productCount - a.productCount || i - j).map(([d]) => d);

/** Case-insensitive match on either name or the slug ("sawai madhopur", "sawai-madhopur" and "सवाई" all match). */
export function matchesDistrict(d, query) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const flat = (s) => String(s ?? '').toLowerCase().replace(/[\s-]+/g, '');
  return [d.name, d.nameHi, d.slug].some((s) => String(s ?? '').toLowerCase().includes(q) || flat(s).includes(flat(q)));
}

/**
 * Where the seller is (not where the product was made: that is product.regionName). With a linked district it is the
 * district and its state from the district master, in the visitor's language; otherwise the seller's own text.
 */
export function sellerLocationLabel(product, lang, t) {
  const d = product.sellerDistrict;
  if (!d) return product.sellerLocation;
  const state = d.state ? t.taxonomy('region', d.state.slug, d.state.name) : null;
  return [districtName(d, lang), state].filter(Boolean).join(', ');
}
