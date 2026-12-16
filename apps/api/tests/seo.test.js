import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { models } from '../src/db/models/index.js';
import { clearTransactionalData, prepareDatabase, reseed, sequelize } from './helpers/db.js';
import { makeProduct } from './helpers/factories.js';

const app = createApp();
const TEMPLATE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title data-static-meta>Sakhi Cart | Empowering Indian women through commerce</title>
    <meta data-static-meta name="description" content="Default" />
    <link data-static-meta rel="canonical" href="https://shop.example.test/" />
    <script type="module" crossorigin src="/assets/index-abc.js"></script>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`;

describe('storefront page rendering and sitemap', () => {
  let file;
  before(async () => {
    await prepareDatabase();
    await reseed();
    file = path.join(mkdtempSync(path.join(os.tmpdir(), 'sakhi-seo-')), 'index.html');
    writeFileSync(file, TEMPLATE);
  });
  beforeEach(async () => {
    await clearTransactionalData();
    env.seo.indexFile = file;
    env.seo.siteUrl = 'https://shop.example.test';
    env.seo.allowIndexing = true;
  });
  after(async () => {
    env.seo.indexFile = null;
    env.seo.siteUrl = null;
    env.seo.allowIndexing = false;
    await clearTransactionalData();
    await sequelize.close();
  });

  it('renders a product page with its own metadata, Product and BreadcrumbList data, and a plain summary', async () => {
    const { product, seller, variants } = await makeProduct({ title: 'Indigo cushion </script><script>alert(1)</script>', price: 79900, shortDescription: 'Hand-stamped "dabu" cotton' });
    await models.ProductMedia.create({ productId: product.id, objectKey: `products/${product.id}/00000000-0000-4000-8000-000000000001.webp`, isPrimary: true, width: 1200, height: 1200 });
    const res = await request(app).get('/api/v1/seo/page').set('X-Original-URI', `/products/${product.slug}?ref=whatsapp`).expect(200);
    assert.match(res.headers['content-type'], /text\/html/);
    assert.match(res.headers['cache-control'], /max-age=300/);
    const html = res.text;
    assert.equal((html.match(/<title/g) ?? []).length, 1, 'the static title is replaced, not duplicated');
    assert.ok(!html.includes('content="Default"'));
    assert.ok(html.includes(`<link data-static-meta rel="canonical" href="https://shop.example.test/products/${product.slug}" />`));
    assert.ok(html.includes('content="index, follow"'));
    assert.ok(html.includes('property="og:type" content="product"'));
    assert.ok(html.includes('Hand-stamped &quot;dabu&quot; cotton'));
    assert.ok(!html.includes('<script>alert(1)</script>'), 'nothing from the catalogue can inject markup');
    assert.ok(html.includes('<script type="module" crossorigin src="/assets/index-abc.js"></script>'), 'the app still loads');

    const ld = [...html.matchAll(/<script data-static-meta type="application\/ld\+json">([^<]*)<\/script>/g)].map((m) => JSON.parse(m[1]));
    const productLd = ld.find((x) => x['@type'] === 'Product');
    assert.equal(productLd.name, product.title);
    assert.equal(productLd.sku, variants[0].sku);
    assert.deepEqual(productLd.offers, {
      '@type': 'Offer', url: `https://shop.example.test/products/${product.slug}`, priceCurrency: 'INR', price: '799.00',
      availability: 'https://schema.org/InStock', itemCondition: 'https://schema.org/NewCondition',
      seller: { '@type': 'Organization', name: seller.displayName, url: `https://shop.example.test/sellers/${seller.slug}` },
    });
    assert.match(productLd.image[0], /^http:\/\/localhost:\d+\/media\/products\//);
    assert.equal(productLd.aggregateRating, undefined, 'no rating without real reviews');
    assert.equal(ld.find((x) => x['@type'] === 'BreadcrumbList').itemListElement.at(-1).name, product.title);
    assert.match(html, /<div id="root"><main data-prerendered><nav aria-label="Breadcrumb">/);
  });

  it('answers 404 with noindex for unknown or unlisted pages, and 503 when not configured', async () => {
    const { product } = await makeProduct({ status: 'DRAFT' });
    const res = await request(app).get(`/api/v1/seo/page?path=/products/${product.slug}`).expect(404);
    assert.ok(res.text.includes('content="noindex, nofollow"'));
    await request(app).get('/api/v1/seo/page?path=/products/../../etc/passwd').expect(404);
    const home = await request(app).get('/api/v1/seo/page?path=/').expect(200);
    assert.ok(home.text.includes('"@type":"WebSite"'));
    env.seo.indexFile = null;
    await request(app).get('/api/v1/seo/page?path=/').expect(503);
  });

  it('renders category and seller pages with links to their products', async () => {
    const parent = await models.Category.create({ name: 'Home Decor', slug: 'home-decor-x' });
    const child = await models.Category.create({ name: 'Cushions', slug: 'home-decor-x-cushions', parentId: parent.id });
    const { product, seller } = await makeProduct({ category: child });
    const cat = await request(app).get('/api/v1/seo/page?path=/category/home-decor-x/cushions').expect(200);
    assert.ok(cat.text.includes('<title data-static-meta>Cushions | Sakhi Cart</title>'));
    assert.ok(cat.text.includes(`<a href="/products/${product.slug}">`));
    await request(app).get('/api/v1/seo/page?path=/category/home-decor-x/nope').expect(404);
    const sel = await request(app).get(`/api/v1/seo/page?path=/sellers/${seller.slug}`).expect(200);
    assert.ok(sel.text.includes('"@type":"Organization"'));
  });

  it('lists every public URL in the sitemap and nothing unlisted', async () => {
    const { product, seller } = await makeProduct();
    const { product: draft } = await makeProduct({ status: 'DRAFT' });
    const res = await request(app).get('/api/v1/seo/sitemap.xml').expect(200);
    assert.match(res.headers['content-type'], /application\/xml/);
    assert.ok(res.text.includes(`<loc>https://shop.example.test/products/${product.slug}</loc><lastmod>`));
    assert.ok(res.text.includes(`<loc>https://shop.example.test/sellers/${seller.slug}</loc>`));
    assert.ok(res.text.includes('<loc>https://shop.example.test/handmade</loc>'));
    assert.ok(!res.text.includes(draft.slug));
  });
});
