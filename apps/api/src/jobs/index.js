import os from 'node:os';
import { QueryTypes } from 'sequelize';
import { logger } from '../config/logger.js';
import { sequelize } from '../db/sequelize.js';
import { expireReservations } from '../modules/catalogue/inventory.service.js';
import { expireUnpaidOrders, reconcileOpenPayments, retryRefunds } from '../modules/checkout/payments.service.js';
import { purgeExpiredKeys } from '../modules/checkout/idempotency.js';
import { postLedger } from '../modules/finance/ledger.service.js';
import { runEnquiryReminders } from '../modules/backoffice/quotations.service.js';
import { abandonExpiredGuestCarts } from '../modules/shop/cart.service.js';
import { dispatchDue, recoverStale } from '../modules/notifications/worker.js';
import { onQueued } from '../modules/notifications/notify.service.js';
import { env } from '../config/env.js';
import { purgeExpiredSecurityRecords } from './retention.js';

/**
 * The background jobs, in one place. They run inside the API process (RUN_JOBS=true, the default: one process does
 * everything) or in a separate worker process (src/worker.js, with RUN_JOBS=false on the API instances). Every job is
 * safe to run in more than one process at a time: rows are claimed with FOR UPDATE SKIP LOCKED or the job is idempotent.
 *
 * Each run records a heartbeat (table job_heartbeats). GET /health/jobs answers 503 when a job has not finished a run
 * within STALE_AFTER x its interval, or its latest run failed, so an uptime monitor notices a dead or failing worker.
 */
export const JOBS = [
  {
    name: 'stock-holds',
    everyMs: 60_000,
    description: 'Releases checkout stock holds whose time ran out.',
    async run() {
      const n = await expireReservations();
      if (n) logger.info({ released: n }, 'expired stock holds released');
    },
  },
  {
    name: 'payments',
    everyMs: 60_000,
    description: 'Cancels unpaid orders past their deadline, reconciles open payments with the gateway, retries refunds.',
    async run() {
      const expired = await expireUnpaidOrders();
      const reconciled = await reconcileOpenPayments();
      const refunds = await retryRefunds();
      if (expired.cancelled || reconciled.checked || refunds.sent) logger.info({ expired, reconciled, refunds }, 'payment sweep');
    },
  },
  {
    name: 'ledger',
    everyMs: 3_600_000,
    description: 'Posts seller earnings for delivered items and refunds, and ends hold periods.',
    async run() {
      const r = await postLedger();
      if (r.created.earnings || r.created.shipping || r.created.refunds || r.madeEligible) logger.info({ ledger: { ...r, policy: undefined } }, 'ledger posted');
      if (r.unpriced) logger.warn({ unpriced: r.unpriced }, 'delivered items have no commission rule');
    },
  },
  {
    name: 'notifications',
    everyMs: 5_000,
    description: 'Sends queued e-mail, SMS and WhatsApp messages and retries failures.',
    enabled: () => env.messaging.worker,
    wake: (trigger) => onQueued(trigger),
    async run() {
      await recoverStale();
      let r;
      do r = await dispatchDue();
      while (r.sent + r.retry + r.failed + r.skipped === 25); // a full batch: there may be more
    },
  },
  {
    name: 'enquiry-reminders',
    everyMs: 15 * 60_000,
    description: 'Reminds the assignee of corporate enquiries whose follow-up date arrived; expires old quotations.',
    async run() {
      const r = await runEnquiryReminders();
      if (r.reminded || r.expired) logger.info({ enquiries: r }, 'enquiry reminders');
    },
  },
  {
    name: 'housekeeping',
    everyMs: 3_600_000,
    description: 'Abandons guest carts unused for 30 days; deletes expired idempotency keys, one-time codes, old sign-in attempts and dead sessions (retention.js).',
    async run() {
      const abandoned = await abandonExpiredGuestCarts();
      if (abandoned) logger.info({ abandoned }, 'expired guest carts abandoned');
      await purgeExpiredKeys();
      const purged = await purgeExpiredSecurityRecords();
      if (purged.otp || purged.attempts || purged.sessions) logger.info({ purged }, 'expired security records removed');
    },
  },
];

/** A job is "stale" when it has not finished a run for this many intervals (minimum STALE_FLOOR_MS). */
export const STALE_AFTER = 3;
const STALE_FLOOR_MS = 5 * 60_000;
const INSTANCE = `${os.hostname()}:${process.pid}`;

async function beat(job, { startedAt, error }) {
  const finishedAt = new Date();
  try {
    await sequelize.query(
      `INSERT INTO job_heartbeats (job, interval_seconds, instance, runs, failures, last_started_at, last_finished_at, last_success_at, last_error_at, last_error, last_duration_ms)
       VALUES (:job, :interval, :instance, 1, :failed, :startedAt, :finishedAt, CASE WHEN :failed = 0 THEN CAST(:finishedAt AS timestamptz) END,
               CASE WHEN :failed = 1 THEN CAST(:finishedAt AS timestamptz) END, :error, :duration)
       ON CONFLICT (job) DO UPDATE SET
         interval_seconds = EXCLUDED.interval_seconds, instance = EXCLUDED.instance, runs = job_heartbeats.runs + 1,
         failures = job_heartbeats.failures + EXCLUDED.failures, last_started_at = EXCLUDED.last_started_at,
         last_finished_at = EXCLUDED.last_finished_at,
         last_success_at = coalesce(EXCLUDED.last_success_at, job_heartbeats.last_success_at),
         last_error_at = coalesce(EXCLUDED.last_error_at, job_heartbeats.last_error_at),
         last_error = CASE WHEN EXCLUDED.failures = 1 THEN EXCLUDED.last_error ELSE job_heartbeats.last_error END,
         last_duration_ms = EXCLUDED.last_duration_ms`,
      {
        replacements: {
          job: job.name, interval: Math.ceil(job.everyMs / 1000), instance: INSTANCE, failed: error ? 1 : 0, startedAt, finishedAt,
          error: error ? String(error.message ?? error).slice(0, 500) : null, duration: finishedAt - startedAt,
        },
      },
    );
  } catch (err) {
    logger.warn({ err, job: job.name }, 'could not record the job heartbeat');
  }
}

/** Runs one job once, recording its heartbeat. Never throws. */
export async function runJob(job) {
  const startedAt = new Date();
  let error = null;
  try {
    await job.run();
  } catch (err) {
    error = err;
    logger.error({ err, job: job.name }, 'background job failed');
  }
  await beat(job, { startedAt, error });
  return { ok: !error };
}

/**
 * Starts every enabled job: a first run shortly after start (staggered, so a restart does not stampede the database),
 * then on its interval. Overlapping runs of the same job are skipped. Returns stop(), which also waits for runs in
 * progress (for graceful shutdown).
 */
export function startJobs({ firstRunDelayMs = 5_000, jobs = JOBS } = {}) {
  const timers = [];
  const running = new Set();
  const enabled = jobs.filter((j) => !j.enabled || j.enabled());
  enabled.forEach((job, i) => {
    let busy = false;
    let again = false;
    const tick = async () => {
      if (busy) { again = true; return; }
      busy = true;
      const done = (async () => {
        do {
          again = false;
          await runJob(job);
        } while (again && job.wake);
      })();
      running.add(done);
      try { await done; } finally { running.delete(done); busy = false; }
    };
    const first = setTimeout(tick, firstRunDelayMs + i * 1_000);
    const every = setInterval(tick, job.everyMs);
    first.unref();
    every.unref();
    timers.push(first, every);
    if (job.wake) job.wake(() => setImmediate(tick));
  });
  logger.info({ jobs: enabled.map((j) => j.name), instance: INSTANCE }, 'background jobs started');
  return async function stop() {
    for (const t of timers) { clearTimeout(t); clearInterval(t); }
    for (const job of enabled) if (job.wake) job.wake(() => {});
    await Promise.allSettled([...running]);
  };
}

/**
 * Status of each job for monitoring: ok | stale (no finished run within STALE_AFTER intervals) | failing (the latest run
 * failed) | never (no run recorded yet) | disabled. Only names, times and states: no error text leaves the server here.
 */
export async function jobStatus(now = new Date()) {
  const rows = await sequelize.query('SELECT job, interval_seconds, last_finished_at, last_success_at, last_error_at FROM job_heartbeats', { type: QueryTypes.SELECT });
  const byName = new Map(rows.map((r) => [r.job, r]));
  return JOBS.map((job) => {
    if (job.enabled && !job.enabled()) return { job: job.name, status: 'disabled' };
    const r = byName.get(job.name);
    if (!r?.last_finished_at) return { job: job.name, status: 'never', everySeconds: Math.ceil(job.everyMs / 1000) };
    const limitMs = Math.max(job.everyMs * STALE_AFTER, STALE_FLOOR_MS);
    const failing = r.last_error_at && (!r.last_success_at || new Date(r.last_error_at) > new Date(r.last_success_at));
    const stale = now - new Date(r.last_finished_at) > limitMs;
    return {
      job: job.name,
      status: stale ? 'stale' : failing ? 'failing' : 'ok',
      everySeconds: Math.ceil(job.everyMs / 1000),
      lastFinishedAt: r.last_finished_at,
      lastSuccessAt: r.last_success_at,
    };
  });
}
