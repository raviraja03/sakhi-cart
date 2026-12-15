import { afterEach, describe, expect, it, vi } from 'vitest';
import { getVerifiedProvenance } from '../../lib/provenance.js';
import { initialValues, toBody } from '../../features/catalogue/helpers.js';
import { rupeesToPaise } from '../../features/catalogue/labels.js';
import { fullSub, listProducts, mapProduct, shortSub, toQuery } from './liveCatalog.js';

const apiProduct = {
  id: 'p1',
  slug: 'dabu-cushion',
  title: 'Dabu cushion',
  shortDescription: 'Hand-stamped',
  priceMinor: 79900,
  compareAtPriceMinor: 99900,
  discountPercent: 20,
  currency: 'INR',
  stockStatus: 'low_stock',
  madeToOrder: false,
  leadTimeDays: null,
  category: { slug: 'home-decor', name: 'Home Decor' },
  subcategory: { slug: 'home-decor-cushions-throws', name: 'Cushions & Throws' },
  seller: { id: 's1', slug: 'meena-weavers', displayName: 'Meena Weavers', district: 'Jaipur', state: 'Rajasthan' },
  craft: { slug: 'block-printing', name: 'Block Printing' },
  region: { slug: 'rajasthan', name: 'Rajasthan' },
  materials: ['cotton'],
  tags: ['gifts'],
  isFeatured: true,
  isNew: false,
  publishedAt: '2026-12-01T00:00:00Z',
  rating: { average: 0, count: 0 },
  verifiedClaims: ['GI'],
  image: { url: 'http://api/media/products/a/b.webp', smallUrl: 'http://api/media/products/a/b-sm.webp', width: 1600, height: 1200, altText: 'Cushion on a chair' },
};

afterEach(() => vi.unstubAllGlobals());

describe('live catalogue mapping', () => {
  it('maps an API product to the storefront product shape', () => {
    const p = mapProduct(apiProduct);
    expect(p).toMatchObject({
      pricePaise: 79900, comparePricePaise: 99900, discountPercent: 20, categorySlug: 'home-decor', subcategorySlug: 'cushions-throws',
      sellerSlug: 'meena-weavers', sellerLocation: 'Jaipur, Rajasthan', craftSlug: 'block-printing', materials: ['Cotton'], stockStatus: 'low_stock',
      isBestSeller: true, isDemo: false, rating: null,
    });
    expect(p.images[0]).toMatchObject({ src: apiProduct.image.url, alt: 'Cushion on a chair', illustrative: false });
    expect(p.images[0].srcSet).toContain('600w');
    expect(p.art).toBeTruthy();
  });

  it('shows only verified claims as badges', () => {
    const p = mapProduct(apiProduct);
    expect(getVerifiedProvenance(p.provenance).map((d) => d.key)).toEqual(['gi']);
    expect(getVerifiedProvenance(mapProduct({ ...apiProduct, verifiedClaims: [] }).provenance)).toEqual([]);
  });

  it('converts subcategory slugs between the API and storefront URLs', () => {
    expect(shortSub('home-decor-cushions-throws', 'home-decor')).toBe('cushions-throws');
    expect(fullSub('cushions-throws', 'home-decor')).toBe('home-decor-cushions-throws');
    expect(fullSub('home-decor-cushions-throws', 'home-decor')).toBe('home-decor-cushions-throws');
  });

  it('builds repeated query keys and skips empty values', () => {
    expect(toQuery({ category: ['a', 'b'], q: '', inStock: undefined, page: 2 })).toBe('category=a&category=b&page=2');
  });

  it('sends the page scope and filters to /catalogue/search and maps facets', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        data: {
          items: [apiProduct], total: 1, page: 1, pageSize: 12, pageCount: 1, sort: 'popularity', query: '', matchedBy: 'none', didYouMean: null,
          facets: { categories: [{ value: 'home-decor', label: 'Home Decor', count: 1 }], sellers: [], crafts: [], regions: [], materials: [], identity: [], availability: { inStock: 1, all: 1 }, price: { min: 79900, max: 79900 } },
        },
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await listProducts({ scope: { category: 'home-decor', subcategory: 'cushions-throws' }, identity: ['gi'], inStock: true, page: 1, pageSize: 12 });
    const url = new URL(fetchMock.mock.calls[0][0], 'http://x');
    expect(url.pathname).toMatch(/\/catalogue\/search$/);
    expect(url.searchParams.get('category')).toBe('home-decor');
    expect(url.searchParams.get('subcategory')).toBe('home-decor-cushions-throws');
    expect(url.searchParams.get('identity')).toBe('gi');
    expect(url.searchParams.get('inStock')).toBe('true');
    expect(result.items[0].slug).toBe('dabu-cushion');
    expect(result.facets.categories).toEqual([{ value: 'home-decor', label: 'Home Decor', count: 1 }]);
    expect(result.scopeTotal).toBe(1);
  });

  it('turns API errors into ApiError with the server message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => ({ error: { code: 'NOT_FOUND', message: 'Product not found.' } }) })));
    await expect(listProducts({})).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });
  });
});

describe('seller product form', () => {
  const original = {
    title: 'Cushion', shortDescription: null, description: 'A long enough description of the cushion and how it was made.',
    categoryId: 'c1', craftId: null, regionId: 'r1', materials: ['cotton'], colour: null, careInstructions: null, dimensions: null,
    weightGrams: null, tags: [], madeToOrder: false, leadTimeDays: null,
  };

  it('sends only changed fields when editing, so unchanged content needs no review', () => {
    const values = { ...initialValues(original), colour: 'Indigo' };
    expect(toBody(values, { isNew: false, original })).toEqual({ colour: 'Indigo' });
    expect(toBody(initialValues(original), { isNew: false, original })).toEqual({});
  });

  it('builds a new product with price in paise and parsed lists', () => {
    const values = { ...initialValues(null), title: 'Lamp', categoryId: 'c1', regionId: 'r1', materials: 'brass, wax', price: '1,299.50', comparePrice: '', stock: '3' };
    const body = toBody(values, { isNew: true });
    expect(body).toMatchObject({ title: 'Lamp', materials: ['brass', 'wax'], priceMinor: 129950, compareAtPriceMinor: null, stock: 3 });
    expect(rupeesToPaise('₹799')).toBe(79900);
    expect(rupeesToPaise('abc')).toBeNull();
  });
});
