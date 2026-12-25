import fs from 'node:fs/promises';
import { QueryTypes } from 'sequelize';
import { env } from '../../config/env.js';
import { sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { publicPage } from '../backoffice/cms.service.js';
import { getDistrict } from '../catalogue/districts.service.js';
import * as pub from '../catalogue/public.service.js';
import { searchProducts } from '../catalogue/search.service.js';

/**
 * Server-rendered metadata for the storefront's public pages.
 *
 * The storefront is a single-page app: without JavaScript, a crawler or a link-preview bot (WhatsApp, Facebook, X) would
 * only see the generic tags in index.html. Nginx sends public page URLs (products, categories, sellers, collections,
 * crafts, regions, journal) here; this returns the same built index.html with that page's title, description,
 * canonical URL, Open Graph / Twitter tags, schema.org JSON-LD and a plain-HTML summary (heading, text and links) inside
 * #root. The app replaces the summary when it starts, and removes the server's tags (they carry data-static-meta) in
 * favour of its own, so people see exactly the same page as before.
 *
 * Every value is HTML-escaped; JSON-LD is serialised so it can never close its <script> element.
 */

const SITE = 'Sakhi Cart';
const DEFAULT_TITLE = 'Sakhi Cart | Empowering Indian women through commerce';
const DEFAULT_DESCRIPTION = 'Sakhi Cart is a marketplace for handmade, ODOP, GI-tagged and SHG products from women entrepreneurs and artisans across India.';
const MAX_DESCRIPTION = 158;

const STATIC_PAGES = {
  '/': { title: null, description: 'Handmade, ODOP, GI-tagged and SHG products from women entrepreneurs and artisans across India. Meet the makers behind every piece.' },
  '/shop': { title: 'Shop all', description: 'Browse handmade, ODOP, GI-tagged and SHG products from women makers across India.' },
  '/collections': { title: 'Collections', description: 'Curated edits of handmade pieces: gifts, festive, regional treasures and more.' },
  '/handmade': { title: 'Handmade products', description: 'Products made by hand by women artisans, verified by the Sakhi Cart team.' },
  '/odop': { title: 'ODOP products', description: 'One District One Product: crafts recognised for their district, from women-led sellers.' },
  '/gi-tag': { title: 'GI-tagged products', description: 'Geographical Indication crafts with verified GI classification.' },
  '/shg-products': { title: 'SHG products', description: 'Products made by women\'s Self Help Groups across India.' },
  '/meet-our-sakhis': { title: 'Meet our Sakhis', description: 'The women entrepreneurs, Self Help Groups and artisans who sell on Sakhi Cart.' },
  '/about': { title: 'About us', description: 'Why Sakhi Cart exists and how it works for women makers and their customers.' },
  '/our-mission': { title: 'Our mission', description: 'Fair access to markets for women entrepreneurs, Self Help Groups and artisans.' },
  '/journal': { title: 'Journal', description: 'Artisan stories, craft guides and care tips.' },
  '/districts': { title: 'Shop by district', description: 'Browse handmade products by the district their women-led sellers come from, starting with Rajasthan.' },
  '/corporate-enquiry': { title: 'Corporate and bulk gifting', description: 'Handmade corporate gifts and bulk orders from women-led sellers.' },
  '/contact': { title: 'Contact us', description: 'Get in touch with the Sakhi Cart team.' },
  '/faq': { title: 'Frequently asked questions', description: 'Answers about orders, shipping, returns and selling on Sakhi Cart.' },
  '/become-a-seller': { title: 'Sell on Sakhi Cart', description: 'Join Sakhi Cart as a woman entrepreneur, Self Help Group or artisan.' },
};

// ---- Escaping ------------------------------------------------------------------------------------------------------

export const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

/** JSON for a <script type="application/ld+json"> element: <, >, & and line separators are escaped. */
export const safeJson = (value) => JSON.stringify(value)
  .replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026').replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');

export function clip(text, max = MAX_DESCRIPTION) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;
}

// ---- URLs ------------------------------------------------------------------------------------------------------------

/** The storefront's public origin: PUBLIC_SITE_URL, else what the proxy says the request came in on. */
export function siteUrl(req) {
  if (env.seo.siteUrl) return env.seo.siteUrl;
  const proto = req?.get?.('x-forwarded-proto')?.split(',')[0]?.trim() || req?.protocol || 'http';
  return `${proto}://${req?.get?.('host') ?? 'localhost'}`;
}
const absolute = (site, url) => (!url ? null : /^https?:\/\//.test(url) ? url : `${site}${url.startsWith('/') ? '' : '/'}${url}`);
const rupees = (paise) => (paise / 100).toFixed(2);
const shortSub = (slug, parent) => (slug?.startsWith(`${parent}-`) ? slug.slice(parent.length + 1) : slug);

// ---- schema.org --------------------------------------------------------------------------------------------------------

const AVAILABILITY = { in_stock: 'InStock', low_stock: 'LimitedAvailability', out_of_stock: 'OutOfStock', made_to_order: 'MadeToOrder' };

export function breadcrumbLd(site, items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({ '@type': 'ListItem', position: i + 1, name: item.name, ...(item.path && { item: `${site}${item.path}` }) })),
  };
}

/** Product structured data. No rating is published until there are real reviews. */
export function productLd(site, p) {
  const url = `${site}/products/${p.slug}`;
  const availability = `https://schema.org/${AVAILABILITY[p.stockStatus] ?? 'InStock'}`;
  const prices = p.variants.length ? p.variants.map((v) => v.priceMinor) : [p.priceMinor];
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const seller = { '@type': 'Organization', name: p.seller.displayName, url: `${site}/sellers/${p.seller.slug}` };
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: p.title,
    description: clip(p.description || p.shortDescription, 5000),
    url,
    ...(p.variants[0]?.sku && { sku: p.variants[0].sku }),
    image: (p.media.length ? p.media : [p.image]).filter(Boolean).map((m) => absolute(site, m.url)),
    brand: { '@type': 'Brand', name: p.seller.displayName },
    category: [p.category?.name, p.subcategory?.name].filter(Boolean).join(' > ') || undefined,
    ...(p.materials?.length && { material: p.materials.join(', ') }),
    ...(p.colour && { color: p.colour }),
    offers: low === high
      ? { '@type': 'Offer', url, priceCurrency: 'INR', price: rupees(low), availability, itemCondition: 'https://schema.org/NewCondition', seller }
      : { '@type': 'AggregateOffer', url, priceCurrency: 'INR', lowPrice: rupees(low), highPrice: rupees(high), offerCount: prices.length, availability, seller },
  };
}

export function sellerLd(site, s) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: s.displayName,
    url: `${site}/sellers/${s.slug}`,
    ...(s.shortBio && { description: s.shortBio }),
    ...(s.coverImage?.url && { image: absolute(site, s.coverImage.url) }),
    address: { '@type': 'PostalAddress', addressCountry: 'IN', ...(s.district || s.city ? { addressLocality: s.district ?? s.city } : {}), ...(s.state ? { addressRegion: s.state } : {}) },
  };
}

export function siteLd(site) {
  return [
    { '@context': 'https://schema.org', '@type': 'Organization', name: SITE, url: `${site}/`, logo: `${site}/apple-touch-icon.png` },
    { '@context': 'https://schema.org', '@type': 'WebSite', name: SITE, url: `${site}/`, potentialAction: { '@type': 'SearchAction', target: `${site}/search?q={search_term_string}`, 'query-input': 'required name=search_term_string' } },
  ];
}

// ---- Pages -----------------------------------------------------------------------------------------------------------

const links = (items) => (items.length ? `<ul>${items.map((i) => `<li><a href="${escapeHtml(i.path)}">${escapeHtml(i.name)}</a></li>`).join('')}</ul>` : '');
const crumbsHtml = (items) => `<nav aria-label="Breadcrumb">${items.map((i) => (i.path ? `<a href="${escapeHtml(i.path)}">${escapeHtml(i.name)}</a>` : escapeHtml(i.name))).join(' &rsaquo; ')}</nav>`;
const productLinks = (items) => links(items.map((p) => ({ path: `/products/${p.slug}`, name: p.title })));

async function listed(scope, extra = {}) {
  const result = await searchProducts({ scope, ...extra, page: 1, pageSize: 24, facets: false });
  return result.items;
}

/** Metadata, JSON-LD and summary for a storefront path. status 404 for anything that does not exist. */
export async function describePage(path, site) {
  const clean = `/${String(path ?? '/').split(/[?#]/)[0].split('/').filter(Boolean).map((s) => decodeURIComponent(s)).join('/')}`;
  const parts = clean.split('/').filter(Boolean);
  const notFound = { status: 404, title: 'Page not found', description: DEFAULT_DESCRIPTION, path: clean, noindex: true, jsonLd: [], summary: '<h1>Page not found</h1>' };
  const valid = parts.every((s) => /^[a-z0-9-]{1,120}$/.test(s));
  if (!valid) return notFound;

  try {
    if (STATIC_PAGES[clean]) {
      const page = STATIC_PAGES[clean];
      return { status: 200, title: page.title, description: page.description, path: clean, jsonLd: clean === '/' ? siteLd(site) : [], summary: `<h1>${escapeHtml(page.title ?? SITE)}</h1><p>${escapeHtml(page.description)}</p>` };
    }
    const [kind, slug, sub] = parts;
    if (kind === 'products' && slug && !sub) {
      const p = await pub.getProductBySlug(slug);
      const crumbs = [{ name: 'Home', path: '/' }, { name: 'Shop', path: '/shop' }, ...(p.category ? [{ name: p.category.name, path: `/category/${p.category.slug}` }] : []),
        ...(p.subcategory ? [{ name: p.subcategory.name, path: `/category/${p.category.slug}/${shortSub(p.subcategory.slug, p.category.slug)}` }] : []), { name: p.title }];
      const price = p.variants.length ? Math.min(...p.variants.map((v) => v.priceMinor)) : p.priceMinor;
      const image = (p.media[0] ?? p.image)?.url;
      return {
        status: 200, type: 'product', title: p.title, description: p.shortDescription || p.description, path: clean, image,
        jsonLd: [productLd(site, p), breadcrumbLd(site, crumbs)],
        summary: `${crumbsHtml(crumbs)}<h1>${escapeHtml(p.title)}</h1><p>₹${escapeHtml(rupees(price))} · by <a href="/sellers/${escapeHtml(p.seller.slug)}">${escapeHtml(p.seller.displayName)}</a></p><p>${escapeHtml(p.description || p.shortDescription || '')}</p>`,
      };
    }
    if (kind === 'category' && slug) {
      const category = await pub.getCategory(slug);
      const child = sub ? category.children?.find((c) => shortSub(c.slug, category.slug) === sub) : null;
      if (sub && !child) return notFound;
      const name = child?.name ?? category.name;
      const crumbs = [{ name: 'Home', path: '/' }, { name: 'Shop', path: '/shop' }, ...(child ? [{ name: category.name, path: `/category/${category.slug}` }] : []), { name }];
      const items = await listed(child ? { category: category.slug, subcategory: [child.slug] } : { category: category.slug });
      return {
        status: 200, title: name, description: category.description || `Shop ${name.toLowerCase()} made by women entrepreneurs and artisans across India.`, path: clean,
        image: category.image?.url, jsonLd: [breadcrumbLd(site, crumbs)],
        summary: `${crumbsHtml(crumbs)}<h1>${escapeHtml(name)}</h1><p>${escapeHtml(category.description ?? '')}</p>${child ? '' : links((category.children ?? []).map((c) => ({ path: `/category/${category.slug}/${shortSub(c.slug, category.slug)}`, name: c.name })))}${productLinks(items)}`,
      };
    }
    if (kind === 'sellers' && slug && !sub) {
      const s = await pub.getSeller(slug);
      const items = await listed({ seller: [s.slug] });
      return {
        status: 200, type: 'profile', title: s.displayName, description: s.shortBio || s.story || `Handmade products by ${s.displayName}.`, path: clean, image: s.coverImage?.url,
        jsonLd: [sellerLd(site, s), breadcrumbLd(site, [{ name: 'Home', path: '/' }, { name: 'Meet our Sakhis', path: '/meet-our-sakhis' }, { name: s.displayName }])],
        summary: `<h1>${escapeHtml(s.displayName)}</h1><p>${escapeHtml(s.story || s.shortBio || '')}</p>${productLinks(items)}`,
      };
    }
    if (kind === 'collections' && slug && !sub) {
      const c = await pub.getCollection(slug);
      const items = (await searchProducts({ collection: c.slug, page: 1, pageSize: 24, facets: false })).items;
      return {
        status: 200, title: c.title, description: c.description || `${c.title}: handmade pieces from women makers.`, path: clean, image: c.image?.url,
        jsonLd: [breadcrumbLd(site, [{ name: 'Home', path: '/' }, { name: 'Collections', path: '/collections' }, { name: c.title }])],
        summary: `<h1>${escapeHtml(c.title)}</h1><p>${escapeHtml(c.description ?? '')}</p>${productLinks(items)}`,
      };
    }
    if (kind === 'crafts' && slug && !sub) {
      const c = await pub.getCraft(slug);
      const items = await listed({ craft: [c.slug] });
      return { status: 200, title: c.name, description: c.description || `${c.name}: products and makers on Sakhi Cart.`, path: clean, jsonLd: [], summary: `<h1>${escapeHtml(c.name)}</h1><p>${escapeHtml(c.description ?? '')}</p>${productLinks(items)}` };
    }
    if (kind === 'regions' && slug && !sub) {
      const r = await pub.getRegion(slug);
      const items = await listed({ region: [r.slug] });
      return { status: 200, title: `Crafts of ${r.name}`, description: r.description || `Handmade products and makers from ${r.name}.`, path: clean, image: r.image?.url, jsonLd: [], summary: `<h1>Crafts of ${escapeHtml(r.name)}</h1>${productLinks(items)}` };
    }
    if (kind === 'districts' && slug && sub && parts.length === 3) {
      const d = await getDistrict(slug, sub);
      const items = d.productCount ? await listed({ district: [d.id] }) : [];
      const title = `Handmade products from ${d.name}, ${d.state.name}`;
      return {
        status: 200, title, description: `Shop handmade products from women-led sellers based in ${d.name} district, ${d.state.name}.`, path: clean,
        jsonLd: [breadcrumbLd(site, [{ name: 'Home', path: '/' }, { name: 'Districts', path: '/districts' }, { name: d.name }])],
        summary: `<h1>${escapeHtml(title)}</h1>${productLinks(items)}`,
      };
    }
    if (kind === 'journal' && slug && !sub) {
      const page = await publicPage(slug).catch((error) => { if (error.status === 404) return null; throw error; });
      // Built-in craft guides are not in the CMS; the app renders them. Without a CMS page the generic tags are used.
      if (!page || !['STORY', 'JOURNAL'].includes(page.type)) return { status: 200, title: 'Journal', description: STATIC_PAGES['/journal'].description, path: clean, jsonLd: [], summary: '' };
      return {
        status: 200, type: 'article', title: page.seoTitle || page.title, description: page.seoDescription || page.summary || '', path: clean, image: page.imageUrl,
        jsonLd: [{ '@context': 'https://schema.org', '@type': 'Article', headline: page.title, ...(page.publishedAt && { datePublished: new Date(page.publishedAt).toISOString() }), ...(page.imageUrl && { image: absolute(site, page.imageUrl) }), author: { '@type': 'Organization', name: SITE }, publisher: { '@type': 'Organization', name: SITE } }],
        summary: `<h1>${escapeHtml(page.title)}</h1>${String(page.body ?? '').split(/\n\s*\n/).filter(Boolean).map((p) => `<p>${escapeHtml(p.trim())}</p>`).join('')}`,
      };
    }
    return notFound;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return notFound;
    throw error;
  }
}

// ---- Template --------------------------------------------------------------------------------------------------------

let cached = { file: null, mtimeMs: 0, html: null };

/** The built storefront index.html, re-read when a deployment replaces it. */
export async function loadTemplate(file = env.seo.indexFile) {
  if (!file) throw new ApiError(503, 'SEO_NOT_CONFIGURED', 'Page rendering is not configured (STOREFRONT_INDEX_FILE).');
  const stat = await fs.stat(file);
  if (cached.file !== file || cached.mtimeMs !== stat.mtimeMs) cached = { file, mtimeMs: stat.mtimeMs, html: await fs.readFile(file, 'utf8') };
  return cached.html;
}

/** index.html with the page's head tags (in place of the static ones) and its summary inside #root. */
export function renderHtml(template, page, site) {
  const fullTitle = page.title ? `${page.title} | ${SITE}` : DEFAULT_TITLE;
  const description = clip(page.description || DEFAULT_DESCRIPTION);
  const url = `${site}${page.path === '/' ? '/' : page.path}`;
  const image = absolute(site, page.image) ?? `${site}/og-default.jpg`;
  const robots = page.noindex || !env.seo.allowIndexing ? 'noindex, nofollow' : 'index, follow';
  const tags = [
    `<title data-static-meta>${escapeHtml(fullTitle)}</title>`,
    `<meta data-static-meta name="description" content="${escapeHtml(description)}" />`,
    `<meta data-static-meta name="robots" content="${robots}" />`,
    `<link data-static-meta rel="canonical" href="${escapeHtml(url)}" />`,
    `<meta data-static-meta property="og:site_name" content="${SITE}" />`,
    '<meta data-static-meta property="og:locale" content="en_IN" />',
    `<meta data-static-meta property="og:type" content="${escapeHtml(page.type === 'product' ? 'product' : page.type === 'article' ? 'article' : 'website')}" />`,
    `<meta data-static-meta property="og:title" content="${escapeHtml(fullTitle)}" />`,
    `<meta data-static-meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta data-static-meta property="og:url" content="${escapeHtml(url)}" />`,
    `<meta data-static-meta property="og:image" content="${escapeHtml(image)}" />`,
    '<meta data-static-meta name="twitter:card" content="summary_large_image" />',
    `<meta data-static-meta name="twitter:title" content="${escapeHtml(fullTitle)}" />`,
    `<meta data-static-meta name="twitter:description" content="${escapeHtml(description)}" />`,
    `<meta data-static-meta name="twitter:image" content="${escapeHtml(image)}" />`,
    ...page.jsonLd.map((ld) => `<script data-static-meta type="application/ld+json">${safeJson(ld)}</script>`),
  ].join('\n    ');
  // Replace the template's own static tags (title, meta and link lines marked data-static-meta) with the page's.
  let html = template.replace(/^[ \t]*<(title|meta|link)\b[^>]*\bdata-static-meta\b[^>]*>(?:[^<]*<\/title>)?[ \t]*\r?\n/gm, '');
  html = html.replace(/<\/head>/i, `    ${tags}\n  </head>`);
  if (page.summary) html = html.replace(/<div id="root"><\/div>/, `<div id="root"><main data-prerendered>${page.summary}</main></div>`);
  return html;
}

// ---- Sitemap ---------------------------------------------------------------------------------------------------------

const select = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
const PUBLIC = `FROM products p JOIN sellers s ON s.id = p.seller_id AND s.status = 'ACTIVE' JOIN categories c ON c.id = p.category_id AND c.is_active
                LEFT JOIN categories pc ON pc.id = c.parent_id WHERE p.status IN ('ACTIVE','OUT_OF_STOCK') AND (pc.id IS NULL OR pc.is_active)`;

/** Every public storefront URL, with the last change where it is known. */
export async function sitemapEntries() {
  const [products, categories, sellers, collections, crafts, regions, pages, districts] = await Promise.all([
    select(`SELECT p.slug, p.updated_at ${PUBLIC} ORDER BY p.slug`),
    select(`SELECT c.slug, pc.slug AS parent FROM categories c LEFT JOIN categories pc ON pc.id = c.parent_id
             WHERE c.is_active AND (pc.id IS NULL OR pc.is_active) ORDER BY coalesce(pc.sort_order, c.sort_order), c.sort_order, c.slug`),
    select(`SELECT DISTINCT s.slug ${PUBLIC} ORDER BY s.slug`),
    select('SELECT slug, updated_at FROM collections WHERE is_active ORDER BY sort_order, slug'),
    select(`SELECT DISTINCT cr.slug FROM crafts cr JOIN products p ON p.craft_id = cr.id JOIN sellers s ON s.id = p.seller_id AND s.status = 'ACTIVE'
             JOIN categories c ON c.id = p.category_id AND c.is_active LEFT JOIN categories pc ON pc.id = c.parent_id
            WHERE p.status IN ('ACTIVE','OUT_OF_STOCK') AND (pc.id IS NULL OR pc.is_active) ORDER BY cr.slug`),
    select(`SELECT DISTINCT r.slug FROM regions r JOIN sellers s ON s.region_id = r.id AND s.status = 'ACTIVE'
             JOIN products p ON p.seller_id = s.id AND p.status IN ('ACTIVE','OUT_OF_STOCK') ORDER BY r.slug`),
    select("SELECT slug, published_at FROM cms_pages WHERE status = 'PUBLISHED' AND locale = 'en' AND page_type IN ('STORY','JOURNAL') ORDER BY slug"),
    // Districts with products on sale only: an empty district page is not worth indexing.
    select(`SELECT DISTINCT r.slug AS state, d.slug FROM districts d JOIN regions r ON r.id = d.region_id AND r.is_active
             JOIN sellers s ON s.district_id = d.id AND s.status = 'ACTIVE'
             JOIN products p ON p.seller_id = s.id AND p.status IN ('ACTIVE','OUT_OF_STOCK')
             JOIN categories c ON c.id = p.category_id AND c.is_active LEFT JOIN categories pc ON pc.id = c.parent_id
            WHERE d.is_active AND (pc.id IS NULL OR pc.is_active) ORDER BY 1, 2`),
  ]);
  return [
    ...Object.keys(STATIC_PAGES).map((path) => ({ path })),
    ...categories.map((c) => ({ path: c.parent ? `/category/${c.parent}/${shortSub(c.slug, c.parent)}` : `/category/${c.slug}` })),
    ...collections.map((c) => ({ path: `/collections/${c.slug}`, lastmod: c.updated_at })),
    ...products.map((p) => ({ path: `/products/${p.slug}`, lastmod: p.updated_at })),
    ...sellers.map((s) => ({ path: `/sellers/${s.slug}` })),
    ...crafts.map((c) => ({ path: `/crafts/${c.slug}` })),
    ...regions.map((r) => ({ path: `/regions/${r.slug}` })),
    ...districts.map((d) => ({ path: `/districts/${d.state}/${d.slug}` })),
    ...pages.map((p) => ({ path: `/journal/${p.slug}`, lastmod: p.published_at })),
  ];
}

export async function sitemapXml(site) {
  const entries = await sitemapEntries();
  const url = (e) => `  <url><loc>${escapeHtml(`${site}${e.path}`)}</loc>${e.lastmod ? `<lastmod>${new Date(e.lastmod).toISOString().slice(0, 10)}</lastmod>` : ''}</url>`;
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...entries.map(url), '</urlset>', ''].join('\n');
}
