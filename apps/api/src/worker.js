// The background worker process: runs the jobs in src/jobs/index.js and serves nothing to the public.
//
//   npm run worker            (production: under PM2 or as the `worker` service in docker-compose.yml)
//
// Use it with RUN_JOBS=false on the API instances, so the API processes only answer requests and can be restarted or
// scaled without interrupting a payment sweep or the notification sender. Running the jobs in both places is also safe
// (every job claims its rows with SKIP LOCKED or is idempotent), just wasteful.
//
// Health: the worker records a heartbeat per job in job_heartbeats; GET /health/jobs on the API reports a stalled or
// failing job (503). The worker also answers its own liveness probe on WORKER_HEALTH_PORT (default 4001, localhost only)
// for PM2/Docker health checks.
import http from 'node:http';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { sequelize } from './db/sequelize.js';
import { getSchemaStatus } from './db/schemaStatus.js';
import { jobStatus, startJobs } from './jobs/index.js';

const SHUTDOWN_GRACE_MS = 30_000; // a payment sweep or a batch of e-mails may be in progress
const HEALTH_PORT = Number(process.env.WORKER_HEALTH_PORT ?? 4001);

async function start() {
  await sequelize.authenticate();
  const schema = await getSchemaStatus();
  if (schema.pending.length) {
    // Jobs written for the new schema must not run against the old one (or the other way round): wait for migrations.
    logger.fatal({ pending: schema.pending }, 'Database has pending migrations: run `npm run db:migrate` before starting the worker.');
    process.exit(1);
  }
  const stopJobs = startJobs();

  const health = http.createServer(async (req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ status: 'ok', uptimeSeconds: Math.round(process.uptime()) }));
    }
    if (req.url === '/health/jobs') {
      try {
        const jobs = await jobStatus();
        const healthy = jobs.every((j) => ['ok', 'disabled'].includes(j.status));
        res.writeHead(healthy ? 200 : 503, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ healthy, jobs }));
      } catch {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ healthy: false, error: 'database unavailable' }));
      }
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve) => health.listen(HEALTH_PORT, '127.0.0.1', resolve));
  logger.info({ nodeEnv: env.nodeEnv, healthPort: HEALTH_PORT }, 'Sakhi Cart worker started');

  let stopping = false;
  const shutdown = async (signal) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'worker shutting down; waiting for running jobs');
    const force = setTimeout(() => {
      logger.error('worker shutdown timed out; exiting (an interrupted message is re-sent after recovery)');
      process.exit(1);
    }, SHUTDOWN_GRACE_MS);
    force.unref();
    health.close();
    await stopJobs();
    await sequelize.close();
    logger.info('worker stopped');
    process.exit(0);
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
  logger.fatal({ err }, 'worker failed to start');
  process.exit(1);
});
