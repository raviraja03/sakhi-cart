import http from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { sequelize } from './db/sequelize.js';
import { getSchemaStatus } from './db/schemaStatus.js';
import { state } from './modules/health/health.service.js';
import { paymentProvider } from './integrations/payments/index.js';
import { providerStatus } from './integrations/messaging/index.js';
import { startJobs } from './jobs/index.js';

const SHUTDOWN_GRACE_MS = 10_000;

// Network errors worth retrying at start-up: a database reached over the internet can drop for a few seconds.
// Anything else (wrong password, unknown database) still fails at once.
const RETRYABLE_CONNECT_CODES = new Set(['ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH', 'EAI_AGAIN']);
const CONNECT_ATTEMPTS = 5;

async function connectToDatabase() {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await sequelize.authenticate();
      return;
    } catch (err) {
      const code = err?.parent?.code ?? err?.original?.code ?? err?.code;
      if (!RETRYABLE_CONNECT_CODES.has(code) || attempt >= CONNECT_ATTEMPTS) throw err;
      const waitMs = attempt * 2_000;
      logger.warn({ code, attempt, nextAttemptInMs: waitMs }, 'database not reachable yet; retrying');
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
}

async function start() {
  await connectToDatabase(); // a few retries on network errors, then fail when PostgreSQL stays unreachable
  const [[{ encoding }]] = await sequelize.query("SELECT current_setting('server_encoding') AS encoding");
  if (encoding !== 'UTF8') logger.error({ encoding }, 'The database is not UTF8: Hindi text and the rupee sign will fail to save. Recreate it with ENCODING UTF8.');
  const schema = await getSchemaStatus();
  if (schema.pending.length) {
    logger.error({ pending: schema.pending }, 'Database has pending migrations: run `npm run db:migrate`. /health/ready will report 503.');
  }

  const server = http.createServer(createApp());
  server.keepAliveTimeout = 65_000; // above typical proxy idle timeouts, avoids 502s on reused connections
  server.headersTimeout = 66_000;
  server.requestTimeout = 30_000;

  await new Promise((resolve) => server.listen(env.port, env.host, resolve));
  logger.info({ port: env.port, nodeEnv: env.nodeEnv, docs: env.swaggerEnabled ? '/api/v1/docs' : 'disabled' }, 'Sakhi Cart API listening');
  // Background jobs (stock holds, payments, ledger, notifications, reminders, housekeeping): in this process unless
  // RUN_JOBS=false, in which case a separate worker process (src/worker.js) runs them. See src/jobs/index.js.
  const stopJobs = env.jobs.inline ? startJobs() : async () => {};
  if (!env.jobs.inline) logger.info('background jobs are not run by this process (RUN_JOBS=false): run the worker (npm run worker)');
  logger.info({ channels: Object.fromEntries(providerStatus().map((p) => [p.channel, p.provider])) }, 'messaging');
  const gateway = paymentProvider();
  logger.info({ gateway: gateway ? `${gateway.name} (${gateway.live ? 'LIVE' : 'test mode'})` : 'not configured' }, 'payments');

  let stopping = false;
  const shutdown = async (signal) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'shutting down');
    state.shuttingDown = true; // readiness turns 503 so the load balancer stops sending traffic
    const force = setTimeout(() => {
      logger.error('graceful shutdown timed out; exiting');
      process.exit(1);
    }, SHUTDOWN_GRACE_MS);
    force.unref();
    const jobsStopped = stopJobs(); // lets a run in progress finish (a payment sweep, a message being sent)
    server.close(async () => {
      await jobsStopped;
      await sequelize.close();
      logger.info('shutdown complete');
      process.exit(0);
    });
    server.closeIdleConnections();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'unhandled promise rejection');
  process.exit(1);
});
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'uncaught exception');
  process.exit(1);
});

start().catch((err) => {
  logger.fatal({ err }, 'failed to start');
  process.exit(1);
});
