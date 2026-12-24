#!/usr/bin/env node
// Usage: node database/cli.js <migrate|migrate:down|migrate:status|seed|seed:undo|check> [--all] [--confirm-production]
//   seed --reference-only   roles, permissions and reference data only; never the demo-data seeders
import { env } from '../src/config/env.js';
import { sequelize } from '../src/db/sequelize.js';
import { createMigrator, createSeeder, isDemoSeeder, withMigrationLock } from './migrator.js';

const [command, ...flags] = process.argv.slice(2);
const has = (flag) => flags.includes(flag);

function requireProductionConfirmation() {
  if (env.isProduction && !has('--confirm-production')) {
    throw new Error('Refusing to run a destructive command in production without --confirm-production.');
  }
}

async function status(umzug, label) {
  const executed = (await umzug.executed()).map((m) => m.name);
  const pending = (await umzug.pending()).map((m) => m.name);
  console.log(`${label}: ${executed.length} applied, ${pending.length} pending`);
  executed.forEach((n) => console.log(`  [x] ${n}`));
  pending.forEach((n) => console.log(`  [ ] ${n}`));
}

const commands = {
  async migrate() {
    const applied = await withMigrationLock(() => createMigrator().up());
    console.log(applied.length ? `Applied: ${applied.map((m) => m.name).join(', ')}` : 'Database is up to date.');
  },
  async 'migrate:down'() {
    requireProductionConfirmation();
    const migrator = createMigrator();
    const reverted = await withMigrationLock(() =>
      has('--all') ? migrator.down({ to: 0 }) : migrator.down(),
    );
    console.log(reverted.length ? `Reverted: ${reverted.map((m) => m.name).join(', ')}` : 'Nothing to revert.');
  },
  async 'migrate:status'() {
    await status(createMigrator(), 'Migrations');
  },
  async seed() {
    if (has('--reference-only')) {
      // Roles, permissions and reference data only: the demo-data seeders are not run and are not recorded, whatever
      // NODE_ENV says. For a real store's database (docs/PRODUCTION_DEPLOYMENT.md, "Seeding a real database").
      const seeder = createSeeder({ referenceOnly: true });
      const applied = await withMigrationLock(async () => {
        const pending = (await seeder.pending()).map((m) => m.name);
        const reference = [];
        const demo = [];
        for (const name of pending) ((await isDemoSeeder(name)) ? demo : reference).push(name);
        if (demo.length) console.log(`Not run (demo data): ${demo.join(', ')}`);
        return reference.length ? seeder.up({ migrations: reference }) : [];
      });
      console.log(applied.length ? `Seeded: ${applied.map((m) => m.name).join(', ')}` : 'Reference seeders are up to date.');
      return;
    }
    const applied = await withMigrationLock(() => createSeeder().up());
    console.log(applied.length ? `Seeded: ${applied.map((m) => m.name).join(', ')}` : 'Seeders are up to date.');
  },
  async 'seed:undo'() {
    requireProductionConfirmation();
    const seeder = createSeeder();
    const reverted = await withMigrationLock(() => (has('--all') ? seeder.down({ to: 0 }) : seeder.down()));
    console.log(reverted.length ? `Reverted: ${reverted.map((m) => m.name).join(', ')}` : 'Nothing to revert.');
  },
  async check() {
    await sequelize.authenticate();
    const [[row]] = await sequelize.query(
      "SELECT version() AS version, current_setting('TimeZone') AS timezone, current_database() AS database, current_setting('server_encoding') AS encoding",
    );
    console.log(`Connected to database "${row.database}" (session time zone ${row.timezone}, encoding ${row.encoding}).`);
    if (row.encoding !== 'UTF8') {
      console.error(`WARNING: the database encoding is ${row.encoding}, not UTF8. Hindi text and the rupee sign cannot be stored. Recreate it with ENCODING 'UTF8' (see apps/api/README.md).`);
      process.exitCode = 1;
    }
    console.log(row.version);
    await status(createMigrator(), 'Migrations');
  },
};

try {
  if (!commands[command]) {
    console.error(`Unknown command "${command ?? ''}". Available: ${Object.keys(commands).join(', ')}`);
    process.exitCode = 2;
  } else {
    await commands[command]();
  }
} catch (error) {
  console.error(`${command} failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await sequelize.close();
}
