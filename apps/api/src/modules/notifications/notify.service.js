import { logger } from '../../config/logger.js';
import { env } from '../../config/env.js';
import { models, sequelize } from '../../db/models/index.js';
import { channelProvider } from '../../integrations/messaging/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { consentDecision, consentMap } from './consent.service.js';
import { emailHtml, placeholders, render } from './render.js';
import { resolverFor } from './resolvers.js';

/**
 * notify(event, ref, transaction): writes the messages an event produces into the outbox, inside the caller's
 * transaction, so they exist only if the business change commits. For every recipient and every channel the business
 * switched on for the event, one row:
 *   IN_APP                      SENT at once (it is the inbox)
 *   EMAIL / SMS / WHATSAPP      QUEUED for the background sender, or
 *   SKIPPED with the reason     NO_ADDRESS, NO_CONSENT, OPTED_OUT, NO_APPROVED_TEMPLATE, CHANNEL_NOT_CONFIGURED
 * Each row has a dedupe key (event, change, channel, recipient): repeating the same change adds nothing.
 *
 * A notification problem must never undo the business change: the work runs in a savepoint and any error is logged
 * and swallowed.
 */

const MAX_ATTEMPTS = 5;
let wake = () => {};
/** The worker registers itself here so queued messages go out right after the commit, not at the next tick. */
export const onQueued = (fn) => {
  wake = fn;
};

/** The approved template for each channel of an event, in the recipient's language with English as fallback. */
async function approvedTemplates(code, transaction) {
  const list = await models.NotificationTemplate.findAll({ where: { code, status: 'APPROVED' }, transaction });
  return (channel, locale) => list.find((x) => x.channel === channel && x.locale === locale) ?? list.find((x) => x.channel === channel && x.locale === 'en') ?? null;
}

const addressFor = (channel, r) => (channel === 'EMAIL' ? r.email : channel === 'IN_APP' ? null : r.phone);

export async function notify(code, ref, transaction) {
  try {
    const run = async (t) => {
      const event = await models.NotificationEvent.findOne({ where: { code }, transaction: t });
      if (!event || !event.isEnabled || !event.channels.length) return [];
      const resolver = resolverFor(code);
      if (!resolver) throw new Error(`No recipients are defined for the event ${code}.`);
      const { entityType = null, entityId = null, recipients } = await resolver(ref, t);
      if (!recipients.length) return [];
      const templateFor = await approvedTemplates(code, t);
      const consents = await consentMap(recipients.map((r) => r.userId), t);
      const rows = [];
      for (const r of recipients) {
        for (const channel of event.channels) {
          if (channel === 'IN_APP' && !r.userId) continue; // no inbox without an account
          const address = addressFor(channel, r);
          const base = {
            userId: r.userId, channel, eventCode: code, templateCode: code, recipient: address ?? null, entityType, entityId, locale: r.locale ?? 'en', maxAttempts: MAX_ATTEMPTS,
            dedupeKey: `${code}|${r.key ?? entityId}|${channel}|${r.userId ?? address ?? r.name}`,
          };
          const skip = (reason, body = '(not sent)') => rows.push({ ...base, status: 'SKIPPED', skipReason: reason, body });
          if (channel !== 'IN_APP' && !address) { skip('NO_ADDRESS'); continue; }
          const decision = consentDecision({ channel, essential: event.essential, choices: r.userId ? consents.get(r.userId) : null, contact: r.contact });
          if (!decision.allowed) { skip(decision.reason); continue; }
          if (channel !== 'IN_APP' && !channelProvider(channel)) { skip('CHANNEL_NOT_CONFIGURED'); continue; }
          const template = templateFor(channel, r.locale ?? 'en');
          if (!template) { skip('NO_APPROVED_TEMPLATE'); continue; }
          const subject = render(template.subject, r.vars);
          const body = render(template.body, r.vars);
          const payload = { vars: r.vars, ordered: placeholders(template.body).map((p) => String(r.vars[p] ?? '')) };
          if (channel === 'IN_APP') rows.push({ ...base, templateId: template.id, subject, body, payload, status: 'SENT', sentAt: new Date(), provider: 'inbox', attempts: 0 });
          else rows.push({ ...base, templateId: template.id, subject, body, payload, status: 'QUEUED', scheduledAt: new Date() });
        }
      }
      if (rows.length) await models.Notification.bulkCreate(rows, { transaction: t, ignoreDuplicates: true });
      return rows;
    };
    const rows = transaction ? await sequelize.transaction({ transaction }, run) : await sequelize.transaction(run);
    if (rows.some((r) => r.status === 'QUEUED')) {
      if (transaction) transaction.afterCommit(() => wake());
      else wake();
    }
    return rows.length;
  } catch (error) {
    logger.error({ err: error, event: code }, 'notification could not be queued; the change itself was saved');
    return 0;
  }
}

// ---- One-time codes ----------------------------------------------------------------------------------------------------

const OTP_UNAVAILABLE = () => new ApiError(503, 'OTP_DELIVERY_UNAVAILABLE', 'One-time codes cannot be sent right now. Please use your password or try later.');
const mask = (s) => s.replace(/\d/g, '•');

/**
 * Sends a sign-in or sign-up code at once, on the channel of the destination (e-mail or SMS), with the approved
 * auth.otp template. It is never queued or retried (the person can ask for a new code), and the log keeps the message
 * with the code blanked out.
 */
export async function sendOtp({ channel, destination, code, purpose, minutes }) {
  if (env.auth.otpDelivery === 'disabled') throw OTP_UNAVAILABLE();
  const provider = channelProvider(channel);
  if (!provider) throw OTP_UNAVAILABLE();
  const event = await models.NotificationEvent.findOne({ where: { code: 'auth.otp' } });
  const template = await models.NotificationTemplate.findOne({ where: { code: 'auth.otp', channel, locale: 'en', status: 'APPROVED' } });
  if (!event || !template) {
    logger.error({ channel }, 'no approved auth.otp template for this channel: one-time codes cannot be sent');
    throw OTP_UNAVAILABLE();
  }
  const vars = { code, minutes: String(minutes) };
  const subject = render(template.subject, vars);
  const body = render(template.body, vars);
  const blank = { code: mask(code), minutes: String(minutes) };
  const started = Date.now();
  const row = {
    channel, eventCode: 'auth.otp', templateCode: 'auth.otp', templateId: template.id, recipient: destination, subject: render(template.subject, blank), body: render(template.body, blank),
    payload: { purpose }, provider: provider.name, attempts: 1, maxAttempts: 1,
  };
  try {
    const sent = await provider.send({
      to: destination, subject, text: body, html: channel === 'EMAIL' ? emailHtml(subject, body) : undefined,
      providerTemplateId: template.providerTemplateId, variables: vars, orderedValues: placeholders(template.body).map((p) => vars[p] ?? ''), locale: 'en', meta: { code, purpose },
    });
    const n = await models.Notification.create({ ...row, status: 'SENT', sentAt: new Date(), providerMessageId: sent.messageId ?? null });
    await models.NotificationAttempt.create({ notificationId: n.id, attempt: 1, provider: provider.name, outcome: 'SENT', providerMessageId: sent.messageId ?? null, durationMs: Date.now() - started });
  } catch (error) {
    const n = await models.Notification.create({ ...row, status: 'FAILED', failedAt: new Date(), lastError: String(error.message).slice(0, 500) });
    await models.NotificationAttempt.create({ notificationId: n.id, attempt: 1, provider: provider.name, outcome: 'FAILED', error: String(error.message).slice(0, 500), durationMs: Date.now() - started });
    logger.warn({ err: error, channel }, 'one-time code could not be sent');
    throw OTP_UNAVAILABLE();
  }
}
