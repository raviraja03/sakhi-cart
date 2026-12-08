// Reference data, safe for every environment, idempotent: regions, crafts, category tree, technical settings.
// Deliberately NOT seeded: commission rates, shipping charges, COD rules, return/refund windows, policies.
// Those are unapproved business decisions (PRD section 11, TRD section 18) and must be entered by the client.
import { createRequire } from 'node:module';
import { models } from '../../src/db/models/index.js';

const reference = createRequire(import.meta.url)('./data/reference.json');

const SETTINGS = [
  { key: 'platform.currency', value: 'INR', description: 'Only INR is supported until multi-currency is approved.', isPublic: true },
  { key: 'platform.display_timezone', value: 'Asia/Kolkata', description: 'Timestamps are stored in UTC and shown in this zone.', isPublic: true },
  { key: 'checkout.stock_reservation_minutes', value: 15, description: 'Technical default for how long stock is held for an unpaid order. Confirm with the client.', isPublic: false },
];

export async function up({ transaction }) {
  const { Region, Craft, Category, SystemSetting } = models;

  await Region.bulkCreate(reference.regions, { transaction, ignoreDuplicates: true });
  const regions = new Map((await Region.findAll({ transaction })).map((r) => [r.slug, r.id]));

  await Craft.bulkCreate(
    reference.crafts.map(({ slug, name, description, regionSlug }) => ({ slug, name, description, primaryRegionId: regions.get(regionSlug) ?? null })),
    { transaction, ignoreDuplicates: true },
  );

  await Category.bulkCreate(
    reference.categories.map(({ slug, name, description, sortOrder }) => ({ slug, name, description, sortOrder })),
    { transaction, ignoreDuplicates: true },
  );
  const parents = new Map((await Category.findAll({ where: { parentId: null }, transaction })).map((c) => [c.slug, c.id]));
  await Category.bulkCreate(
    reference.categories.flatMap((parent) =>
      parent.subcategories.map((sub, index) => ({ slug: `${parent.slug}-${sub.slug}`, name: sub.name, parentId: parents.get(parent.slug), sortOrder: index + 1 })),
    ),
    { transaction, ignoreDuplicates: true },
  );

  await SystemSetting.bulkCreate(SETTINGS, { transaction, ignoreDuplicates: true });
}

export async function down({ transaction }) {
  const { Region, Craft, Category, SystemSetting } = models;
  const parentSlugs = reference.categories.map((c) => c.slug);
  const childSlugs = reference.categories.flatMap((parent) => parent.subcategories.map((sub) => `${parent.slug}-${sub.slug}`));
  await Category.destroy({ where: { slug: childSlugs }, transaction });
  await Category.destroy({ where: { slug: parentSlugs }, transaction });
  await Craft.destroy({ where: { slug: reference.crafts.map((c) => c.slug) }, transaction });
  await Region.destroy({ where: { slug: reference.regions.map((r) => r.slug) }, transaction });
  await SystemSetting.destroy({ where: { key: SETTINGS.map((s) => s.key) }, transaction });
}
