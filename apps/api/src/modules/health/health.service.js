import { sequelize } from '../../db/sequelize.js';
import { getSchemaStatus } from '../../db/schemaStatus.js';

const withTimeout = (promise, ms) =>
  Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms).unref())]);

export const state = { shuttingDown: false };

/** Liveness: the process is up. Must not touch dependencies, or a DB blip would restart healthy API pods. */
export function liveness() {
  return { status: 'ok', uptimeSeconds: Math.round(process.uptime()), time: new Date().toISOString() };
}

/** Readiness: can this instance serve traffic? Database reachable, schema fully migrated, not shutting down. */
export async function readiness() {
  const checks = { database: 'ok', schema: 'ok' };
  if (state.shuttingDown) return { ready: false, checks: { ...checks, shutdown: 'in_progress' } };
  try {
    await withTimeout(sequelize.query('SELECT 1'), 2000);
  } catch {
    return { ready: false, checks: { database: 'down', schema: 'unknown' } };
  }
  try {
    const schema = await withTimeout(getSchemaStatus(), 2000);
    if (schema.pending.length) {
      checks.schema = 'pending_migrations';
      checks.pendingMigrations = schema.pending.length;
    }
  } catch {
    checks.schema = 'unknown';
  }
  return { ready: checks.schema === 'ok', checks };
}
