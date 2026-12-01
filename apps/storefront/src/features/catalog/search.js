import { allowedEdits, editDistance, normalize, tokenize } from './text.js';

// Field weights: a title hit matters more than a material hit.
const FIELD_WEIGHTS = { title: 5, craft: 3, seller: 3, category: 3, tags: 2, region: 2, materials: 1.5, description: 0.5 };

/** Builds a search index from denormalised products. Cheap enough to build once per session. */
export function buildSearchIndex(products) {
  const vocabulary = new Set();
  const docs = products.map((product) => {
    const fields = {
      title: tokenize(product.title),
      craft: tokenize(product.craftName),
      seller: tokenize(product.sellerName),
      category: tokenize(`${product.categoryName} ${product.subcategoryName}`),
      tags: tokenize(product.tags.join(' ')),
      region: tokenize(product.regionName),
      materials: tokenize(product.materials.join(' ')),
      description: tokenize(product.description),
    };
    Object.values(fields).forEach((tokens) => tokens.forEach((t) => vocabulary.add(t)));
    return { product, fields };
  });
  return { docs, vocabulary: [...vocabulary] };
}

/** Best score for one query token against one document (0 = no match). */
function scoreToken(token, fields) {
  let best = 0;
  for (const [field, tokens] of Object.entries(fields)) {
    const weight = FIELD_WEIGHTS[field];
    for (const t of tokens) {
      let s = 0;
      if (t === token) s = 3;
      else if (token.length >= 3 && t.startsWith(token)) s = 2;
      else if (token.length >= 4 && editDistance(t, token, allowedEdits(token)) <= allowedEdits(token) && allowedEdits(token) > 0) s = 1;
      if (s) best = Math.max(best, s * weight);
    }
  }
  return best;
}

/**
 * Returns products matching EVERY query token (AND), best first.
 * Empty query returns null so callers can skip text filtering.
 */
export function searchProducts(index, query) {
  const tokens = tokenize(query);
  if (tokens.length === 0) return null;
  const hits = [];
  for (const doc of index.docs) {
    let total = 0;
    let ok = true;
    for (const token of tokens) {
      const s = scoreToken(token, doc.fields);
      if (s === 0) { ok = false; break; }
      total += s;
    }
    if (ok) hits.push({ product: doc.product, score: total + doc.product.popularityScore / 1000 });
  }
  return hits.sort((a, b) => b.score - a.score);
}

/** "Did you mean": closest vocabulary word for the first query token with no match. */
export function didYouMean(index, query) {
  const tokens = tokenize(query);
  const fixed = tokens.map((token) => {
    if (index.vocabulary.includes(token)) return token;
    const max = Math.max(allowedEdits(token), 1);
    let best = null;
    let bestDist = max + 1;
    for (const word of index.vocabulary) {
      const d = editDistance(word, token, max);
      if (d < bestDist) { best = word; bestDist = d; }
    }
    return best ?? token;
  });
  const suggestion = fixed.join(' ');
  return suggestion !== tokens.join(' ') ? suggestion : null;
}

/** Prefix suggestions across products, categories, crafts and sellers for the header search box. */
export function buildSuggestions({ query, products, categories, crafts, sellers, limit = 4 }) {
  const q = normalize(query);
  if (q.length < 2) return { products: [], categories: [], crafts: [], sellers: [] };
  const matches = (name) => {
    const n = normalize(name);
    return n.includes(q) || tokenize(name).some((t) => t.startsWith(q));
  };
  return {
    products: products.filter((p) => matches(p.title)).slice(0, limit),
    categories: categories.filter((c) => matches(c.name)).slice(0, 2),
    crafts: crafts.filter((c) => matches(c.name)).slice(0, 2),
    sellers: sellers.filter((s) => matches(s.displayName)).slice(0, 2),
  };
}
