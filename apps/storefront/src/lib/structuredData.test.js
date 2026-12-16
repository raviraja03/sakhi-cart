import { describe, expect, it } from 'vitest';
import { breadcrumbStructuredData, productStructuredData, safeJson } from './structuredData.js';

describe('structured data', () => {
  const product = {
    slug: 'dabu-cushion', title: 'Dabu cushion', shortDescription: 'Hand-stamped', description: 'Hand-stamped cotton cushion', sku: 'SC-1',
    images: [{ src: '/media/products/a.webp' }], sellerName: 'Meena Weavers', sellerSlug: 'meena', categoryName: 'Home Decor', subcategoryName: 'Cushions',
    materials: ['Cotton'], colour: 'Indigo', pricePaise: 79900, stockStatus: 'made_to_order',
  };

  it('describes a product with one INR offer, its seller and availability, and no rating', () => {
    const ld = productStructuredData(product);
    expect(ld).toMatchObject({ '@type': 'Product', name: 'Dabu cushion', sku: 'SC-1', brand: { name: 'Meena Weavers' }, category: 'Home Decor > Cushions' });
    expect(ld.offers).toMatchObject({ '@type': 'Offer', priceCurrency: 'INR', price: '799.00', availability: 'https://schema.org/MadeToOrder' });
    expect(ld.image[0]).toMatch(/^https?:\/\/.+\/media\/products\/a\.webp$/);
    expect(ld.aggregateRating).toBeUndefined();
  });

  it('uses a price range when variants are priced differently', () => {
    const ld = productStructuredData({ ...product, stockStatus: 'in_stock', skus: [{ priceMinor: 50000 }, { priceMinor: 65000 }] });
    expect(ld.offers).toMatchObject({ '@type': 'AggregateOffer', lowPrice: '500.00', highPrice: '650.00', offerCount: 2 });
  });

  it('numbers breadcrumbs and never lets text close the script element', () => {
    expect(breadcrumbStructuredData([{ label: 'Home', to: '/' }, { label: 'Cushions' }]).itemListElement.map((i) => [i.position, i.name, Boolean(i.item)]))
      .toEqual([[1, 'Home', true], [2, 'Cushions', false]]);
    const json = safeJson({ name: '</script><script>alert(1)</script>' });
    expect(json).not.toContain('</script>');
    expect(JSON.parse(json).name).toBe('</script><script>alert(1)</script>');
  });
});
