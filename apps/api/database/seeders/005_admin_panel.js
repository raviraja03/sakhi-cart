// Admin panel (Milestone 2): new permissions (customers.manage, reports.export) on databases seeded before this phase, and
// the storefront's homepage sections so the CMS can show, hide and reorder them. Idempotent; safe in every environment.
import { models } from '../../src/db/models/index.js';
import { up as syncRolesAndPermissions } from './001_roles_permissions.js';

export const HOMEPAGE_SECTIONS = [
  ['hero', 'Hero banner', 'Rotating homepage banners'],
  ['categories', 'Shop by category', null],
  ['identity', 'Handmade, ODOP, GI and SHG', 'Verified classifications'],
  ['best_sellers', 'Best sellers', 'Featured products'],
  ['regional', 'Crafts by region', null],
  ['sakhis', 'Meet our Sakhis', 'Seller stories'],
  ['new_arrivals', 'New arrivals', null],
  ['festive', 'Festive collection', null],
  ['mission', 'Our mission', null],
  ['how_it_works', 'How it works', null],
  ['impact', 'Impact', null],
  ['testimonials', 'Testimonials', null],
  ['journal', 'From the journal', null],
  ['cta', 'Corporate gifting', 'Bulk enquiry call to action'],
  ['newsletter', 'Newsletter', null],
];

export async function up(context) {
  await syncRolesAndPermissions(context);
  // A proposal until the client sets the returns window (TRD 18): earnings are settled this many days after delivery.
  await models.SystemSetting.bulkCreate(
    [{ key: 'finance.settlement_hold_days', value: 7, description: 'Days after delivery before a seller\'s earning can be settled (returns window). Proposal: confirm with the client.', isPublic: false }],
    { transaction: context.transaction, ignoreDuplicates: true },
  );
  await models.HomepageSection.bulkCreate(
    HOMEPAGE_SECTIONS.map(([sectionKey, title, subtitle], index) => ({ sectionKey, title, subtitle, sortOrder: (index + 1) * 10 })),
    { transaction: context.transaction, ignoreDuplicates: true },
  );
}

export async function down({ transaction }) {
  await models.HomepageSection.destroy({ where: { sectionKey: HOMEPAGE_SECTIONS.map(([k]) => k) }, transaction });
  await models.Permission.destroy({ where: { code: ['customers.manage', 'reports.export'] }, transaction });
}
