import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { models } from '../src/db/models/index.js';
import { prepareDatabase, sequelize } from './helpers/db.js';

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

  it('round-trips a row through an association', async () => {
    const found = await models.Role.findOne({ where: { code: 'SUPER_ADMIN' }, include: [{ model: models.Permission, as: 'permissions' }] });
    assert.ok(found.permissions.length > 10, 'SUPER_ADMIN should hold the platform permissions');
    const customer = await models.Role.findOne({ where: { code: 'CUSTOMER' }, include: [{ model: models.Permission, as: 'permissions' }] });
    assert.equal(customer.permissions.length, 0);
  });
});
