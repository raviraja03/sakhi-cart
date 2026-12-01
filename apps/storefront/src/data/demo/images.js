/**
 * Product photography registry. Files live in src/assets/products as <key>.webp (about 1000 px) and
 * <key>-sm.webp (about 480 px). Credits for every file are in imageCredits.json.
 *
 * All photographs are openly licensed (CC BY, CC BY-SA, CC0 or public domain) and sourced from Wikimedia
 * Commons. They are ILLUSTRATIVE of each craft, not photos of any seller's actual stock.
 */
import credits from './imageCredits.json';

const urls = import.meta.glob('../../assets/products/*.webp', { eager: true, query: '?url', import: 'default' });

const byName = new Map(
  Object.entries(urls).map(([path, url]) => [path.split('/').pop().replace(/\.webp$/, ''), url]),
);

export function hasImage(key) {
  return byName.has(key) && !!credits[key];
}

/** Builds the image object attached to a product. Throws on a missing file so bad data fails loudly. */
export function buildImage(key, { alt, focus } = {}) {
  const full = byName.get(key);
  const small = byName.get(`${key}-sm`);
  const credit = credits[key];
  if (!full || !small || !credit) throw new Error(`Missing product image or credit: ${key}`);
  return {
    key,
    src: full,
    srcSet: `${small} 480w, ${full} ${credit.width}w`,
    width: credit.width,
    height: credit.height,
    alt,
    focus: focus ?? null,
    illustrative: true,
    credit: { title: credit.title, author: credit.author, license: credit.license, licenseUrl: credit.licenseUrl, source: credit.source },
  };
}

export const allCredits = credits;
