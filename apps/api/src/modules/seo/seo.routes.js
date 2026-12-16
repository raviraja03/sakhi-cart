import { Router } from 'express';
import { describePage, loadTemplate, renderHtml, siteUrl, sitemapXml } from './seo.service.js';

/**
 * Storefront page rendering for crawlers and link previews, and the sitemap. Nginx proxies public page URLs to
 * /api/v1/seo/page with the original path in X-Original-URI (or ?path= when called directly), and /sitemap.xml to
 * /api/v1/seo/sitemap.xml. See docs/STOREFRONT_INTEGRATION.md.
 */
export const seoRouter = Router();

seoRouter.get('/seo/page', async (req, res) => {
  const raw = req.get('x-original-uri') ?? (typeof req.query.path === 'string' ? req.query.path : '/');
  const path = raw.length > 300 ? '/' : raw;
  const template = await loadTemplate();
  const site = siteUrl(req);
  const page = await describePage(path, site);
  res.status(page.status);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  // Short shared cache: prices and stock change, and the app fetches live data anyway.
  res.setHeader('Cache-Control', page.status === 200 ? 'public, max-age=300' : 'no-store');
  res.send(renderHtml(template, page, site));
});

seoRouter.get('/seo/sitemap.xml', async (req, res) => {
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(await sitemapXml(siteUrl(req)));
});
