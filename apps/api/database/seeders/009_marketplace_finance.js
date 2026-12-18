// Marketplace finance (Milestone 2, Phase 8): the new finance permissions on databases seeded before this phase, and the
// finance terms as PROPOSALS. Every value is a business decision (TRD 18) that finance can change in Settings until the
// client approves it. Idempotent: existing values are never overwritten.
import { models } from '../../src/db/models/index.js';
import { up as syncRolesAndPermissions } from './001_roles_permissions.js';

const PROPOSALS = [
  ['finance.settlement_cycle', 'WEEKLY', 'How often sellers are paid. Proposal: confirm with the client.'],
  ['finance.minimum_payout_minor', 0, 'Smallest amount paid out; smaller balances carry over. Proposal: confirm with the client.'],
  ['finance.platform_coupon_funded_by', 'PLATFORM', 'Who pays for platform-wide coupons. Proposal: confirm with the client.'],
  ['finance.refund_commission', 'REVERSE', 'Whether commission is given back when an item is refunded. Proposal: confirm with the client.'],
  ['finance.shipping_to_seller', true, 'Whether the delivery charge is credited to the seller who ships. Proposal: confirm with the client.'],
];

export async function up(context) {
  await syncRolesAndPermissions(context);
  await models.SystemSetting.bulkCreate(
    PROPOSALS.map(([key, value, description]) => ({ key, value, description, isPublic: false })),
    { transaction: context.transaction, ignoreDuplicates: true },
  );
}

export async function down({ transaction }) {
  await models.SystemSetting.destroy({ where: { key: PROPOSALS.map(([k]) => k) }, transaction });
  await models.Permission.destroy({ where: { code: ['commissions.approve', 'settlements.adjust'] }, transaction });
}
