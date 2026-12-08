import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';
import { Umzug, SequelizeStorage } from 'umzug';
import { sequelize, buildConnectionUrl } from '../src/db/sequelize.js';
import { env } from '../src/config/env.js';
import { logger } from '../src/config/logger.js';

// Compact console output for CLI runs (the structured logger is for the server).
const cliLogger = {
  info: (m) => {
    if (m.event) console.log('  ' + m.event + ' ' + m.name + (m.durationSeconds ? ' (' + m.durationSeconds + 's)' : ''));
  },
  warn: (m) => console.warn(m),
  error: (m) => console.error(m),
  debug: () => {},
};

const here = path.dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = path.join(here, 'migrations');
export const SEEDERS_DIR = path.join(here, 'seeders');

// Arbitrary constant; guarantees only one migrate/seed process runs at a time per database.
const ADVISORY_LOCK_ID = 7_345_001;

/** Splits a "-- migrate:up / -- migrate:down" SQL file into its two halves. */
export function splitMigration(sql) {
  const [upPart, downPart = ''] = sql.split(/^-- migrate:down[ \t]*$/m);
  return { up: upPart.replace(/^-- migrate:up[ \t]*$/m, '').trim(), down: downPart.trim() };
}

function runInTransaction(sql) {
  return sequelize.transaction(async (transaction) => {
    await sequelize.query(sql, { transaction, raw: true });
  });
}

export function createMigrator() {
  return new Umzug({
    migrations: {
      glob: ['*.sql', { cwd: MIGRATIONS_DIR }],
      resolve: ({ name, path: filePath }) => ({
        name,
        up: async () => {
          const { up } = splitMigration(await fs.readFile(filePath, 'utf8'));
          await runInTransaction(up);
        },
        down: async () => {
          const { down } = splitMigration(await fs.readFile(filePath, 'utf8'));
          if (!down) throw new Error(`Migration ${name} has no "-- migrate:down" section`);
          await runInTransaction(down);
        },
      }),
    },
    context: sequelize,
    storage: new SequelizeStorage({ sequelize, tableName: 'schema_migrations', modelName: 'SchemaMigration' }),
    logger: cliLogger,
  });
}

export function createSeeder() {
  return new Umzug({
    migrations: {
      glob: ['*.js', { cwd: SEEDERS_DIR }],
      resolve: ({ name, path: filePath }) => ({
        name,
        up: async () => {
          const seeder = await import(pathToFileURL(filePath).href);
          if (seeder.environments && !seeder.environments.includes(env.nodeEnv)) {
            logger.info({ seeder: name, nodeEnv: env.nodeEnv }, 'seeder skipped for this environment');
            return;
          }
          await sequelize.transaction((transaction) => seeder.up({ sequelize, transaction, env, logger }));
        },
        down: async () => {
          const seeder = await import(pathToFileURL(filePath).href);
          if (!seeder.down) throw new Error(`Seeder ${name} has no down()`);
          await sequelize.transaction((transaction) => seeder.down({ sequelize, transaction, env, logger }));
        },
      }),
    },
    context: sequelize,
    storage: new SequelizeStorage({ sequelize, tableName: 'schema_seeds', modelName: 'SchemaSeed' }),
    logger: cliLogger,
  });
}

/** Runs fn while holding a session-level advisory lock on a dedicated connection. */
export async function withMigrationLock(fn) {
  const client = new pg.Client({
    connectionString: buildConnectionUrl(),
    ...(env.db.ssl ? { ssl: { rejectUnauthorized: true } } : {}),
  });
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK_ID]);
    return await fn();
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_ID]).catch(() => {});
    await client.end();
  }
}
