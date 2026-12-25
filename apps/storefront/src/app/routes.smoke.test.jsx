import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { matchRoutes } from 'react-router-dom';
import { products } from '../data/demo/index.js';
import { privatePaths, sitemapPaths } from '../data/sitemap.js';
import { seo } from '../lib/seo.js';
import { renderRoute, resetClientState } from '../tests/renderRoute.jsx';
import { routes } from './routes.jsx';

const T = { timeout: 30000 };
const meta = (selector) => document.head.querySelector(selector)?.getAttribute('content') ?? document.head.querySelector(selector)?.getAttribute('href');

const product = products[0];
const titlesSeen = new Map();

/** One representative URL for every route pattern the storefront has. [path, expected h1] */
const pages = [
  ['/', /made by women/i],
  ['/shop', /all products/i],
  ['/category/clothing-apparel', /clothing/i],
  ['/category/clothing-apparel/sarees', /sarees/i],
  ['/collections', /collections/i],
  ['/collections/best-sellers', /best sellers/i],
  ['/handmade', /handmade/i],
  ['/odop', /odop products/i],
  ['/gi-tag', /gi/i],
  ['/shg-products', /shg products/i],
  ['/search?q=saree', /saree/i],
  [`/products/${product.slug}`, new RegExp(product.title.slice(0, 20).replace(/[()]/g, '.'), 'i')],
  ['/sellers/sunehri-dhaaga-collective', /sunehri/i],
  ['/regions/rajasthan', /rajasthan/i],
  ['/crafts/block-printing', /block printing/i],
  ['/districts', /shop by district/i],
  ['/districts/rajasthan/jaipur', /jaipur/i],
  ['/image-credits', /image credits/i],
  ['/cart', /cart/i],
  ['/wishlist', /wishlist/i],
  ['/checkout', /checkout/i],
  ['/about', /about sakhi cart/i],
  ['/our-mission', /our mission/i],
  ['/meet-our-sakhis', /meet our sakhis/i],
  ['/corporate-enquiry', /corporate/i],
  ['/contact', /contact us/i],
  ['/faq', /frequently asked/i],
  ['/become-a-seller', /become a seller/i],
  ['/track-order', /track your order/i],
  ['/account', /your account/i],
  ['/journal', /stories from the craft/i],
  ['/journal/how-block-printing-works', /block print/i],
  ['/shipping-policy', /shipping/i],
  ['/cancellation-policy', /cancellation/i],
  ['/returns-and-exchange', /returns/i],
  ['/refund-policy', /refund/i],
  ['/privacy-policy', /privacy/i],
  ['/terms', /terms/i],
  ['/grievance-redressal', /grievance/i],
  ['/seller-agreement', /seller agreement/i],
];

describe('every route renders a real page with correct metadata', () => {
  it.each(pages)('%s', async (path, h1) => {
    resetClientState();
    renderRoute(path);
    expect(await screen.findByRole('heading', { level: 1, name: h1 }, T)).toBeInTheDocument();
    // Exactly one h1 (semantic outline), and the page is not the 404 or an error screen.
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(document.body.textContent).not.toMatch(/couldn't find that|could not be shown|Unexpected Application Error/i);

    const pathname = path.split('?')[0];
    await waitFor(() => expect(document.title).not.toBe(''), T);
    if (path !== '/') expect(document.title, 'page title').toMatch(/ \| Sakhi Cart$/);
    expect(document.title.length).toBeLessThanOrEqual(110);
    titlesSeen.set(path, document.title);
    const description = meta('meta[name="description"]');
    expect(description, 'description').toBeTruthy();
    expect(description.length).toBeLessThanOrEqual(160);
    expect(meta('link[rel="canonical"]')).toBe(`${seo.siteUrl}${pathname}`);
    expect(meta('meta[property="og:title"]')).toBe(document.title);
    expect(meta('meta[property="og:url"]')).toBe(`${seo.siteUrl}${pathname}`);
    expect(meta('meta[property="og:image"]')).toMatch(/^https?:\/\/.+\.(jpg|webp|png)$/);
    expect(meta('meta[name="twitter:card"]')).toBe('summary_large_image');
    // Without VITE_ALLOW_INDEXING=true nothing may be indexable. Private pages are noindex either way (see PageMeta.test).
    expect(meta('meta[name="robots"]')).toBe('noindex, nofollow');
  });

  it('page titles are unique across the site', () => {
    const byTitle = new Map();
    for (const [path, title] of titlesSeen) {
      expect(byTitle.has(title), `${path} repeats the title "${title}" already used by ${byTitle.get(title)}`).toBe(false);
      byTitle.set(title, path);
    }
    expect(byTitle.size).toBeGreaterThan(30);
  });

  it('product pages use the product photo and a product og:type', async () => {
    resetClientState();
    renderRoute(`/products/${product.slug}`);
    await screen.findByRole('heading', { level: 1 }, T);
    await waitFor(() => expect(meta('meta[property="og:type"]')).toBe('product'), T);
    expect(meta('meta[property="og:image"]')).toContain('/');
    expect(meta('meta[property="og:image"]')).not.toContain('og-default');
  });
});

describe('sitemap', () => {
  it('lists only paths that resolve to a real page, with no private pages and no duplicates', () => {
    const paths = sitemapPaths();
    expect(paths.length).toBeGreaterThan(100);
    expect(new Set(paths).size).toBe(paths.length);
    const dead = paths.filter((p) => {
      const m = matchRoutes(routes, p);
      return !m || m[m.length - 1].route.path === '*';
    });
    expect(dead).toEqual([]);
    for (const privatePath of ['/cart', '/checkout', '/wishlist', '/account', '/track-order', '/search']) {
      expect(paths.some((p) => p === privatePath || p.startsWith(`${privatePath}/`))).toBe(false);
    }
    expect(paths).toContain(`/products/${product.slug}`);
    expect(products.every((p) => paths.includes(`/products/${p.slug}`))).toBe(true);
  });

  it('robots.txt disallows every private path', () => {
    for (const p of ['/cart', '/checkout', '/wishlist', '/account', '/track-order', '/order-confirmation/', '/search']) {
      expect(privatePaths).toContain(p);
    }
  });
});
