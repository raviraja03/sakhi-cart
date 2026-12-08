import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sequelize } from './sequelize.js';

const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'database', 'migrations');

/** Compares migration files with the schema_migrations table, so the API can refuse traffic on an old schema. */
export async function getSchemaStatus() {
  const files = (await fs.readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
  let applied = [];
  try {
    const [rows] = await sequelize.query('SELECT name FROM schema_migrations');
    applied = rows.map((r) => r.name);
  } catch (error) {
    if (error.original?.code !== '42P01') throw error; // 42P01: table does not exist yet => nothing applied
  }
  const pending = files.filter((f) => !applied.includes(f));
  return { total: files.length, applied: files.length - pending.length, pending };
}
