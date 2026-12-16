// DEVELOPMENT ONLY (skipped in test and production): imports the Milestone 1 demo catalogue into PostgreSQL so the
// API-backed storefront can be developed and demonstrated with the same sellers, products, photos and collections.
//
// Source: data/demo-catalogue.json, generated from the storefront's demo data by
//   node apps/storefront/scripts/export-demo-catalogue.mjs
// Everything imported is labelled as demo content: the sellers are FICTIONAL, the products are SAMPLES, and the photos
// are openly licensed, illustrative pictures (credit and licence are stored on each photo). GI / ODOP / SHG / Handmade
// flags are sample values: each claim gets a placeholder evidence file marked DEMO-ONLY and is verified by the seeded
// admin, so it passes the same database guard as a real claim (a verifier outside the seller, with evidence).
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { putMedia } from '../../src/integrations/mediaStore.js';
import { putObject } from '../../src/integrations/storage.js';
import { models } from '../../src/db/models/index.js';
import { processProductImage } from '../../src/modules/catalogue/images.js';

export const environments = ['development'];

const data = createRequire(import.meta.url)('./data/demo-catalogue.json');
const PHOTOS = fileURLToPath(new URL('../../../storefront/src/assets/products/', import.meta.url));
const SELLER_TYPE = { shg: 'SHG', 'artisan-group': 'ARTISAN', cooperative: 'COOPERATIVE', individual: 'HOME_ENTREPRENEUR' };
const STOCK = { in_stock: 25, low_stock: 3, out_of_stock: 0, made_to_order: 0 };
const CLAIMS = [['handmade', 'HANDMADE', 'Made by hand'], ['shg', 'SHG', 'Made by a Self Help Group'], ['gi', 'GI', 'GI-tagged craft'], ['odop', 'ODOP', 'One District One Product']];
const COLLECTIONS = [
  { slug: 'best-sellers', title: 'Best Sellers', description: 'The most-loved pieces in the demo catalogue.', rule: { filters: { flags: ['bestSeller'] }, sort: 'popularity' }, home: 1 },
  { slug: 'new-arrivals', title: 'New Arrivals', description: 'Fresh from the makers.', rule: { filters: { flags: ['new'] }, sort: 'newest' }, home: 2 },
  { slug: 'regional-treasures', title: 'Regional Treasures', description: 'Craft traditions from across India, with verified GI or ODOP classification where shown.', rule: { filters: { identity: ['gi', 'odop'] }, sort: 'popularity' }, home: 3 },
  { slug: 'gifts', title: 'Gifts', description: 'Thoughtful gifts made by hand.', rule: { filters: { tag: 'gifts' }, sort: 'popularity' } },
  { slug: 'festive-gifting', title: 'Festive & Gifting Edit', description: 'Handmade pieces for celebrations, weddings and gifting.', rule: { filters: { tag: 'festive' }, sort: 'popularity' }, home: 4 },
  { slug: 'wedding-favours', title: 'Wedding Favours', description: 'Small keepsakes for wedding guests.', rule: { filters: { tag: 'wedding' }, sort: 'popularity' } },
  { slug: 'under-499', title: 'Under ₹499', description: 'Handmade for less.', rule: { filters: { maxPrice: 49900 }, sort: 'popularity' } },
  { slug: 'under-999', title: 'Under ₹999', description: 'Handmade at friendly prices.', rule: { filters: { maxPrice: 99900 }, sort: 'popularity' } },
];

/** A tiny PDF that says what it is. Stored privately like any evidence file; never shown publicly. */
const EVIDENCE = Buffer.from('%PDF-1.4\n% DEMO-ONLY placeholder evidence for a sample claim in the Sakhi Cart development catalogue. Not a real certificate.\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

/** Every combination of the option groups: [{Size:'S'}, {Size:'M'}] or [{}] when there are none. */
function combinations(groups = []) {
  return groups.reduce((acc, g) => acc.flatMap((combo) => g.values.map((v) => ({ ...combo, [g.name]: v }))), [{}]);
}

export async function up({ transaction, env, logger }) {
  const { User, Region, Craft, Category, Seller, Product, ProductVariant, InventoryItem, ProductMedia, ProductProvenance, ProvenanceEvidence, Collection } = models;
  const admin = await User.findOne({ where: { email: env.seed.adminEmail }, transaction });
  if (!admin) logger.warn('007_demo_catalogue: seeded admin not found; sample claims stay PENDING');
  const regions = new Map((await Region.findAll({ transaction })).map((r) => [r.slug, r]));
  const crafts = new Map((await Craft.findAll({ transaction })).map((c) => [c.slug, c]));
  const categories = new Map((await Category.findAll({ transaction })).map((c) => [c.slug, c]));
  const photosAvailable = existsSync(PHOTOS);
  if (!photosAvailable) logger.warn({ dir: PHOTOS }, '007_demo_catalogue: storefront photos not found; products are imported without photos');

  const sellers = new Map();
  for (const s of data.sellers) {
    const region = regions.get(s.regionSlug);
    const [seller] = await Seller.findOrCreate({
      where: { slug: s.slug },
      defaults: {
        displayName: s.displayName, slug: s.slug, sellerType: SELLER_TYPE[s.groupType] ?? 'OTHER', shortBio: s.tagline, story: s.story,
        regionId: region?.id ?? null, district: s.district, city: s.district, state: region?.name ?? null,
        verificationStatus: 'APPROVED', status: 'ACTIVE', approvedAt: new Date(), approvedBy: admin?.id ?? null,
      },
      transaction,
    });
    sellers.set(s.ref, seller);
  }

  // Shift the demo dates so the newest demo product is "today": New Arrivals then means what it meant in the demo.
  const newest = Math.max(...data.products.map((p) => Date.parse(p.createdAt)));
  const shift = Date.now() - newest;
  let created = 0;
  let photos = 0;
  for (const p of data.products) {
    if (await Product.findOne({ where: { slug: p.slug }, transaction })) continue;
    const seller = sellers.get(p.sellerRef);
    const category = categories.get(`${p.categorySlug}-${p.subcategorySlug}`) ?? categories.get(p.categorySlug);
    const madeToOrder = p.stockStatus === 'made_to_order';
    const published = new Date(Date.parse(p.createdAt) + shift);
    const product = await Product.create({
      sellerId: seller.id, categoryId: category.id, craftId: crafts.get(p.craftSlug)?.id ?? null, regionId: regions.get(p.regionSlug)?.id ?? null,
      title: p.title, slug: p.slug, shortDescription: p.shortDescription, description: p.description, status: 'ACTIVE',
      basePriceMinor: p.pricePaise, compareAtPriceMinor: p.comparePricePaise, isHandmade: p.handmade,
      materials: p.materials.map((m) => m.toLowerCase()), colour: p.colour, careInstructions: p.careInstructions, originState: regions.get(p.regionSlug)?.name ?? null,
      dimensions: p.dimensions ? { text: p.dimensions } : null, weightGrams: p.weightGrams, tags: p.tags.map((t) => t.toLowerCase()),
      madeToOrder, leadTimeDays: madeToOrder ? p.leadTimeDays ?? 14 : null,
      isFeatured: p.isBestSeller, featuredAt: p.isBestSeller ? published : null, featuredRank: p.isBestSeller ? 100 - p.popularityScore : 0,
      submittedAt: published, approvedAt: published, approvedBy: admin?.id ?? null, publishedAt: published,
      createdAt: published,
    }, { transaction });

    for (const [index, options] of combinations(p.optionGroups).entries()) {
      const variant = await ProductVariant.create({
        productId: product.id, sku: `SC-${p.ref.toUpperCase()}-${index + 1}`, title: Object.values(options).join(' / ') || null, optionValues: options,
        priceMinor: p.pricePaise, compareAtPriceMinor: p.comparePricePaise, weightGrams: p.weightGrams, isDefault: index === 0, sortOrder: index,
      }, { transaction });
      await InventoryItem.create({ variantId: variant.id, onHand: STOCK[p.stockStatus] ?? 25, lowStockThreshold: 3, allowBackorder: madeToOrder }, { transaction });
    }

    if (photosAvailable) {
      for (const [index, img] of p.images.entries()) {
        const file = `${PHOTOS}${img.key}.webp`;
        if (!existsSync(file)) continue;
        const image = await processProductImage(readFileSync(file));
        const base = `products/${product.id}/${randomUUID()}`;
        await putMedia(`${base}.webp`, image.full);
        await putMedia(`${base}-sm.webp`, image.small);
        await ProductMedia.create({
          productId: product.id, objectKey: `${base}.webp`, smallKey: `${base}-sm.webp`, mimeType: image.mimeType, sizeBytes: image.sizeBytes,
          width: image.width, height: image.height, altText: img.alt, credit: img.credit, licence: img.licence, sortOrder: index, isPrimary: index === 0,
          checksumSha256: image.checksum,
        }, { transaction });
        photos += 1;
      }
    }

    for (const [flag, type, text] of CLAIMS) {
      if (!p[flag]) continue;
      const claim = await ProductProvenance.create({ productId: product.id, provenanceType: type, claimText: `${text} (sample value, demo data)`, referenceCode: 'DEMO-ONLY', verificationStatus: 'PENDING' }, { transaction });
      if (!admin) continue;
      const objectKey = `sellers/${seller.id}/${randomUUID()}.pdf`;
      await putObject(objectKey, EVIDENCE);
      await ProvenanceEvidence.create({
        provenanceId: claim.id, sellerId: seller.id, objectKey, originalFilename: 'demo-only-placeholder.pdf', mimeType: 'application/pdf', detectedType: 'pdf',
        sizeBytes: EVIDENCE.length, checksumSha256: createHash('sha256').update(EVIDENCE).digest('hex'),
      }, { transaction });
      await claim.update({ verificationStatus: 'VERIFIED', verifiedBy: admin.id, verifiedAt: new Date() }, { transaction });
    }
    created += 1;
  }

  for (const c of COLLECTIONS) {
    await Collection.findOrCreate({
      where: { slug: c.slug },
      defaults: { slug: c.slug, title: c.title, description: c.description, collectionType: 'RULE', rule: c.rule, sortOrder: COLLECTIONS.indexOf(c), isActive: true, showOnHomepage: Boolean(c.home), homepageRank: c.home ?? 0 },
      transaction,
    });
  }
  logger.info({ sellers: data.sellers.length, products: created, photos }, 'demo catalogue imported');
}

// Imported products may already have stock movements, carts and orders pointing at them, so undo archives them (they leave
// the storefront) instead of deleting history. Recreate the development database to remove them completely.
export async function down({ transaction, logger }) {
  const { Product, Collection } = models;
  const [count] = await Product.update(
    { status: 'ARCHIVED', archivedAt: new Date(), isFeatured: false, featuredAt: null },
    { where: { slug: data.products.map((p) => p.slug), status: ['ACTIVE', 'OUT_OF_STOCK'] }, transaction },
  );
  await Collection.update({ isActive: false }, { where: { slug: COLLECTIONS.map((c) => c.slug) }, transaction });
  logger.warn({ archived: count }, '007_demo_catalogue: demo products archived and collections hidden (not deleted)');
}
