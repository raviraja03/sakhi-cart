import { useLocation } from 'react-router-dom';
import { absoluteUrl, clip, seo } from '../../lib/seo.js';
import { languageInfo } from '../../i18n/config.js';
import { useT } from '../../i18n/useT.js';

/**
 * Per-page <head> metadata. React 19 hoists these elements into <head>. Every page renders exactly one PageMeta:
 * title, description, canonical URL, robots, Open Graph and Twitter card.
 *
 * - `noindex` is for pages that must never appear in search results (cart, checkout, search results, not-found...).
 * - Sites that are not yet cleared for indexing (VITE_ALLOW_INDEXING unset) are noindex everywhere.
 * - `image` is a path or URL (a product photo, for example); the default share card is used otherwise.
 *
 * The static tags in index.html (marked data-static-meta) are for crawlers that do not run JavaScript. They are
 * removed at start-up (see main.jsx) so each page's tags are the only ones present.
 */
export default function PageMeta({ title, description, image, type = 'website', noindex = false }) {
  const t = useT();
  const { pathname } = useLocation();
  const siteName = t('nav.brand');
  const fullTitle = title ? `${title} | ${siteName}` : t('shell.meta.defaultTitle');
  const desc = clip(description ?? t('shell.meta.defaultDescription'));
  const url = absoluteUrl(pathname);
  const img = absoluteUrl(image ?? seo.defaultImage);
  const robots = noindex || !seo.allowIndexing ? 'noindex, nofollow' : 'index, follow';

  return (
    <>
      <title>{fullTitle}</title>
      <meta name="description" content={desc} />
      <meta name="robots" content={robots} />
      <link rel="canonical" href={url} />
      <meta property="og:site_name" content={siteName} />
      <meta property="og:locale" content={languageInfo(t.lang).ogLocale} />
      <meta property="og:type" content={type} />
      <meta property="og:title" content={fullTitle} />
      <meta property="og:description" content={desc} />
      <meta property="og:url" content={url} />
      <meta property="og:image" content={img} />
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={fullTitle} />
      <meta name="twitter:description" content={desc} />
      <meta name="twitter:image" content={img} />
    </>
  );
}
