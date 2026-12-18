import http from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { sequelize } from './db/sequelize.js';
import { getSchemaStatus } from './db/schemaStatus.js';
import { state } from './modules/health/health.service.js';
import { startReservationSweeper } from './modules/catalogue/inventory.service.js';
import { abandonExpiredGuestCarts } from './modules/shop/cart.service.js';
import { startPaymentSweeper } from './modules/checkout/payments.service.js';
import { startLedgerJob } from './modules/finance/ledger.service.js';
import { purgeExpiredKeys } from './modules/checkout/idempotency.js';
import { paymentProvider } from './integrations/payments/index.js';
import { providerStatus } from './integrations/messaging/index.js';
import { startNotificationWorker } from './modules/notifications/worker.js';
import { startFollowUpReminders } from './modules/backoffice/quotations.service.js';

const SHUTDOWN_GRACE_MS = 10_000;

async function start() {
  await sequelize.authenticate(); // fail fast when PostgreSQL is unreachable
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
  // Releases checkout stock holds whose time ran out. Safe with several API instances (rows are claimed with SKIP LOCKED).
  const stopSweeper = startReservationSweeper();
  // Unpaid orders past their deadline, payment reconciliation and refund retries (every minute).
  const stopPayments = startPaymentSweeper();
  // Seller ledger: earnings for delivered items, refunds, and the end of hold periods (hourly; one run at a time).
  const stopLedger = startLedgerJob();
  // E-mail, SMS and WhatsApp: queued messages are sent in the background and retried (every few seconds; SKIP LOCKED).
  const stopNotifications = startNotificationWorker();
  // Corporate enquiries whose follow-up date has arrived remind the person they are assigned to (every 15 minutes).
  const stopReminders = startFollowUpReminders();
  logger.info({ channels: Object.fromEntries(providerStatus().map((p) => [p.channel, p.provider])) }, 'messaging');
  const gateway = paymentProvider();
  logger.info({ gateway: gateway ? `${gateway.name} (${gateway.live ? 'LIVE' : 'test mode'})` : 'not configured' }, 'payments');
  // Guest carts unused for 30 days become ABANDONED, and expired idempotency keys are deleted (hourly).
  const cartTimer = setInterval(() => {
    abandonExpiredGuestCarts()
      .then((n) => n && logger.info({ abandoned: n }, 'expired guest carts abandoned'))
      .catch((err) => logger.error({ err }, 'guest cart sweep failed'));
    purgeExpiredKeys().catch((err) => logger.error({ err }, 'idempotency key purge failed'));
  }, 3_600_000);
  cartTimer.unref();

  let stopping = false;
  const shutdown = async (signal) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'shutting down');
    state.shuttingDown = true; // readiness turns 503 so the load balancer stops sending traffic
    stopSweeper();
    stopPayments();
    stopLedger();
    stopNotifications();
    stopReminders();
    clearInterval(cartTimer);
    const force = setTimeout(() => {
      logger.error('graceful shutdown timed out; exiting');
      process.exit(1);
    }, SHUTDOWN_GRACE_MS);
    force.unref();
    server.close(async () => {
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
