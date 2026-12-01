/** Text helpers for search: normalisation, tokenising, synonyms and edit distance. */

// Common spelling variants and plurals people type (PRD §8.2: tolerate spelling variations).
const SYNONYMS = {
  sari: 'saree', saris: 'saree', sarees: 'saree',
  jewelry: 'jewellery', jewellry: 'jewellery', jewelery: 'jewellery',
  'décor': 'decor',
  kurti: 'kurta', kurtis: 'kurta', kurtas: 'kurta',
  earring: 'earrings', jhumka: 'jhumka', jhumkas: 'jhumka', jhumki: 'jhumka',
  dupatta: 'dupatta', dupattas: 'dupatta', chunni: 'dupatta',
  mithila: 'madhubani', ikkat: 'ikat', ikats: 'ikat',
  dhokra: 'dokra', dhokara: 'dokra',
  bandhej: 'bandhani', bandini: 'bandhani',
  millet: 'millets', ragi: 'ragi', bamboo: 'bamboo', cane: 'cane',
  tote: 'tote', soaps: 'soap', pickles: 'pickle',
};

export function normalize(text = '') {
  return String(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // strip diacritics (décor -> decor)
    .replace(/&/g, ' and ')
    // Keep letters, numbers and combining marks (so Devanagari stays intact); drop punctuation.
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP_WORDS = new Set(['and', 'the', 'a', 'of', 'for', 'with', 'in', 'to']);

export function tokenize(text) {
  return normalize(text)
    .split(' ')
    .filter(Boolean)
    .filter((t) => !STOP_WORDS.has(t))
    .map((t) => SYNONYMS[t] ?? t);
}

/** Levenshtein edit distance, bounded: returns max+1 as soon as the distance must exceed `max`. */
export function editDistance(a, b, max = 2) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** Allowed typos grows with word length: short words must match exactly. */
export function allowedEdits(token) {
  if (token.length <= 3) return 0;
  if (token.length <= 6) return 1;
  return 2;
}
