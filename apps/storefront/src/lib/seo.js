/**
 * Site-wide SEO settings, read from build-time environment variables (see .env.example):
 *  - VITE_SITE_URL         public origin of the deployed site, e.g. https://demo.example.com (no trailing slash)
 *  - VITE_ALLOW_INDEXING   "true" lets search engines index the site. Anything else (the default) tells them not to:
 *                          Milestone 1 is a demo with sample data and must stay out of search results.
 */
const env = import.meta.env;

export const seo = {
  siteName: 'Sakhi Cart',
  defaultTitle: 'Sakhi Cart | Empowering Indian women through commerce',
  defaultDescription:
    'Sakhi Cart is a marketplace for handmade, ODOP, GI-tagged and SHG products from women entrepreneurs and artisans across India.',
  defaultImage: '/og-default.jpg',
  locale: 'en_IN',
  allowIndexing: env.VITE_ALLOW_INDEXING === 'true',
  siteUrl: (env.VITE_SITE_URL || (typeof window !== 'undefined' ? window.location.origin : '')).replace(/\/+$/, ''),
};

/** Turns a path or URL into an absolute URL on this site (social crawlers and canonical links need absolute URLs). */
export function absoluteUrl(pathOrUrl = '/') {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  return `${seo.siteUrl}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
}

/** Search engines show about 155-160 characters. Cuts on a word boundary and adds an ellipsis. */
export function clip(text, max = 158) {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;
}
