import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const head = (selector) => document.head.querySelector(selector);
const content = (selector) => head(selector)?.getAttribute('content') ?? head(selector)?.getAttribute('href');

async function renderMeta(props, { allowIndexing, siteUrl = 'https://demo.example.com', path = '/shop' } = {}) {
  vi.resetModules();
  vi.doMock('../../lib/seo.js', async () => {
    const real = await vi.importActual('../../lib/seo.js');
    return { ...real, seo: { ...real.seo, allowIndexing, siteUrl }, absoluteUrl: (p = '/') => (/^https?:/.test(p) ? p : `${siteUrl}${p.startsWith('/') ? '' : '/'}${p}`) };
  });
  const { default: PageMeta } = await import('./PageMeta.jsx');
  return render(
    <MemoryRouter initialEntries={[path]}>
      <PageMeta {...props} />
    </MemoryRouter>,
  );
}

beforeEach(() => { document.head.innerHTML = ''; });
afterEach(() => { vi.doUnmock('../../lib/seo.js'); vi.resetModules(); });

describe('PageMeta', () => {
  it('renders title, description, canonical, Open Graph and Twitter tags', async () => {
    await renderMeta({ title: 'Kantha throw', description: 'A hand-stitched throw.', image: '/assets/kantha.webp', type: 'product' }, { allowIndexing: true, path: '/products/kantha-throw' });
    expect(document.title).toBe('Kantha throw | Sakhi Cart');
    expect(content('meta[name="description"]')).toBe('A hand-stitched throw.');
    expect(content('link[rel="canonical"]')).toBe('https://demo.example.com/products/kantha-throw');
    expect(content('meta[property="og:title"]')).toBe('Kantha throw | Sakhi Cart');
    expect(content('meta[property="og:type"]')).toBe('product');
    expect(content('meta[property="og:url"]')).toBe('https://demo.example.com/products/kantha-throw');
    expect(content('meta[property="og:image"]')).toBe('https://demo.example.com/assets/kantha.webp');
    expect(content('meta[name="twitter:card"]')).toBe('summary_large_image');
    expect(content('meta[name="twitter:image"]')).toBe('https://demo.example.com/assets/kantha.webp');
  });

  it('uses the site defaults when no title, description or image is given', async () => {
    await renderMeta({}, { allowIndexing: true, path: '/' });
    expect(document.title).toBe('Sakhi Cart | Empowering Indian women through commerce');
    expect(content('meta[name="description"]')).toMatch(/marketplace for handmade/i);
    expect(content('meta[property="og:image"]')).toBe('https://demo.example.com/og-default.jpg');
  });

  it('is indexable only when indexing is allowed AND the page is not private', async () => {
    await renderMeta({ title: 'About' }, { allowIndexing: true });
    expect(content('meta[name="robots"]')).toBe('index, follow');
  });

  it('keeps private pages out of search even when indexing is allowed', async () => {
    await renderMeta({ title: 'Your cart', noindex: true }, { allowIndexing: true, path: '/cart' });
    expect(content('meta[name="robots"]')).toBe('noindex, nofollow');
  });

  it('blocks everything while the site is not cleared for indexing (the demo default)', async () => {
    await renderMeta({ title: 'About' }, { allowIndexing: false });
    expect(content('meta[name="robots"]')).toBe('noindex, nofollow');
  });

  it('shortens long descriptions to search-result length on a word boundary', async () => {
    await renderMeta({ title: 'Long', description: 'word '.repeat(80) }, { allowIndexing: true });
    const d = content('meta[name="description"]');
    expect(d.length).toBeLessThanOrEqual(160);
    expect(d.endsWith('…')).toBe(true);
  });

  it('renders exactly one of each head tag (no duplicates)', async () => {
    await renderMeta({ title: 'About' }, { allowIndexing: true });
    for (const selector of ['title', 'meta[name="description"]', 'meta[name="robots"]', 'link[rel="canonical"]', 'meta[property="og:title"]']) {
      expect(document.head.querySelectorAll(selector), selector).toHaveLength(1);
    }
  });
});
