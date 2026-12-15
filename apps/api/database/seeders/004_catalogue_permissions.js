// Milestone 2 catalogue: adds products.verify_claims and links it to the roles that hold product permissions.
// Databases seeded before this phase already recorded 001 as done, so the (idempotent) role sync is run again here.
import { models } from '../../src/db/models/index.js';
import { up as syncRolesAndPermissions } from './001_roles_permissions.js';

export const up = syncRolesAndPermissions;

export async function down({ transaction }) {
  await models.Permission.destroy({ where: { code: 'products.verify_claims' }, transaction });
}
