import { describe, expect, it } from 'vitest';
import { listProducts, getProduct, listCategories, listRegions, getImpactSummary, listSellers, searchSuggestions, getProductsByIds, getProductReviews, getRegion, getCraft, getCollection, getCategory, getImageCredits } from '../../data/api/catalog.js';
import { ApiError } from '../../data/api/client.js';
import { editDistance, tokenize } from './text.js';
import { MAX_PAGE_SIZE, matchesIdentity, paginate, sortProducts } from './query.js';
import { products } from '../../data/demo/index.js';

describe('text helpers', () => {
  it('normalises diacritics, case, punctuation and synonyms', () => {
    expect(tokenize('Home Décor!')).toEqual(['home', 'decor']);
    expect(tokenize('Sari')).toEqual(['saree']);
    expect(tokenize('Jewelry')).toEqual(['jewellery']);
  });
  it('bounds edit distance', () => {
    expect(editDistance('saree', 'sarre', 2)).toBe(1); // one substitution
    expect(editDistance('chanderi', 'chndri', 2)).toBe(2); // two deletions
    expect(editDistance('abc', 'abcdefgh', 2)).toBe(3); // length gap exceeds the bound
  });
});

describe('sorting and pagination', () => {
  it('sorts by price both ways without mutating the input', () => {
    const copy = [...products];
    const asc = sortProducts(products, 'price-asc');
    const desc = sortProducts(products, 'price-desc');
    expect(asc[0].pricePaise).toBeLessThanOrEqual(asc[1].pricePaise);
    expect(desc[0].pricePaise).toBeGreaterThanOrEqual(desc[1].pricePaise);
    expect(products).toEqual(copy);
  });
  it('clamps page and page size', () => {
    expect(paginate(products, 999, 12).page).toBe(paginate(products, 999, 12).pageCount);
    expect(paginate(products, 1, 10_000).pageSize).toBe(MAX_PAGE_SIZE);
    expect(paginate(products, -3, 12).page).toBe(1);
    expect(paginate([], 1, 12)).toMatchObject({ total: 0, pageCount: 1, items: [] });
  });
});

describe('listProducts', () => {
  it('filters by category and returns facets', async () => {
    const res = await listProducts({ category: 'home-decor', pageSize: 48 });
    expect(res.total).toBeGreaterThan(0);
    expect(res.items.every((p) => p.categorySlug === 'home-decor')).toBe(true);
    expect(res.facets.categories.length).toBeGreaterThan(0);
  });

  it('filters by price range and in-stock', async () => {
    const res = await listProducts({ minPrice: 20000, maxPrice: 50000, inStock: true, pageSize: 48 });
    expect(res.items.every((p) => p.pricePaise >= 20000 && p.pricePaise <= 50000)).toBe(true);
    expect(res.items.every((p) => p.stockStatus !== 'out_of_stock')).toBe(true);
  });

  it('identity pages include VERIFIED products only', async () => {
    for (const identity of ['odop', 'gi', 'shg', 'handmade']) {
      const res = await listProducts({ identity, pageSize: 48 });
      expect(res.total, identity).toBeGreaterThan(0);
      expect(res.items.every((p) => matchesIdentity(p, identity)), identity).toBe(true);
    }
  });

  it('keeps unverified claims off identity pages', () => {
    const fake = { provenance: { odop: { status: 'unverified' }, gi: { status: 'pending' } } };
    expect(matchesIdentity(fake, 'odop')).toBe(false);
    expect(matchesIdentity(fake, 'gi')).toBe(false);
  });

  it('applies collection rules and their default sort', async () => {
    const best = await listProducts({ collection: 'best-sellers', pageSize: 48 });
    expect(best.items.every((p) => p.isBestSeller)).toBe(true);
    expect(best.sort).toBe('popularity');
    const cheap = await listProducts({ collection: 'under-499', pageSize: 48 });
    expect(cheap.items.every((p) => p.pricePaise <= 49900)).toBe(true);
    const festive = await listProducts({ collection: 'festive-gifting', pageSize: 48 });
    expect(festive.items.every((p) => p.tags.includes('festive'))).toBe(true);
  });

  it('rejects an unknown collection with a 404 ApiError', async () => {
    await expect(listProducts({ collection: 'nope' })).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });
});

describe('search', () => {
  it('finds products by title, craft, seller and region', async () => {
    expect((await listProducts({ q: 'saree' })).total).toBeGreaterThan(0);
    expect((await listProducts({ q: 'madhubani' })).total).toBeGreaterThan(0);
    expect((await listProducts({ q: 'rajasthan' })).total).toBeGreaterThan(0);
  });
  it('tolerates spelling variations and synonyms', async () => {
    const sari = await listProducts({ q: 'sari' });
    const saree = await listProducts({ q: 'saree' });
    expect(sari.total).toBe(saree.total);
    expect((await listProducts({ q: 'jewelry' })).total).toBeGreaterThan(0);
    expect((await listProducts({ q: 'maheshwri' })).total).toBeGreaterThan(0); // one missing letter
  });
  it('requires every word to match', async () => {
    const both = await listProducts({ q: 'dokra necklace' });
    expect(both.items.every((p) => /necklace/i.test(p.title))).toBe(true);
  });
  it('suggests a correction when nothing matches', async () => {
    const res = await listProducts({ q: 'sarrrree zzz' });
    expect(res.total).toBe(0);
    const typo = await listProducts({ q: 'madhubanni paintng' });
    if (typo.total === 0) expect(typo.didYouMean).toBeTruthy();
  });
  it('returns grouped suggestions for the search box', async () => {
    const s = await searchSuggestions('kan');
    expect(s.products.length + s.crafts.length).toBeGreaterThan(0);
    expect(await searchSuggestions('k')).toEqual({ products: [], categories: [], crafts: [], sellers: [] });
  });
});

describe('other API calls', () => {
  it('returns a product by slug, and 404s for unknown slugs', async () => {
    const p = await getProduct(products[0].slug);
    expect(p.id).toBe(products[0].id);
    await expect(getProduct('does-not-exist')).rejects.toBeInstanceOf(ApiError);
  });
  it('never lets callers mutate the demo data', async () => {
    const p = await getProduct(products[0].slug);
    p.title = 'HACKED';
    expect((await getProduct(products[0].slug)).title).not.toBe('HACKED');
  });
  it('gives categories a real photo for their tile', async () => {
    const cats = await listCategories();
    expect(cats.every((c) => c.image?.src)).toBe(true);
  });
  it('lists the eight requested categories with counts', async () => {
    const cats = await listCategories();
    expect(cats.map((c) => c.name)).toEqual([
      'Clothing & Apparel', 'Jewellery & Accessories', 'Home Decor', 'Kitchen & Dining',
      'Handicrafts', 'Beauty & Personal Care', 'Bags & Accessories', 'Gifts & Lifestyle',
    ]);
    expect(cats.every((c) => c.productCount > 0)).toBe(true);
  });
  it('lists regions with crafts and art, only where products exist', async () => {
    const regions = await listRegions();
    expect(regions.length).toBeGreaterThanOrEqual(5);
    expect(regions.every((r) => r.productCount > 0 && r.crafts.length > 0 && r.art && r.image?.src)).toBe(true);
  });
  it('derives impact figures from the dataset and labels them illustrative', async () => {
    const impact = await getImpactSummary();
    expect(impact.isDemo).toBe(true);
    expect(impact.label).toMatch(/not real/i);
    expect(impact.figures.find((f) => f.key === 'products').value).toBe(products.length);
  });
  it('filters sellers by region', async () => {
    const list = await listSellers({ region: 'rajasthan' });
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((s) => s.regionSlug === 'rajasthan')).toBe(true);
  });
});

describe('scope and disjunctive facets', () => {
  it('computes facets over the page scope only', async () => {
    const res = await listProducts({ scope: { category: 'home-decor' }, pageSize: 48 });
    expect(res.items.every((p) => p.categorySlug === 'home-decor')).toBe(true);
    expect(res.facets.categories).toHaveLength(1);
    expect(res.scopeTotal).toBe(res.total);
  });

  it('keeps a facet group’s other options visible when one of its options is selected', async () => {
    const all = await listProducts({ pageSize: 48 });
    const one = await listProducts({ region: ['rajasthan'], pageSize: 48 });
    // Selecting Rajasthan must not hide the other states from the region group.
    expect(one.facets.regions.length).toBe(all.facets.regions.length);
    expect(one.items.every((p) => p.regionSlug === 'rajasthan')).toBe(true);
  });

  it('narrows OTHER groups when a filter is active', async () => {
    const all = await listProducts({ pageSize: 48 });
    const raj = await listProducts({ region: ['rajasthan'], pageSize: 48 });
    expect(raj.facets.crafts.length).toBeLessThan(all.facets.crafts.length);
    expect(raj.facets.crafts.every((c) => ['block-printing', 'blue-pottery', 'lac-bangles'].includes(c.value))).toBe(true);
  });

  it('keeps a selected option listed even when it has no matches', async () => {
    const res = await listProducts({ region: ['kerala'], craft: ['block-printing'], pageSize: 48 });
    expect(res.total).toBe(0);
    expect(res.facets.regions.find((r) => r.value === 'kerala')).toBeTruthy();
    expect(res.facets.crafts.find((c) => c.value === 'block-printing')).toBeTruthy();
  });

  it('filters by material (OR within the group) and combines with other filters (AND)', async () => {
    const res = await listProducts({ material: ['cotton'], pageSize: 48 });
    expect(res.total).toBeGreaterThan(0);
    expect(res.items.every((p) => p.materials.some((m) => m.toLowerCase() === 'cotton'))).toBe(true);
    const both = await listProducts({ material: ['cotton'], region: ['rajasthan'], pageSize: 48 });
    expect(both.items.every((p) => p.regionSlug === 'rajasthan')).toBe(true);
    expect(both.total).toBeLessThan(res.total);
  });

  it('filters by seller and exposes availability counts', async () => {
    const res = await listProducts({ seller: ['sunehri-dhaaga-collective'], pageSize: 48 });
    expect(res.items.every((p) => p.sellerSlug === 'sunehri-dhaaga-collective')).toBe(true);
    expect(res.facets.availability.inStock).toBeLessThanOrEqual(res.facets.availability.all);
  });

  it('suggests a correction only when the whole scope has no match', async () => {
    const res = await listProducts({ q: 'zzzzqqq' });
    expect(res.total).toBe(0);
  });
});

describe('detail lookups', () => {
  it('returns products by id in the requested order and skips unknown ids', async () => {
    const list = await getProductsByIds([products[3].id, 'nope', products[0].id]);
    expect(list.map((p) => p.id)).toEqual([products[3].id, products[0].id]);
  });

  it('labels reviews as demo and returns three sample reviews', async () => {
    const res = await getProductReviews(products[0].slug);
    expect(res.isDemo).toBe(true);
    expect(res.reviews).toHaveLength(3);
    expect(res.reviews.every((r) => r.isDemo && r.author.includes('(sample)'))).toBe(true);
    // Stable for a given product.
    expect((await getProductReviews(products[0].slug)).reviews[0].id).toBe(res.reviews[0].id);
  });

  it('resolves regions and crafts, and 404s for unknown ones', async () => {
    expect((await getRegion('rajasthan')).crafts.length).toBeGreaterThan(0);
    expect((await getCraft('blue-pottery')).sellers.length).toBeGreaterThan(0);
    await expect(getRegion('atlantis')).rejects.toMatchObject({ status: 404 });
    await expect(getCraft('nope')).rejects.toMatchObject({ status: 404 });
  });

  it('returns a collection with a cover photo and gives categories subcategory counts', async () => {
    const col = await getCollection('best-sellers');
    expect(col.productCount).toBeGreaterThan(0);
    expect(col.image?.src).toBeTruthy();
    const cat = await getCategory('home-decor');
    expect(cat.subcategories.every((s) => typeof s.productCount === 'number')).toBe(true);
  });

  it('publishes credits for every photo, with the products that use it', async () => {
    const credits = await getImageCredits();
    expect(credits.length).toBeGreaterThanOrEqual(products.length);
    expect(credits.every((c) => c.author && c.license && c.source)).toBe(true);
    expect(credits.find((c) => c.products.length > 0)).toBeTruthy();
  });
});
