import { QueryTypes } from 'sequelize';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { models, sequelize } from '../../db/models/index.js';
import { channelProvider, MessagingError } from '../../integrations/messaging/index.js';
import { onQueued } from './notify.service.js';
import { emailHtml } from './render.js';

/**
 * The background sender. Every few seconds (and right after a message is queued) it claims due QUEUED messages with
 * FOR UPDATE SKIP LOCKED, so several API instances never take the same row, sends each through its channel's provider
 * outside any transaction, and records the outcome:
 *   sent                     SENT, with the provider's message id
 *   failed, worth retrying   QUEUED again after a back-off (1, 5, 30 minutes, 2 hours) until max_attempts
 *   failed for good          FAILED (a refused address, a missing provider template id), visible in the admin log
 * A message claimed by an instance that then died stays SENDING; after STALE_MINUTES it is queued again (so delivery is
 * at least once). Every attempt is kept in notification_attempts.
 */

const BACKOFF_MINUTES = [1, 5, 30, 120];
const STALE_MINUTES = 10;
const select = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });

export const backoffMinutes = (attempt) => BACKOFF_MINUTES[Math.min(attempt - 1, BACKOFF_MINUTES.length - 1)];

async function claim(limit, now) {
  const [list] = await sequelize.query(
    `UPDATE notifications SET status = 'SENDING', claimed_at = :now, attempts = attempts + 1
      WHERE id IN (SELECT id FROM notifications WHERE status = 'QUEUED' AND scheduled_at <= :now AND channel <> 'IN_APP'
                    ORDER BY scheduled_at, id LIMIT :limit FOR UPDATE SKIP LOCKED)
      RETURNING id, channel, recipient, subject, body, payload, template_id, attempts, max_attempts, locale`,
    { replacements: { limit, now } },
  );
  return list;
}

async function deliver(n, now) {
  const provider = channelProvider(n.channel);
  const started = Date.now();
  const record = (outcome, extra) => models.NotificationAttempt.create({ notificationId: n.id, attempt: n.attempts, provider: provider?.name ?? 'none', outcome, durationMs: Date.now() - started, ...extra });
  if (!provider) {
    await models.Notification.update({ status: 'SKIPPED', skipReason: 'CHANNEL_NOT_CONFIGURED', claimedAt: null }, { where: { id: n.id } });
    return 'skipped';
  }
  try {
    const template = n.template_id ? await models.NotificationTemplate.findByPk(n.template_id, { attributes: ['providerTemplateId'] }) : null;
    const sent = await provider.send({
      to: n.recipient, subject: n.subject, text: n.body, html: n.channel === 'EMAIL' ? emailHtml(n.subject, n.body) : undefined,
      providerTemplateId: template?.providerTemplateId ?? null, variables: n.payload?.vars ?? {}, orderedValues: n.payload?.ordered ?? [], locale: n.locale ?? 'en',
    });
    await models.Notification.update({ status: 'SENT', sentAt: new Date(), provider: provider.name, providerMessageId: sent.messageId ?? null, lastError: null, claimedAt: null }, { where: { id: n.id } });
    await record('SENT', { providerMessageId: sent.messageId ?? null });
    return 'sent';
  } catch (error) {
    const message = String(error.message).slice(0, 500);
    const retryable = error instanceof MessagingError ? error.retryable : true;
    if (retryable && n.attempts < n.max_attempts) {
      const next = new Date(now.getTime() + backoffMinutes(n.attempts) * 60_000);
      await models.Notification.update({ status: 'QUEUED', scheduledAt: next, lastError: message, provider: provider.name, claimedAt: null }, { where: { id: n.id } });
      await record('RETRY', { error: message });
      return 'retry';
    }
    await models.Notification.update({ status: 'FAILED', failedAt: new Date(), lastError: message, provider: provider.name, claimedAt: null }, { where: { id: n.id } });
    await record('FAILED', { error: message });
    logger.warn({ notificationId: n.id, channel: n.channel, err: error }, 'notification failed');
    return 'failed';
  }
}

/** Puts back messages whose sender stopped mid-way. */
export async function recoverStale(now = new Date()) {
  const [, meta] = await sequelize.query(
    `UPDATE notifications SET status = CASE WHEN attempts >= max_attempts THEN 'FAILED' ELSE 'QUEUED' END,
            failed_at = CASE WHEN attempts >= max_attempts THEN :now ELSE failed_at END,
            last_error = coalesce(last_error, 'The sender stopped before finishing; queued again.'), claimed_at = NULL, scheduled_at = :now
      WHERE status = 'SENDING' AND claimed_at < :cutoff`,
    { replacements: { now, cutoff: new Date(now.getTime() - STALE_MINUTES * 60_000) } },
  );
  return meta?.rowCount ?? 0;
}

/** Sends what is due. Returns counts; safe to run on several instances at once. */
export async function dispatchDue({ limit = 25, now = new Date() } = {}) {
  const counts = { sent: 0, retry: 0, failed: 0, skipped: 0 };
  const list = await claim(limit, now);
  for (const n of list) counts[await deliver(n, now)] += 1;
  return counts;
}

/** Messages waiting, for health and the admin overview. */
export async function queueDepth() {
  const [r] = await select("SELECT count(*) FILTER (WHERE status = 'QUEUED')::int AS queued, count(*) FILTER (WHERE status = 'SENDING')::int AS sending, min(scheduled_at) FILTER (WHERE status = 'QUEUED') AS oldest FROM notifications");
  return r;
}

/** Starts the sender (server.js). Returns a stop function. One run at a time per instance. */
export function startNotificationWorker({ intervalMs = 5_000 } = {}) {
  if (!env.messaging.worker) return () => {};
  let running = false;
  let again = false;
  const tick = async () => {
    if (running) { again = true; return; }
    running = true;
    try {
      await recoverStale();
      let r;
      do {
        again = false;
        r = await dispatchDue();
      } while (again || r.sent + r.retry + r.failed + r.skipped === 25);
    } catch (error) {
      logger.error({ err: error }, 'notification sender failed');
    } finally {
      running = false;
    }
  };
  onQueued(() => setImmediate(tick));
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return () => {
    clearInterval(timer);
    onQueued(() => {});
  };
}
