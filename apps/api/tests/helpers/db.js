import pg from 'pg';
import { buildConnectionUrl, sequelize } from '../../src/db/sequelize.js';
import { createMigrator, createSeeder, withMigrationLock } from '../../database/migrator.js';
import { env } from '../../src/config/env.js';

const REFERENCE_TABLES = ['roles', 'permissions', 'role_permissions', 'categories', 'regions', 'crafts', 'system_settings'];

export function assertTestDatabase() {
  const name = new URL(buildConnectionUrl()).pathname.slice(1);
  if (env.nodeEnv !== 'test' || !name.endsWith('_test')) {
    throw new Error(`Refusing to run tests against "${name}" (NODE_ENV=${env.nodeEnv}). The database name must end in _test.`);
  }
  return name;
}

/** Creates the dedicated test database if it does not exist yet. */
export async function ensureTestDatabase() {
  const name = assertTestDatabase();
  const url = new URL(buildConnectionUrl());
  url.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: url.toString() });
  await admin.connect();
  try {
    const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    // UTF-8 whatever the operating system's locale (Windows defaults to WIN1252, which cannot store Hindi or the rupee sign).
    if (!rowCount) await admin.query(`CREATE DATABASE "${name}" WITH ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0`);
  } finally {
    await admin.end();
  }
}

/** Brings the test database to the latest schema and loads the reference seeders. */
export async function prepareDatabase() {
  await ensureTestDatabase();
  await withMigrationLock(async () => {
    await createMigrator().up();
    await createSeeder().up();
  });
}

/** Forgets which seeders ran and loads them again (they are idempotent). */
export async function reseed() {
  assertTestDatabase();
  await sequelize.query("DELETE FROM schema_seeds");
  await withMigrationLock(() => createSeeder().up());
}

/** Removes everything the tests created, keeping reference data. */
export async function clearTransactionalData() {
  assertTestDatabase();
  const [rows] = await sequelize.query(
    `SELECT c.relname AS name FROM pg_class c WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace`,
  );
  const tables = rows.map((r) => r.name).filter((n) => !REFERENCE_TABLES.includes(n) && !n.startsWith('schema_'));
  // TRUNCATE users ... CASCADE also empties reference tables that point at users (updated_by), so keep their rows and put
  // them back, without the user link.
  const keep = {};
  for (const t of USER_LINKED_REFERENCE) {
    keep[t] = (await sequelize.query(`SELECT * FROM "${t}"`))[0].map((r) => ({ ...r, updated_by: null }));
  }
  // Emptying ~70 tables can take longer than the 15 s statement timeout on a busy machine: lift it for this one statement.
  await sequelize.transaction(async (transaction) => {
    await sequelize.query('SET LOCAL statement_timeout = 0', { transaction });
    await sequelize.query(`TRUNCATE ${tables.map((t) => `"${t}"`).join(', ')} CASCADE`, { transaction });
  });
  for (const [t, list] of Object.entries(keep)) {
    const json = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, ['value', 'config'].includes(k) ? JSON.stringify(v) : v])); // jsonb columns
    if (list.length) await sequelize.getQueryInterface().bulkInsert(t, list.map(json));
  }
}
const USER_LINKED_REFERENCE = ['system_settings', 'homepage_sections'];

export { sequelize };
