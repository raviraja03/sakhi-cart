import { describe, expect, it } from 'vitest';
import { allCredits, categories, collections, crafts, products, regions, sellers } from './index.js';

const unique = (list) => new Set(list).size === list.length;
const ALLOWED_LICENCE = /^(CC BY|CC0|Public domain)/i;

describe('demo data integrity', () => {
  it('has unique ids, slugs and SKUs', () => {
    expect(unique(products.map((p) => p.id))).toBe(true);
    expect(unique(products.map((p) => p.slug))).toBe(true);
    expect(unique(products.map((p) => p.sku))).toBe(true);
    expect(unique(sellers.map((s) => s.slug))).toBe(true);
    expect(unique(categories.map((c) => c.slug))).toBe(true);
    expect(unique(collections.map((c) => c.slug))).toBe(true);
  });

  it('keeps money as positive integer paise and valid compare prices and discounts', () => {
    for (const p of products) {
      expect(Number.isInteger(p.pricePaise) && p.pricePaise > 0, p.id).toBe(true);
      if (p.comparePricePaise) {
        expect(Number.isInteger(p.comparePricePaise), p.id).toBe(true);
        expect(p.comparePricePaise, p.id).toBeGreaterThan(p.pricePaise);
        expect(p.discountPercent, p.id).toBeGreaterThan(0);
      } else {
        expect(p.discountPercent, p.id).toBe(0);
      }
    }
  });

  it('references only categories, subcategories, sellers, crafts and regions that exist', () => {
    for (const p of products) {
      const cat = categories.find((c) => c.slug === p.categorySlug);
      expect(cat, p.id).toBeTruthy();
      expect(cat.subcategories.some((s) => s.slug === p.subcategorySlug), p.id).toBe(true);
      expect(sellers.some((s) => s.id === p.sellerId), p.id).toBe(true);
      expect(crafts.some((c) => c.slug === p.craftSlug), p.id).toBe(true);
      expect(regions.some((r) => r.slug === p.regionSlug), p.id).toBe(true);
    }
    for (const s of sellers) {
      expect(regions.some((r) => r.slug === s.regionSlug), s.id).toBe(true);
      s.craftSlugs.forEach((c) => expect(crafts.some((x) => x.slug === c), s.id).toBe(true));
    }
  });

  it('gives every product every field the catalogue pages need', () => {
    for (const p of products) {
      for (const field of ['title', 'slug', 'description', 'categoryName', 'subcategoryName', 'sellerName', 'sellerLocation', 'craftName', 'regionName', 'colour', 'dimensions', 'careInstructions', 'sku']) {
        expect(p[field], `${p.id}.${field}`).toBeTruthy();
      }
      expect(p.materials.length, `${p.id}.materials`).toBeGreaterThan(0);
      expect(p.weightGrams, `${p.id}.weight`).toBeGreaterThan(0);
      expect(['in_stock', 'low_stock', 'made_to_order', 'out_of_stock'], p.id).toContain(p.stockStatus);
      expect(typeof p.provenance.handmade, p.id).toBe('boolean');
      expect(Array.isArray(p.variants), p.id).toBe(true);
    }
  });

  it('marks every rating as demo data', () => {
    for (const p of products) {
      expect(p.rating.isDemo, p.id).toBe(true);
      expect(p.rating.average).toBeGreaterThanOrEqual(1);
      expect(p.rating.average).toBeLessThanOrEqual(5);
      expect(Number.isInteger(p.rating.count)).toBe(true);
    }
  });

  it('never marks a classification verified without a demo evidence reference', () => {
    for (const p of products) {
      for (const key of ['odop', 'gi', 'shg']) {
        const claim = p.provenance[key];
        if (claim.status === 'verified') expect(claim.evidenceRef, `${p.id}.${key}`).toBe('DEMO-ONLY');
      }
    }
  });

  it('has at least 40 products with variety to exercise every UI state', () => {
    expect(products.length).toBeGreaterThanOrEqual(40);
    const statuses = new Set(products.map((p) => p.stockStatus));
    ['in_stock', 'low_stock', 'made_to_order', 'out_of_stock'].forEach((s) => expect(statuses.has(s), s).toBe(true));
    expect(products.some((p) => p.comparePricePaise)).toBe(true);
    expect(products.some((p) => p.isNew)).toBe(true);
    expect(products.some((p) => p.isBestSeller)).toBe(true);
    expect(products.some((p) => p.variants.length > 0)).toBe(true);
    expect(products.some((p) => p.provenance.handmade === false)).toBe(true);
    for (const key of ['odop', 'gi', 'shg']) expect(products.some((p) => p.provenance[key].status === 'verified'), key).toBe(true);
  });

  it('covers the product types the brief asks for', () => {
    const has = (re) => products.some((p) => re.test(p.title));
    expect(has(/jewel|jhumka|necklace|bangle/i)).toBe(true);
    expect(has(/bandhani saree/i)).toBe(true);
    expect(has(/blue pottery/i)).toBe(true);
    expect(has(/handbag/i)).toBe(true);
    expect(has(/wooden/i)).toBe(true);
    expect(has(/terracotta/i)).toBe(true);
    expect(has(/handloom|ikat/i)).toBe(true);
    expect(has(/soap/i)).toBe(true);
    expect(has(/kulhad|masala dabba|storage/i)).toBe(true);
  });

  it('gives every category at least one product, and every subcategory at least one', () => {
    for (const c of categories) {
      expect(products.some((p) => p.categorySlug === c.slug), c.slug).toBe(true);
      for (const s of c.subcategories) expect(products.some((p) => p.categorySlug === c.slug && p.subcategorySlug === s.slug), `${c.slug}/${s.slug}`).toBe(true);
    }
  });

  it('gives every product a real, credited, openly licensed photo', () => {
    for (const p of products) {
      expect(p.images.length, p.id).toBeGreaterThanOrEqual(1);
      for (const img of p.images) {
        expect(img.src, p.id).toBeTruthy();
        expect(img.srcSet, p.id).toContain('480w');
        expect(img.alt, p.id).toContain(p.title);
        expect(img.illustrative, p.id).toBe(true);
        expect(img.credit.author, p.id).toBeTruthy();
        expect(img.credit.license, p.id).toMatch(ALLOWED_LICENCE);
        expect(img.credit.source, p.id).toMatch(/^https:\/\/commons\.wikimedia\.org\//);
        expect(allCredits[img.key], p.id).toBeTruthy();
      }
    }
  });

  it('uses each primary photo for only one product (no duplicated pictures in the grid)', () => {
    expect(unique(products.map((p) => p.images[0].key))).toBe(true);
  });

  it('flags every record as demo data', () => {
    expect(products.every((p) => p.isDemo)).toBe(true);
  });
});
