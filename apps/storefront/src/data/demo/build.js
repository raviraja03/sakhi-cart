import { categories, crafts, regions } from './reference.js';
import { sellers } from './sellers.js';
import { districtIdFor, districts } from './districts.js';
import { productRows } from './products.js';
import { buildImage } from './images.js';
import { demoRating } from './reviews.js';

export function slugify(text) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

const DAY = 86_400_000;
// Fixed reference date keeps demo data deterministic (no Date.now()).
const NEWEST = Date.UTC(2026, 10, 28);

const byKey = (list, key = 'slug') => new Map(list.map((x) => [x[key], x]));
const categoryMap = byKey(categories);
const craftMap = byKey(crafts);
const regionMap = byKey(regions);
const sellerMap = byKey(sellers, 'id');

const verified = () => ({ status: 'verified', evidenceRef: 'DEMO-ONLY' });
const none = () => ({ status: 'none' });

/** Expands compact rows into the full, denormalised product shape the (mock) API returns. */
export function buildProducts() {
  return productRows.map((row, index) => {
    const [id, title, categorySlug, subcategorySlug, sellerId, craftSlug, pricePaise, o = {}] = row;
    const category = categoryMap.get(categorySlug);
    const sub = category?.subcategories.find((s) => s.slug === subcategorySlug);
    const seller = sellerMap.get(sellerId);
    const craft = craftMap.get(craftSlug);
    const region = regionMap.get(seller?.regionSlug);
    if (!category || !sub || !seller || !craft || !region) throw new Error(`Bad demo product row: ${id}`);
    if (!o.img) throw new Error(`Product ${id} has no photo`);

    const comparePricePaise = o.was ?? null;
    const discountPercent = comparePricePaise && comparePricePaise > pricePaise
      ? Math.round(((comparePricePaise - pricePaise) / comparePricePaise) * 100)
      : 0;

    return {
      id,
      slug: slugify(title),
      title,
      shortDescription: o.blurb ?? '',
      description: `${o.blurb ?? ''} ${craft.description}`.trim(),
      categorySlug,
      categoryName: category.name,
      subcategorySlug,
      subcategoryName: sub.name,
      sellerId,
      sellerSlug: seller.slug,
      sellerName: seller.displayName,
      sellerLocation: `${seller.district}, ${region.name}`,
      districtId: districtIdFor(seller),
      sellerDistrict: (() => {
        const d = districts.find((x) => x.id === districtIdFor(seller));
        const state = d && regions.find((r) => r.slug === d.regionSlug);
        return d ? { slug: d.slug, name: d.name, nameHi: d.nameHi, state: { slug: d.regionSlug, name: state?.name ?? d.regionSlug } } : null;
      })(),
      craftSlug,
      craftName: craft.name,
      craftDescription: craft.description,
      regionSlug: region.slug,
      regionName: region.name,
      materials: o.mat ?? [],
      colour: o.col ?? null,
      dimensions: o.dims ?? null,
      weightGrams: o.grams ?? null,
      careInstructions: o.care ?? null,
      pricePaise,
      comparePricePaise,
      discountPercent,
      currency: 'INR',
      sku: `SC-${id.toUpperCase()}`,
      stockStatus: o.stock ?? 'in_stock',
      leadTimeDays: o.made ?? null,
      variants: o.variants ?? [],
      images: [buildImage(o.img, { alt: `${title} (illustrative photo)`, focus: o.focus })],
      art: craft.art,
      tags: o.tags ?? [],
      isNew: !!o.isNew,
      isBestSeller: !!o.best,
      popularityScore: o.pop ?? 30,
      // New items are recent; everything else is spread over the previous weeks by list position.
      createdAt: new Date(NEWEST - (o.isNew ? (index % 9) * DAY : (12 + index) * DAY)).toISOString(),
      rating: demoRating(id, { isNew: !!o.isNew }),
      provenance: {
        handmade: o.hand !== false,
        odop: o.odop ? verified() : none(),
        gi: o.gi ? verified() : none(),
        shg: seller.groupType === 'shg' ? verified() : none(),
      },
      isDemo: true,
    };
  });
}

export const products = buildProducts();
