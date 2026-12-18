import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toSections } from './cms.js';

/**
 * The live (API-backed) storefront pieces, with the API simulated by a fake fetch. Modules that choose their data source
 * when they load are imported fresh with the API configured (VITE_API_BASE_URL + VITE_CATALOGUE_SOURCE=api).
 */

const item = (over = {}) => ({
  variantId: '11111111-1111-4111-8111-111111111111', productId: 'p1', slug: 'dabu-cushion', title: 'Dabu cushion', variantTitle: '16 in',
  options: { Size: '16 in' }, sku: 'SC-1', sellerName: 'Meena Weavers', sellerSlug: 'meena', image: null, priceMinor: 79900, compareAtPriceMinor: 99900,
  quantity: 2, maxQuantity: 5, status: 'available', lowStock: false, madeToOrder: false, leadTimeDays: null, lineTotalMinor: 159800, ...over,
});
const cartBody = (items, notices = []) => ({ items, notices, totals: {}, hasIssues: false });

/** A fake API: routes "METHOD /path" to handlers; records every call. */
function fakeApi(routes) {
  const calls = [];
  const fetchMock = vi.fn(async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const path = String(url).replace(/^\/api\/v1/, '').split('?')[0];
    calls.push({ method, path, body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers ?? {} });
    const key = Object.keys(routes).find((k) => {
      const [m, p] = k.split(' ');
      return m === method && new RegExp(`^${p.replace(/:[^/]+/g, '[^/]+')}$`).test(path);
    });
    if (!key) return new Response(JSON.stringify({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } }), { status: 404 });
    const [status, data] = await routes[key]({ method, path, body: init.body ? JSON.parse(init.body) : undefined });
    return new Response(status === 204 ? null : JSON.stringify({ success: status < 400, data, error: status >= 400 ? data : undefined }), { status });
  });
  vi.stubGlobal('fetch', fetchMock);
  return calls;
}

async function liveModules() {
  vi.stubEnv('VITE_API_BASE_URL', '/api/v1');
  vi.stubEnv('VITE_CATALOGUE_SOURCE', 'api');
  vi.resetModules();
  return {
    source: await import('./source.js'),
    cart: await import('../../features/cart/cartStore.js'),
    wishlist: await import('../../features/wishlist/wishlistStore.js'),
    checkout: await import('./liveCheckout.js'),
    shop: await import('./shopApi.js'),
    catalog: await import('./liveCatalog.js'),
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
  window.localStorage.clear();
});

describe('CMS bodies (plain text)', () => {
  it('turns paragraphs into sections, with a short first line as the heading', () => {
    expect(toSections('Where it began\nThe group met in 2019.\n\nToday they weave daily.')).toEqual([
      { h: 'Where it began', p: 'The group met in 2019.' },
      { h: '', p: 'Today they weave daily.' },
    ]);
    expect(toSections('')).toEqual([]);
  });
});

describe('live storefront: cart, wishlist and checkout', () => {
  let m;
  beforeEach(async () => { m = await liveModules(); });

  it('uses the live data source when an API is configured', () => {
    expect(m.source.liveData).toBe(true);
    expect(m.catalog.catalogueSource).toBe('api');
  });

  it('maps server cart lines to the shape the cart screens use', () => {
    const { lines, notices } = m.shop.fromServerCart(cartBody([item(), item({ variantId: 'v2', status: 'out_of_stock', maxQuantity: 0, quantity: 3 })], [{ type: 'price_changed' }]));
    expect(lines[0]).toMatchObject({ lineId: item().variantId, productId: 'p1', pricePaise: 79900, comparePricePaise: 99900, variantLabel: 'Size: 16 in', maxQuantity: 5, quantity: 2, status: 'available' });
    expect(lines[1]).toMatchObject({ status: 'out_of_stock', maxQuantity: 3 }, 'an unavailable line keeps its quantity');
    expect(notices).toHaveLength(1);
  });

  it('finds the variant for a selection, or the default variant of a listing', () => {
    const detail = {
      id: 'p1', pricePaise: 50000, stockStatus: 'in_stock',
      skus: [
        { id: 'a', options: { Size: 'S' }, priceMinor: 50000, compareAtPriceMinor: null, inStock: true, maxQuantity: 4, isDefault: true },
        { id: 'b', options: { Size: 'M' }, priceMinor: 55000, compareAtPriceMinor: 60000, inStock: false, maxQuantity: 0 },
      ],
    };
    expect(m.cart.resolveVariant(detail, { Size: 'M' })).toEqual({ variantId: 'b', pricePaise: 55000, comparePricePaise: 60000, maxQuantity: 0 });
    expect(m.cart.resolveVariant(detail, null).variantId).toBe('a');
    expect(m.cart.resolveVariant(detail, { Size: 'XL' })).toBeNull();
    expect(m.cart.resolveVariant({ id: 'p2', defaultVariantId: 'd', pricePaise: 100, stockStatus: 'low_stock' })).toMatchObject({ variantId: 'd', maxQuantity: 3 });
    expect(m.cart.resolveVariant({ id: 'p3', pricePaise: 100, stockStatus: 'in_stock' })).toBeNull();
  });

  it('keeps the cart on the server: optimistic add, then the server\'s answer wins', async () => {
    const calls = fakeApi({
      'POST /cart/items': async () => [200, { status: 'capped', cart: cartBody([item({ quantity: 3, maxQuantity: 3 })]) }],
      'PATCH /cart/items/:id': async ({ body }) => [200, cartBody(body.quantity ? [item({ quantity: body.quantity })] : [])],
      'DELETE /cart/items/:id': async () => [200, cartBody([])],
      'GET /cart': async () => [200, cartBody([item()])],
    });
    const store = m.cart.useCartStore;
    const product = { id: 'p1', slug: 'dabu-cushion', title: 'Dabu cushion', sellerName: 'Meena Weavers', defaultVariantId: item().variantId, pricePaise: 79900, stockStatus: 'in_stock' };
    expect(store.getState().add(product, 5)).toBe('added');
    expect(store.getState().lines[0].quantity).toBe(5);
    await flush(); await flush();
    expect(calls.find((c) => c.method === 'POST').body).toEqual({ variantId: item().variantId, quantity: 5 });
    expect(store.getState().lines[0].quantity).toBe(3);
    expect(store.getState().problem?.message).toMatch(/Fewer are available/);
    expect(calls[0].headers.Authorization).toBeUndefined();

    store.getState().setQuantity(item().variantId, 1);
    await flush(); await flush();
    expect(store.getState().lines[0].quantity).toBe(1);
    store.getState().remove(item().variantId);
    expect(store.getState().lines).toHaveLength(0);
    await flush();
    expect(window.localStorage.getItem('sakhi-cart:cart')).toBeNull();
  });

  it('reloads the cart and reports the problem when the server refuses a change', async () => {
    fakeApi({
      'POST /cart/items': async () => [409, { code: 'OUT_OF_STOCK', message: 'This item is out of stock right now.' }],
      'GET /cart': async () => [200, cartBody([])],
    });
    const store = m.cart.useCartStore;
    store.getState().add({ id: 'p1', defaultVariantId: 'v', pricePaise: 100, stockStatus: 'in_stock' }, 1);
    expect(store.getState().lines).toHaveLength(1);
    await flush(); await flush(); await flush();
    expect(store.getState().problem.message).toBe('This item is out of stock right now.');
    expect(store.getState().lines).toHaveLength(0);
  });

  it('merges the browser wishlist into the account at sign-in and syncs changes', async () => {
    const listItem = { id: '22222222-2222-4222-8222-222222222222', slug: 'vase', title: 'Vase', priceMinor: 1000, category: { slug: 'home-decor' }, seller: { displayName: 'A' }, stockStatus: 'in_stock', verifiedClaims: [] };
    const calls = fakeApi({
      'POST /me/wishlist/merge': async () => [200, { items: [listItem], unavailable: [] }],
      'PUT /me/wishlist/:id': async () => [200, { saved: true }],
      'DELETE /me/wishlist/:id': async () => [204, null],
    });
    const store = m.wishlist.useWishlistStore;
    store.setState({ items: [{ productId: 'p01', title: 'Demo item' }, { productId: listItem.id, title: 'Vase' }] });
    await store.getState().connect();
    expect(calls[0].body).toEqual({ productIds: [listItem.id] }, 'demo ids are not sent');
    expect(store.getState().remote).toBe(true);
    expect(store.getState().items.map((i) => i.productId)).toEqual([listItem.id]);

    store.getState().toggle({ id: listItem.id });
    await flush();
    expect(calls.at(-1)).toMatchObject({ method: 'DELETE', path: `/me/wishlist/${listItem.id}` });
    store.getState().disconnect();
    expect(store.getState().items).toEqual([]);
    expect(store.getState().remote).toBe(false);
  });

  it('prices a demo order from the server cart and stops when the cart changed', async () => {
    let items = [item()];
    fakeApi({ 'GET /cart': async () => [200, cartBody(items)] });
    const form = {
      contact: { fullName: 'Asha Rao', email: 'asha@example.com', phone: '9876543210' },
      address: { line1: '12 MG Road', city: 'Pune', state: 'Maharashtra', pin: '411001' },
      paymentMethod: 'upi',
    };
    const lines = [{ lineId: item().variantId, productId: 'p1', quantity: 2, pricePaise: 79900, title: 'Dabu cushion' }];
    const order = await m.checkout.placeDemoOrder({ ...form, lines, idempotencyKey: 'k1' });
    expect(order.items[0]).toMatchObject({ quantity: 2, pricePaise: 79900, variantLabel: 'Size: 16 in' });
    expect(order.totals.subtotalPaise).toBe(159800);
    expect(order.paymentStatus).toBe('NOT_COLLECTED');
    expect(await m.checkout.placeDemoOrder({ ...form, lines, idempotencyKey: 'k1' })).toBe(order);

    items = [item({ priceMinor: 89900 })];
    await expect(m.checkout.placeDemoOrder({ ...form, lines, idempotencyKey: 'k2' })).rejects.toMatchObject({ code: 'CART_CHANGED', details: { issues: [{ problem: 'price changed' }] } });
    items = [item({ status: 'unavailable' })];
    await expect(m.checkout.placeDemoOrder({ ...form, lines, idempotencyKey: 'k3' })).rejects.toMatchObject({ code: 'CART_CHANGED' });
    items = [];
    await expect(m.checkout.placeDemoOrder({ ...form, lines, idempotencyKey: 'k4' })).rejects.toMatchObject({ code: 'EMPTY_CART' });
    await expect(m.checkout.placeDemoOrder({ ...form, contact: { ...form.contact, email: 'x' }, lines, idempotencyKey: 'k5' })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('shows live impact figures and photo credits', async () => {
    fakeApi({
      'GET /catalogue/stats': async () => [200, { sellers: 12, products: 48, states: 11, crafts: 1 }],
      'GET /catalogue/image-credits': async () => [200, [{ image: { url: '/media/x.webp', altText: 'A vase' }, credit: 'A. Photographer (https://commons.wikimedia.org/x)', licence: 'CC BY-SA 4.0', product: { id: 'p1', slug: 'vase', title: 'Vase' } }]],
    });
    const impact = await m.catalog.getImpactSummary();
    expect(impact.figures.map((f) => [f.value, f.label])).toEqual([[12, 'seller groups'], [48, 'products'], [11, 'states represented'], [1, 'craft tradition']]);
    expect(impact.isDemo).toBe(false);
    const credits = await m.catalog.getImageCredits();
    expect(credits[0]).toMatchObject({ title: 'A vase', author: 'A. Photographer', source: 'https://commons.wikimedia.org/x', license: 'CC BY-SA 4.0', products: [{ slug: 'vase' }] });
    expect(credits.slice(1).every((c) => c.products.length === 0)).toBe(true);
  });

  it('tells cards whether a product needs a variant choice', () => {
    const base = { id: 'p', slug: 's', title: 't', priceMinor: 1, category: { slug: 'c' }, seller: {}, verifiedClaims: [] };
    expect(m.catalog.mapProduct({ ...base, variantCount: 2, defaultVariantId: 'd' })).toMatchObject({ hasVariants: true, defaultVariantId: 'd' });
    expect(m.catalog.mapProduct({ ...base, variantCount: 1, defaultVariantId: 'd' }).hasVariants).toBe(false);
  });
});

describe('live content from the CMS', () => {
  async function content() {
    vi.stubEnv('VITE_API_BASE_URL', '/api/v1');
    vi.stubEnv('VITE_CATALOGUE_SOURCE', 'api');
    vi.resetModules();
    return { content: await import('./content.js'), cms: await import('./cms.js') };
  }

  it('uses published FAQs grouped by category, or the built-in ones when none are published', async () => {
    fakeApi({ 'GET /cms/faqs': () => [200, [
      { id: 'aaaaaaaa-1', category: 'Orders', question: 'Can I cancel?', answer: 'Yes, before dispatch.\n\nOpen the order to cancel.' },
      { id: 'bbbbbbbb-2', category: 'Delivery', question: 'How long?', answer: 'Five to seven days.' },
    ]] });
    const { content: c } = await content();
    const faq = await c.getFaq();
    expect(faq.groups.map((g) => g.title)).toEqual(['Orders', 'Delivery']);
    expect(faq.groups[0].items[0]).toEqual({ id: 'q-aaaaaaaa', q: 'Can I cancel?', a: ['Yes, before dispatch.', 'Open the order to cancel.'] });
    fakeApi({ 'GET /cms/faqs': () => [200, []] });
    expect((await (await content()).content.getFaq()).fromCms).toBeUndefined();
  });

  it('shows a published policy instead of the draft, without the draft notice', async () => {
    fakeApi({ 'GET /cms/policies/shipping-policy': () => [200, { key: 'shipping-policy', version: 3, title: 'Shipping Policy', body: 'We ship across India.\n\nCharges\nShown at checkout.\nNo charge is added later.', effectiveFrom: '2027-01-01T00:00:00Z' }] });
    const { content: c } = await content();
    const policy = await c.getPolicy('shipping-policy');
    expect(policy).toMatchObject({ title: 'Shipping Policy', published: true, decisions: [] });
    expect(policy.sections).toEqual([
      { id: 'overview-1', heading: 'Overview', paragraphs: ['We ship across India.'] },
      { id: 'charges-2', heading: 'Charges', paragraphs: ['Shown at checkout. No charge is added later.'] },
    ]);
    const draft = await c.getPolicy('refund-policy'); // nothing published: 404, so the built-in draft
    expect(draft.published).toBeUndefined();
    expect(draft.decisions.length).toBeGreaterThan(0);
  });

  it('uses the published About page, and brand stories in the journal', async () => {
    fakeApi({
      'GET /cms/pages/about': () => [200, { slug: 'about', type: 'PAGE', title: 'About', summary: 'Made by women, sold under their names.', body: 'First paragraph.\n\nSecond paragraph.' }],
      'GET /cms/stories': () => [200, []],
      'GET /cms/journal': () => [200, []],
      'GET /cms/brand-stories': () => [200, [{ slug: 'why-we-started', type: 'BRAND_STORY', title: 'Why we started', summary: 'A market day.', publishedAt: '2026-12-01' }]],
    });
    const { content: c } = await content();
    const about = await c.getAboutContent();
    expect(about).toMatchObject({ intro: 'Made by women, sold under their names.', story: ['First paragraph.', 'Second paragraph.'], fromCms: true });
    const journal = await c.listJournal();
    expect(journal[0]).toMatchObject({ slug: 'why-we-started', category: 'Brand story', fromCms: true });
  });

  it('passes each homepage section its collection and size', async () => {
    fakeApi({ 'GET /cms/homepage': () => [200, { sections: [{ key: 'hero', config: {} }, { key: 'best_sellers', config: { collection: 'diwali-gifts', limit: 6 } }], banners: [] }] });
    const { cms } = await content();
    const home = await cms.getHomepage();
    expect(home.sections).toEqual(['hero', 'best_sellers']);
    expect(home.config.best_sellers).toEqual({ collection: 'diwali-gifts', limit: 6 });
  });
});
