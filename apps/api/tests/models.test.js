import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { models } from '../src/db/models/index.js';
import { prepareDatabase, sequelize } from './helpers/db.js';
import { driftedFiles } from '../scripts/generate-models.js';

describe('Sequelize models match the migrated schema', () => {
  before(prepareDatabase);
  after(() => sequelize.close());

  it('has a model for every table and every column (re-run `npm run db:models` if this fails)', async () => {
    const [cols] = await sequelize.query(`
      SELECT c.table_name, c.column_name FROM information_schema.columns c
       WHERE c.table_schema = 'public' AND c.table_name NOT LIKE 'schema\\_%' AND c.is_generated <> 'ALWAYS'`);
    const dbColumns = new Map();
    for (const { table_name: t, column_name: c } of cols) dbColumns.set(t, [...(dbColumns.get(t) ?? []), c]);

    const modelTables = new Map(Object.values(models).map((m) => [m.getTableName(), m]));
    assert.deepEqual([...modelTables.keys()].sort(), [...dbColumns.keys()].sort(), 'tables and models differ');
    for (const [table, columns] of dbColumns) {
      const fields = Object.values(modelTables.get(table).rawAttributes).map((a) => a.field);
      assert.deepEqual([...fields].sort(), [...columns].sort(), `columns differ for ${table}`);
    }
  });

  it('matches what the schema generates: types, nullability, defaults and relations (not just column names)', async () => {
    // Renders every model file from this (fully migrated) test database with the generator's own code and compares it
    // with the checked-in files. Nothing is written.
    assert.deepEqual(await driftedFiles(sequelize), [], 'run `npm run db:models` against a fully migrated local database');
  });

  it('agrees with the database on every column that may be null', async () => {
    const [cols] = await sequelize.query(`
      SELECT table_name, column_name, is_nullable, column_default FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name NOT LIKE 'schema\\_%' AND is_generated <> 'ALWAYS'`);
    const byTable = new Map(Object.values(models).map((m) => [m.getTableName(), m]));
    const wrong = [];
    for (const c of cols) {
      if (c.column_name === 'created_at' || c.column_name === 'updated_at') continue; // Sequelize-managed timestamps
      const attr = Object.values(byTable.get(c.table_name).rawAttributes).find((a) => a.field === c.column_name);
      const modelSaysRequired = attr.allowNull === false;
      // A NOT NULL column the database fills itself (sequence, gen_random_uuid(), expression) may be left out by the model.
      const dbFills = c.column_default != null && !attr.primaryKey;
      if (c.is_nullable === 'YES' && modelSaysRequired) wrong.push(`${c.table_name}.${c.column_name} is nullable but the model requires it`);
      if (c.is_nullable === 'NO' && !modelSaysRequired && !dbFills && !attr.primaryKey) wrong.push(`${c.table_name}.${c.column_name} is NOT NULL but the model allows null`);
    }
    assert.deepEqual(wrong, []);
  });

  it('keeps the Phase 4 to 6 fields: districts, GI details and a seller type that may be empty while drafting', () => {
    const seller = models.Seller.rawAttributes;
    assert.notEqual(seller.sellerType.allowNull, false, 'sellers.seller_type is nullable since migration 0024');
    for (const name of ['regionId', 'districtId', 'districtSource']) assert.ok(seller[name], `Seller.${name}`);
    assert.ok(models.District?.rawAttributes.nameHi, 'District.nameHi (0022)');
    for (const name of ['giName', 'validUntil']) assert.ok(models.ProductProvenance.rawAttributes[name], `ProductProvenance.${name} (0023)`);
  });

  it('round-trips a row through an association', async () => {
    const found = await models.Role.findOne({ where: { code: 'SUPER_ADMIN' }, include: [{ model: models.Permission, as: 'permissions' }] });
    assert.ok(found.permissions.length > 10, 'SUPER_ADMIN should hold the platform permissions');
    const customer = await models.Role.findOne({ where: { code: 'CUSTOMER' }, include: [{ model: models.Permission, as: 'permissions' }] });
    assert.equal(customer.permissions.length, 0);
  });
});
