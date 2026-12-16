// Writes dist/sitemap.xml and dist/robots.txt after `vite build`.
//
// Settings come from the build environment (.env.production or the shell), the same variables the app uses:
//   VITE_SITE_URL         public origin of the site, e.g. https://demo.example.com   (required for a real deployment)
//   VITE_ALLOW_INDEXING   "true" to let search engines in. Anything else writes a robots.txt that blocks everything,
//                         which is what a demo with sample data must do.
//
// The URL list is read from src/data/sitemap.js through Vite's own module loader, so it sees the same data
// (including the image registry, which relies on import.meta.glob) that the app does.
//
// With the live catalogue (VITE_API_BASE_URL set, VITE_CATALOGUE_SOURCE not "demo") the sitemap lists live products, so
// the API serves it (/sitemap.xml, proxied by Nginx to /api/v1/seo/sitemap.xml) and only robots.txt is written here.
import { createServer, loadEnv } from 'vite';
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
if (!existsSync(dist)) throw new Error('dist/ not found. Run `vite build` first.');

const env = loadEnv('production', root, 'VITE_');
const allow = env.VITE_ALLOW_INDEXING === 'true';
const live = Boolean(env.VITE_API_BASE_URL) && env.VITE_CATALOGUE_SOURCE !== 'demo';
let siteUrl = (env.VITE_SITE_URL || '').replace(/\/+$/, '');
if (!siteUrl) {
  siteUrl = 'http://localhost:5173';
  console.warn('WARNING: VITE_SITE_URL is not set, so sitemap.xml and canonical links use http://localhost:5173. Set it before deploying.');
}

const server = await createServer({ root, logLevel: 'error', appType: 'custom', server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true } });
try {
  const { sitemapPaths, privatePaths } = await server.ssrLoadModule('/src/data/sitemap.js');
  if (!live) {
    const today = new Date().toISOString().slice(0, 10);
    const urls = sitemapPaths();
    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...urls.map((p) => `  <url><loc>${siteUrl}${p}</loc><lastmod>${today}</lastmod></url>`),
      '</urlset>',
      '',
    ].join('\n');
    writeFileSync(path.join(dist, 'sitemap.xml'), xml);
    console.log(`sitemap.xml: ${urls.length} URLs for ${siteUrl}`);
  } else {
    console.log('sitemap.xml: served live by the API (/api/v1/seo/sitemap.xml); not written.');
  }

  const robots = allow
    ? ['User-agent: *', 'Allow: /', ...privatePaths.map((p) => `Disallow: ${p}`), '', `Sitemap: ${siteUrl}/sitemap.xml`, '']
    : ['# Demo site with sample data: not for search engines.', 'User-agent: *', 'Disallow: /', ''];
  writeFileSync(path.join(dist, 'robots.txt'), robots.join('\n'));

  console.log(`robots.txt: indexing ${allow ? 'ALLOWED' : 'BLOCKED (VITE_ALLOW_INDEXING is not "true")'}`);
} finally {
  await server.close();
}
