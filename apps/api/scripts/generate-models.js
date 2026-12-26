#!/usr/bin/env node
// Regenerates src/db/models/definitions/*.js and src/db/models/relations.generated.js from the MIGRATED database.
// Run after changing a migration:   npm run db:migrate && npm run db:models
// The SQL migrations are the source of truth; the generated files are checked in so code review sees model changes,
// and tests/models.test.js fails if they drift from the schema (columns, types, nullability, defaults, relations).
//
// Safety (client feedback Phase 6 review): the models are generated from whichever database the configuration points
// at. Before anything is written, a preflight checks that this database has applied EVERY migration in
// database/migrations; if one is missing (for example 0022, 0023 or 0024) it refuses and lists them, so an older
// schema can never be regenerated into the newer model files. The target host and database name are printed first
// (never credentials).   npm run db:models -- --check   compares without writing anything.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sequelize } from '../src/db/sequelize.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'db', 'models');
const MIGRATIONS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'database', 'migrations');

import { DOMAINS } from '../src/db/models/domains.js';

const camel = (s) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
const pascal = (s) => camel(s).replace(/^./, (c) => c.toUpperCase());
const singular = (s) => {
  if (s.endsWith('sses')) return s.slice(0, -2);
  if (s.endsWith('ies')) return `${s.slice(0, -3)}y`;
  if (s.endsWith('s') && !s.endsWith('ss')) return s.slice(0, -1);
  return s;
};

function sequelizeType(c) {
  switch (c.data_type) {
    case 'uuid': return 'DataTypes.UUID';
    case 'text': return 'DataTypes.TEXT';
    case 'character varying': return 'DataTypes.STRING';
    case 'character': return `DataTypes.CHAR(${c.character_maximum_length})`;
    case 'smallint': return 'DataTypes.SMALLINT';
    case 'integer': return 'DataTypes.INTEGER';
    case 'bigint': return 'DataTypes.BIGINT';
    case 'boolean': return 'DataTypes.BOOLEAN';
    case 'timestamp with time zone': return 'DataTypes.DATE';
    case 'date': return 'DataTypes.DATEONLY';
    case 'jsonb': return 'DataTypes.JSONB';
    case 'inet': return 'DataTypes.INET';
    case 'tsvector': return 'DataTypes.TSVECTOR'; // maintained by a database trigger; never written by the application
    case 'numeric': return `DataTypes.DECIMAL(${c.numeric_precision}, ${c.numeric_scale})`;
    case 'ARRAY':
      if (c.udt_name === '_text') return 'DataTypes.ARRAY(DataTypes.TEXT)';
      throw new Error(`Unmapped array type ${c.udt_name}`);
    default: throw new Error(`Unmapped column type ${c.data_type} (${c.table_name}.${c.column_name})`);
  }
}

// Returns a JS source fragment for a simple DB default, 'skip' when the DB fills it, or null for none.
function defaultFor(c) {
  const d = c.column_default;
  if (d == null) return null;
  if (d === 'now()') return 'DataTypes.NOW';
  if (d === 'true' || d === 'false') return d;
  if (/^-?\d+$/.test(d)) return d;
  let m = d.match(/^'(.*)'::(text|character varying|bpchar)$/);
  if (m) return JSON.stringify(m[1]);
  if (/^'\{\}'::(jsonb)$/.test(d)) return '{}';
  if (/^'\[\]'::jsonb$/.test(d)) return '[]';
  if (/^'\{\}'::text\[\]$/.test(d)) return '[]';
  m = d.match(/^'(.*)'::bpchar$/);
  if (m) return JSON.stringify(m[1]);
  return 'skip'; // gen_random_uuid(), nextval(...), expressions: the database supplies the value
}

/** The migration files of this checkout, in order (the names schema_migrations records). */
export async function migrationFiles(dir = MIGRATIONS) {
  return (await fs.readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
}

/**
 * Which migrations of this checkout the connected database has NOT applied. Every one must be applied before models
 * are generated; an empty list means the schema is complete. Reads schema_migrations only.
 */
export async function missingMigrations(db = sequelize, dir = MIGRATIONS) {
  const files = await migrationFiles(dir);
  const [[{ present }]] = await db.query("SELECT to_regclass('public.schema_migrations') IS NOT NULL AS present");
  if (!present) return files;
  const [rows] = await db.query('SELECT name FROM schema_migrations');
  const applied = new Set(rows.map((r) => r.name));
  return files.filter((f) => !applied.has(f));
}

/** Where the generator is about to read from: host, port and database name only (never the user or password). */
export function targetOf(db = sequelize) {
  const c = db.config ?? {};
  return { host: c.host ?? '?', port: c.port ?? '?', database: c.database ?? '?' };
}

/** Throws (listing them) when the database lacks any migration of this checkout. */
export async function assertCompleteSchema(db = sequelize, dir = MIGRATIONS) {
  const missing = await missingMigrations(db, dir);
  if (missing.length) {
    const { host, port, database } = targetOf(db);
    const error = new Error(
      `Refusing to generate models: the database ${database} on ${host}:${port} has not applied ${missing.length} migration(s):\n`
      + missing.map((m) => `  - ${m}`).join('\n')
      + '\nGenerate models only from a database with every migration applied (an isolated local one). Nothing was written.',
    );
    error.missing = missing;
    throw error;
  }
}

async function introspect(db = sequelize) {
  const tables = Object.values(DOMAINS).flat();
  const [columns] = await db.query(
    `SELECT table_name, column_name, data_type, udt_name, character_maximum_length, numeric_precision, numeric_scale,
            is_nullable, column_default, is_generated, ordinal_position
       FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN (:tables)
      ORDER BY table_name, ordinal_position`,
    { replacements: { tables } },
  );
  const [pks] = await db.query(
    `SELECT c.relname AS table_name, a.attname AS column_name
       FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid JOIN pg_namespace n ON n.oid = c.relnamespace
       JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY(i.indkey)
      WHERE i.indisprimary AND n.nspname = 'public'`,
  );
  const [fks] = await db.query(
    `SELECT conrelid::regclass::text AS table_name, a.attname AS column_name, confrelid::regclass::text AS ref_table,
            EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = k.conrelid AND i.indisunique AND i.indnatts = 1
                      AND i.indkey[0] = a.attnum AND i.indpred IS NULL) AS is_unique
       FROM pg_constraint k JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
      WHERE k.contype = 'f' AND array_length(k.conkey, 1) = 1
        AND k.connamespace = 'public'::regnamespace
      ORDER BY 1, 2`,
  );
  const undeclared = tables.filter((t) => !columns.some((c) => c.table_name === t));
  if (undeclared.length) throw new Error(`Tables missing from database (run migrations first): ${undeclared.join(', ')}`);
  const [allTables] = await db.query(
    // pg_class instead of information_schema.tables: Sequelize rewrites results of the latter into a bare name list.
    `SELECT c.relname AS table_name FROM pg_class c WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
        AND c.relname NOT IN ('schema_migrations','schema_seeds')`,
  );
  const unmapped = allTables.map((t) => t.table_name).filter((t) => !tables.includes(t));
  if (unmapped.length) throw new Error(`Tables without a model domain: ${unmapped.join(', ')}. Add them to DOMAINS.`);
  return { columns, pks, fks };
}

function renderModel(table, { columns, pks }) {
  const cols = columns.filter((c) => c.table_name === table && c.is_generated !== 'ALWAYS');
  const pkCols = new Set(pks.filter((p) => p.table_name === table).map((p) => p.column_name));
  const hasCreated = cols.some((c) => c.column_name === 'created_at');
  const hasUpdated = cols.some((c) => c.column_name === 'updated_at');
  const lines = [];
  for (const c of cols) {
    if ((c.column_name === 'created_at' || c.column_name === 'updated_at') && c.is_nullable === 'NO') continue;
    const parts = [`type: ${sequelizeType(c)}`, `field: '${c.column_name}'`];
    const def = defaultFor(c);
    const isPk = pkCols.has(c.column_name);
    if (isPk) parts.push('primaryKey: true');
    if (isPk && c.data_type === 'uuid' && c.column_default) parts.push('defaultValue: DataTypes.UUIDV4');
    else if (def && def !== 'skip') parts.push(`defaultValue: ${def}`);
    const nullable = c.is_nullable === 'YES' || (def === 'skip' && !isPk);
    if (!nullable) parts.push('allowNull: false');
    lines.push(`      ${camel(c.column_name)}: { ${parts.join(', ')} },`);
  }
  const opts = [
    `tableName: '${table}'`,
    `timestamps: ${hasCreated || hasUpdated}`,
    ...(hasCreated || hasUpdated ? [`createdAt: ${hasCreated ? "'createdAt'" : 'false'}`, `updatedAt: ${hasUpdated ? "'updatedAt'" : 'false'}`] : []),
  ];
  return `    ${pascal(singular(table))}: sequelize.define(
      '${pascal(singular(table))}',
      {
${lines.join('\n').replace(/^ {6}/gm, '        ')}
      },
      { ${opts.join(', ')}, underscored: true },
    ),`;
}

function renderRelations({ fks, columns }) {
  const name = (t) => pascal(singular(t));
  const hasColumn = (table, column) => columns.some((c) => c.table_name === table && c.column_name === column);
  const out = [];
  for (const fk of fks) {
    if (fk.table_name === fk.ref_table && fk.column_name !== 'parent_id' && fk.column_name !== 'replaced_by') continue;
    // approved_by -> approvedByUser (an alias may not equal its own attribute name)
    let asName = fk.column_name.endsWith('_id') ? camel(fk.column_name.slice(0, -3)) : camel(fk.column_name) + pascal(singular(fk.ref_table));
    // sellers.district_id next to the free-text sellers.district -> districtRecord (an alias may not equal an attribute)
    if (fk.column_name.endsWith('_id') && hasColumn(fk.table_name, fk.column_name.slice(0, -3))) asName += 'Record';
    const prefix = fk.column_name.replace(/_id$/, '');
    const natural = singular(fk.ref_table).endsWith(prefix) || fk.column_name === 'parent_id';
    const key = `{ name: '${camel(fk.column_name)}', field: '${fk.column_name}' }`;
    out.push(`  m.${name(fk.table_name)}.belongsTo(m.${name(fk.ref_table)}, { foreignKey: ${key}, as: '${asName}' });`);
    if (natural && fk.column_name !== 'parent_id') {
      const many = !fk.is_unique;
      out.push(
        `  m.${name(fk.ref_table)}.${many ? 'hasMany' : 'hasOne'}(m.${name(fk.table_name)}, { foreignKey: ${key}, as: '${many ? camel(fk.table_name) : camel(singular(fk.table_name))}' });`,
      );
    }
  }
  // Category tree
  out.push("  m.Category.hasMany(m.Category, { foreignKey: { name: 'parentId', field: 'parent_id' }, as: 'children' });");
  return out;
}

const header = '// GENERATED by scripts/generate-models.js from the migrated schema. Do not edit by hand.\n// Change the SQL migration, run `npm run db:migrate && npm run db:models`.\n';

/**
 * The generated files as { relative path under src/db/models: content }, from the connected database. Refuses (throws)
 * unless every migration is applied. Writes nothing.
 */
export async function renderAll(db = sequelize) {
  await assertCompleteSchema(db);
  const meta = await introspect(db);
  const files = {};
  for (const [domain, tables] of Object.entries(DOMAINS)) {
    files[`definitions/${domain}.js`] = `${header}import { DataTypes } from 'sequelize';

export function define(sequelize) {
  return {
${tables.map((t) => renderModel(t, meta)).join('\n')}
  };
}
`;
  }
  files['relations.generated.js'] = `${header}
export function applyGeneratedRelations(m) {
${renderRelations(meta).join('\n')}
}
`;
  return files;
}

/** The checked-in files that differ from what the database would generate (line endings ignored). */
export async function driftedFiles(db = sequelize) {
  const files = await renderAll(db);
  const drifted = [];
  for (const [rel, content] of Object.entries(files)) {
    const current = await fs.readFile(path.join(root, rel), 'utf8').catch(() => null);
    if (current?.replace(/\r\n/g, '\n') !== content) drifted.push(rel);
  }
  return drifted;
}

async function main() {
  const { host, port, database } = targetOf();
  console.log(`Reading the schema of ${database} on ${host}:${port}`);
  if (process.argv.includes('--check')) {
    const drifted = await driftedFiles();
    if (drifted.length) throw new Error(`The models differ from this database's schema: ${drifted.join(', ')}`);
    console.log('The models match the schema. Nothing was written.');
    return;
  }
  const files = await renderAll(); // refuses before writing anything if a migration is missing
  await fs.mkdir(path.join(root, 'definitions'), { recursive: true });
  for (const [rel, content] of Object.entries(files)) await fs.writeFile(path.join(root, rel), content);
  console.log(`Generated ${Object.values(DOMAINS).flat().length} models in ${Object.keys(DOMAINS).length} domain files.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
}
