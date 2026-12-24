import pg from 'pg';
import { Sequelize } from 'sequelize';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

// BIGINT (OID 20) is used for settlement totals. Values stay far below 2^53 paise (about 9e13 rupees),
// so parsing to a JS number is exact and avoids string amounts leaking into the API.
pg.types.setTypeParser(20, (value) => Number.parseInt(value, 10));

export function buildConnectionUrl(db = env.db) {
  if (db.url) return db.url;
  const auth = db.password
    ? `${encodeURIComponent(db.user)}:${encodeURIComponent(db.password)}`
    : encodeURIComponent(db.user);
  return `postgres://${auth}@${db.host}:${db.port}/${db.name}`;
}

export function createSequelize(db = env.db, { statementTimeoutMs = 15_000 } = {}) {
  return new Sequelize(buildConnectionUrl(db), {
    dialect: 'postgres',
    logging: db.logQueries ? (sql) => logger.debug({ sql }, 'sql') : false,
    timezone: '+00:00', // every session runs in UTC (TRD 8.3)
    pool: { max: db.poolMax, min: db.poolMin, acquire: 10_000, idle: 10_000 },
    dialectOptions: {
      application_name: 'sakhi-cart-api',
      // TCP keep-alive: a connection dropped by the network (router, NAT, VPN) is detected instead of
      // failing the next query with ECONNRESET. Matters when the database is reached over the internet.
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
      statement_timeout: statementTimeoutMs, // 0 disables (used by migrations)
      ...(db.ssl ? { ssl: { require: true, rejectUnauthorized: true } } : {}),
    },
    define: { underscored: true, freezeTableName: true },
  });
}

export const sequelize = createSequelize();
