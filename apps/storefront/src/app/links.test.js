import { describe, expect, it } from 'vitest';
import { matchRoutes } from 'react-router-dom';
import { routes } from './routes.jsx';
import { categories, footerGroups, identityLinks, legalLinks, primaryNav } from '../constants/navigation.js';

/** True when `path` resolves to a real page, not the catch-all 404 route. */
function resolves(path) {
  const url = path.split(/[?#]/)[0] || '/';
  const matches = matchRoutes(routes, url);
  if (!matches) return false;
  const last = matches[matches.length - 1].route;
  return last.path !== '*';
}

// Every string literal in the source that looks like an internal link: to="/x", to: '/x', href="/x", navigate('/x').
const sources = import.meta.glob(['/src/**/*.{js,jsx}', '!/src/**/*.test.{js,jsx}', '!/src/tests/**'], { eager: true, query: '?raw', import: 'default' });
const linkPattern = /(?:\bto|\bhref|\bbackTo|navigate\()\s*[=:(]?\s*(?:\{\s*)?(['"])(\/[a-z0-9\-/:]*(?:\?[^'"]*|#[^'"]*)?)\1/gi;

function literalLinks() {
  const found = new Map();
  for (const [file, text] of Object.entries(sources)) {
    for (const m of text.matchAll(linkPattern)) {
      const path = m[2];
      if (path === '/' || path.startsWith('//')) continue;
      if (!found.has(path)) found.set(path, file);
    }
  }
  return [...found.entries()];
}

// The developer-only style guide links to a missing page on purpose, to demonstrate the 404 page.
const INTENTIONAL_404_EXAMPLES = new Set(['/this-page-does-not-exist']);

describe('no dead internal links', () => {
  it('every navigation, footer and legal link resolves to a real page', () => {
    const links = [
      ...categories, ...identityLinks, ...legalLinks, ...primaryNav,
      ...footerGroups.flatMap((g) => g.links),
    ].map((l) => l.to);
    expect(links.length).toBeGreaterThan(25);
    const dead = links.filter((to) => !resolves(to));
    expect(dead).toEqual([]);
  });

  it('every literal internal link in the source resolves to a real page', () => {
    const links = literalLinks();
    expect(links.length).toBeGreaterThan(30);
    const dead = links.filter(([path]) => !INTENTIONAL_404_EXAMPLES.has(path) && !resolves(path)).map(([path, file]) => `${path} (${file})`);
    expect(dead).toEqual([]);
  });

  it('no route is a "coming soon" placeholder', () => {
    const text = Object.values(sources).join('\n');
    expect(text).not.toMatch(/ComingSoonPage|is on its way|coming soon/i);
  });

  it('every page the Phase 5 brief lists is reachable', () => {
    for (const path of [
      '/about', '/our-mission', '/meet-our-sakhis', '/sellers/sunehri-dhaaga-collective', '/handmade', '/odop', '/gi-tag',
      '/shg-products', '/corporate-enquiry', '/contact', '/faq', '/shipping-policy', '/cancellation-policy',
      '/returns-and-exchange', '/refund-policy', '/privacy-policy', '/terms',
    ]) expect(resolves(path), path).toBe(true);
  });

  it('unknown pages still get the 404 route', () => {
    expect(resolves('/definitely-not-a-page')).toBe(false);
  });
});
