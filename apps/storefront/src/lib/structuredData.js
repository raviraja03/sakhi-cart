import { absoluteUrl, clip, seo } from './seo.js';

/**
 * schema.org JSON-LD for the storefront, the same shapes the API renders for crawlers that do not run JavaScript
 * (apps/api/src/modules/seo). No rating is ever published until there are real reviews.
 */
const AVAILABILITY = { in_stock: 'InStock', low_stock: 'LimitedAvailability', out_of_stock: 'OutOfStock', made_to_order: 'MadeToOrder' };
const rupees = (paise) => (paise / 100).toFixed(2);

export function productStructuredData(product) {
  const url = absoluteUrl(`/products/${product.slug}`);
  const prices = product.skus?.length ? product.skus.map((s) => s.priceMinor) : [product.pricePaise];
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const availability = `https://schema.org/${AVAILABILITY[product.stockStatus] ?? 'InStock'}`;
  const seller = { '@type': 'Organization', name: product.sellerName, url: absoluteUrl(`/sellers/${product.sellerSlug}`) };
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.title,
    description: clip(product.description || product.shortDescription, 5000),
    url,
    ...(product.sku && { sku: product.sku }),
    image: (product.images ?? []).filter((i) => i?.src).map((i) => absoluteUrl(i.src)),
    brand: { '@type': 'Brand', name: product.sellerName },
    category: [product.categoryName, product.subcategoryName].filter(Boolean).join(' > ') || undefined,
    ...(product.materials?.length && { material: product.materials.join(', ') }),
    ...(product.colour && { color: product.colour }),
    offers: low === high
      ? { '@type': 'Offer', url, priceCurrency: 'INR', price: rupees(low), availability, itemCondition: 'https://schema.org/NewCondition', seller }
      : { '@type': 'AggregateOffer', url, priceCurrency: 'INR', lowPrice: rupees(low), highPrice: rupees(high), offerCount: prices.length, availability, seller },
  };
}

/** items: [{ label, to }] as the Breadcrumbs component takes them. */
export function breadcrumbStructuredData(items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.filter((i) => i.label).map((item, i) => ({ '@type': 'ListItem', position: i + 1, name: item.label, ...(item.to && { item: absoluteUrl(item.to) }) })),
  };
}

export function sellerStructuredData(seller) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: seller.displayName,
    url: absoluteUrl(`/sellers/${seller.slug}`),
    ...(seller.tagline && { description: seller.tagline }),
    ...(seller.coverImage?.src && { image: absoluteUrl(seller.coverImage.src) }),
    address: { '@type': 'PostalAddress', addressCountry: 'IN', ...(seller.district && { addressLocality: seller.district }), ...(seller.regionName && { addressRegion: seller.regionName }) },
  };
}

export function siteStructuredData() {
  return [
    { '@context': 'https://schema.org', '@type': 'Organization', name: seo.siteName, url: absoluteUrl('/'), logo: absoluteUrl('/apple-touch-icon.png') },
    {
      '@context': 'https://schema.org', '@type': 'WebSite', name: seo.siteName, url: absoluteUrl('/'),
      potentialAction: { '@type': 'SearchAction', target: absoluteUrl('/search?q={search_term_string}'), 'query-input': 'required name=search_term_string' },
    },
  ];
}

/** JSON for a <script type="application/ld+json">: escaped so the text can never close the element. */
export const safeJson = (value) => JSON.stringify(value)
  .replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026').replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');
