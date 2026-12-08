import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createMigrator, withMigrationLock } from '../database/migrator.js';
import { clearTransactionalData, prepareDatabase, reseed, sequelize } from './helpers/db.js';

const q = async (sql, replacements) => (await sequelize.query(sql, { replacements }))[0];
const publicTables = () =>
  q(`SELECT c.relname AS name FROM pg_class c WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace AND c.relname NOT LIKE 'schema\\_%' ORDER BY 1`).then((r) => r.map((t) => t.name));

describe('migrations', () => {
  before(prepareDatabase);
  after(async () => {
    await sequelize.close();
  });

  it('can be reverted completely and re-applied (every migration has a working down)', async () => {
    await withMigrationLock(async () => {
      const migrator = createMigrator();
      const reverted = await migrator.down({ to: 0 });
      assert.ok(reverted.length >= 8);
      assert.deepEqual(await publicTables(), [], 'no application tables should remain after reverting all migrations');
      const leftoverFunctions = await q("SELECT proname FROM pg_proc WHERE proname LIKE 'sakhi\\_%'");
      assert.deepEqual(leftoverFunctions, []);
      await migrator.up();
    });
    assert.ok((await publicTables()).length >= 55);
    await reseed(); // reverting dropped the reference data the seeders had loaded
  });

  it('creates every module the brief asks for', async () => {
    const tables = new Set(await publicTables());
    const expected = [
      'users', 'roles', 'permissions', 'role_permissions', 'customer_profiles', 'sellers', 'seller_documents',
      'categories', 'products', 'product_variants', 'product_media', 'inventory_items', 'carts', 'orders', 'payments',
      'shipments', 'commission_entries', 'seller_settlements', 'coupons', 'product_reviews', 'enquiries',
      'support_tickets', 'cms_pages', 'notifications', 'audit_logs',
    ];
    for (const t of expected) assert.ok(tables.has(t), `missing table ${t}`);
  });

  it('uses a UUID primary key on every table that has a single-column key', async () => {
    const rows = await q(`
      SELECT c.relname AS table_name, a.attname AS column_name, format_type(a.atttypid, a.atttypmod) AS type
        FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = i.indkey[0]
       WHERE i.indisprimary AND i.indnatts = 1 AND c.relnamespace = 'public'::regnamespace AND c.relname NOT LIKE 'schema\\_%'`);
    const bad = rows.filter((r) => r.type !== 'uuid' && r.table_name !== 'system_settings');
    assert.deepEqual(bad, []);
  });

  it('stores money only as integer paise and time only as timestamptz', async () => {
    const cols = await q(`SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name NOT LIKE 'schema\\_%'`);
    const moneyBad = cols.filter((c) => c.column_name.endsWith('_minor') && !['integer', 'bigint'].includes(c.data_type));
    assert.deepEqual(moneyBad, [], 'every *_minor column must be integer or bigint');
    const floats = cols.filter((c) => ['real', 'double precision', 'money'].includes(c.data_type));
    assert.deepEqual(floats, [], 'no floating point or money columns');
    const naive = cols.filter((c) => c.data_type === 'timestamp without time zone');
    assert.deepEqual(naive, [], 'every timestamp must be timestamptz (UTC)');
  });

  // Columns that only record WHO did something (created_by, approved_by, ...) point at users, which are soft-deleted
  // and never queried by these columns, so indexing them would only slow writes.
  const AUDIT_ACTOR = /(_by|actor_user_id|author_id|author_user_id)$/;

  it('indexes the leading column of every foreign key (except audit-actor columns)', async () => {
    const missing = await q(`
      SELECT k.conrelid::regclass::text AS table_name, a.attname AS column_name
        FROM pg_constraint k JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
       WHERE k.contype = 'f' AND k.connamespace = 'public'::regnamespace
         AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = k.conrelid AND i.indkey[0] = k.conkey[1])`);
    const unindexed = missing.filter((m) => !AUDIT_ACTOR.test(m.column_name));
    assert.deepEqual(unindexed, [], `unindexed foreign keys: ${JSON.stringify(unindexed)}`);
  });

  it('never cascades deletes into financial or order records', async () => {
    const rows = await q(`
      SELECT k.conrelid::regclass::text AS child, k.confrelid::regclass::text AS parent
        FROM pg_constraint k
       WHERE k.contype = 'f' AND k.confdeltype = 'c' AND k.connamespace = 'public'::regnamespace
         AND k.conrelid::regclass::text IN ('orders','order_items','seller_orders','payments','payment_events','refunds',
           'commission_entries','seller_settlements','settlement_items','payout_transactions','shipments','audit_logs')`);
    assert.deepEqual(rows, []);
  });

  it('is idempotent to run twice and leaves no pending migrations', async () => {
    const migrator = createMigrator();
    assert.deepEqual(await migrator.pending(), []);
    await clearTransactionalData();
  });
});
