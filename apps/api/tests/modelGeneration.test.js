import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pg from 'pg';
import { Sequelize } from 'sequelize';
import { MIGRATIONS_DIR, splitMigration } from '../database/migrator.js';
import { buildConnectionUrl } from '../src/db/sequelize.js';
import { assertCompleteSchema, migrationFiles, missingMigrations, renderAll } from '../scripts/generate-models.js';
import { assertTestDatabase, prepareDatabase, sequelize } from './helpers/db.js';

// Client feedback, Phase 6 review fix: the model generator refuses a database that lacks any migration of this
// checkout, so an older schema (without 0022 districts, 0023 GI details or 0024 nullable seller type) can never be
// regenerated into the newer model files. Uses throwaway local databases whose names end in _test.

const API_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MODELS_DIR = path.join(API_ROOT, 'src', 'db', 'models');
const run = promisify(execFile);

function urlFor(name) {
  const url = new URL(buildConnectionUrl());
  url.pathname = `/${name}`;
  return url;
}

/** A fresh database with the migrations BEFORE `firstMissing` applied, recorded the way the migrator records them. */
async function partialDatabase(name, firstMissing) {
  assert.match(name, /_test$/);
  const adminUrl = urlFor('postgres');
  assert.equal(adminUrl.hostname, '127.0.0.1', 'only the local test server');
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${name}"`);
    await admin.query(`CREATE DATABASE "${name}" WITH ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0`);
  } finally {
    await admin.end();
  }
  const db = new Sequelize(urlFor(name).toString(), { logging: false });
  await db.query('CREATE TABLE schema_migrations (name varchar(255) PRIMARY KEY)');
  for (const file of (await migrationFiles()).filter((f) => f < firstMissing)) {
    const { up } = splitMigration(await fs.readFile(path.join(MIGRATIONS_DIR, file), 'utf8'));
    await db.transaction(async (transaction) => {
      await db.query(up, { transaction, raw: true });
      await db.query('INSERT INTO schema_migrations (name) VALUES (:file)', { replacements: { file }, transaction });
    });
  }
  return db;
}

async function dropDatabase(name) {
  const admin = new pg.Client({ connectionString: urlFor('postgres').toString() });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${name}"`);
  } finally {
    await admin.end();
  }
}

/** A fingerprint of every model file, to prove nothing was written. */
async function modelFingerprint() {
  const files = ['relations.generated.js', ...(await fs.readdir(path.join(MODELS_DIR, 'definitions'))).map((f) => `definitions/${f}`)].sort();
  const hash = createHash('sha256');
  for (const f of files) {
    const stat = await fs.stat(path.join(MODELS_DIR, f));
    hash.update(`${f}:${stat.mtimeMs}:`).update(await fs.readFile(path.join(MODELS_DIR, f)));
  }
  return hash.digest('hex');
}

/** Runs the real generator script against another test database (never apps/api/.env: NODE_ENV=test skips it). */
function generatorAgainst(name, ...args) {
  return run(process.execPath, ['--import', './tests/setup.js', 'scripts/generate-models.js', ...args], {
    cwd: API_ROOT,
    env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: urlFor(name).toString() },
  }).then(
    ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
    (error) => ({ code: error.code, stdout: error.stdout, stderr: error.stderr }),
  );
}

describe('model generation preflight (Phase 6 review fix)', () => {
  const main = assertTestDatabase();
  const PRE_0024 = `${main.replace(/_test$/, '')}_models_pre0024_test`;
  const PRE_0022 = `${main.replace(/_test$/, '')}_models_pre0022_test`;
  let pre0024;
  let pre0022;

  before(async () => {
    await prepareDatabase();
    pre0024 = await partialDatabase(PRE_0024, '0024_simplified_seller_registration.sql');
    pre0022 = await partialDatabase(PRE_0022, '0022_districts.sql');
  });
  after(async () => {
    await pre0024?.close();
    await pre0022?.close();
    await dropDatabase(PRE_0024);
    await dropDatabase(PRE_0022);
    await sequelize.close();
  });

  it('accepts the complete schema (every migration through 0024)', async () => {
    assert.deepEqual(await missingMigrations(sequelize), []);
    await assertCompleteSchema(sequelize);
    const files = await renderAll(sequelize);
    assert.match(files['definitions/sellers.js'], /sellerType: \{ type: DataTypes\.TEXT, field: 'seller_type' \}/, 'nullable seller type');
    assert.match(files['definitions/sellers.js'], /districtSource: /);
    assert.match(files['definitions/catalogue.js'], /giName: /);
  });

  it('refuses a schema missing 0024 and names it', async () => {
    assert.deepEqual(await missingMigrations(pre0024), ['0024_simplified_seller_registration.sql']);
    await assert.rejects(renderAll(pre0024), (e) => /Refusing to generate models/.test(e.message) && /0024_simplified_seller_registration\.sql/.test(e.message));
  });

  it('refuses a schema missing 0022 and 0023 (and 0024) and names them all', async () => {
    assert.deepEqual(await missingMigrations(pre0022), ['0022_districts.sql', '0023_gi_verification.sql', '0024_simplified_seller_registration.sql']);
    await assert.rejects(renderAll(pre0022), (e) => ['0022_districts.sql', '0023_gi_verification.sql', '0024_simplified_seller_registration.sql'].every((m) => e.message.includes(m)));
  });

  it('refuses a database that was never migrated', async () => {
    assert.deepEqual(await missingMigrations({ query: async (q) => (q.includes('to_regclass') ? [[{ present: false }]] : [[]]) }), await migrationFiles());
  });

  it('the generator script itself refuses an incomplete schema, prints what is missing, and writes nothing', async () => {
    const before = await modelFingerprint();
    for (const [name, missing] of [[PRE_0024, ['0024_simplified_seller_registration.sql']], [PRE_0022, ['0022_districts.sql', '0023_gi_verification.sql', '0024_simplified_seller_registration.sql']]]) {
      for (const args of [[], ['--check']]) {
        const result = await generatorAgainst(name, ...args);
        assert.equal(result.code, 1, `exit code for ${name} ${args.join(' ')}`);
        assert.match(result.stdout, new RegExp(`Reading the schema of ${name} on 127\\.0\\.0\\.1`));
        assert.doesNotMatch(`${result.stdout}${result.stderr}`, /postgres:\/\/|password/i, 'never prints credentials');
        for (const m of missing) assert.ok(result.stderr.includes(m), `${m} listed for ${name}`);
      }
    }
    assert.equal(await modelFingerprint(), before, 'no model file was touched');
  });

  it('the generator script in --check mode passes on the complete schema without writing', async () => {
    const before = await modelFingerprint();
    const result = await generatorAgainst(main, '--check');
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /The models match the schema\. Nothing was written\./);
    assert.equal(await modelFingerprint(), before);
  });
});
