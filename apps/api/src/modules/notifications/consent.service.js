import { QueryTypes } from 'sequelize';
import { models, sequelize } from '../../db/models/index.js';

/**
 * Communication consent, per person and channel. The rules:
 *   - E-mail and SMS: messages about the person's own account, orders, payouts and requests are sent unless they opted
 *     out of updates on that channel. Essential messages (sign-in codes; order, payment, cancellation and refund
 *     confirmations; seller account and payout notices; replies to their requests) are sent even then, because the
 *     person needs them to use the service.
 *   - WhatsApp: only after an explicit opt-in (WhatsApp Business policy), essential or not. Opting out stops it.
 *   - In-app: always (it is only shown on the website, to the signed-in person).
 *   - Someone who is not a customer (a corporate enquiry, a guest order, a contact-form message) gave their address and
 *     agreed to be contacted about that request: e-mail and SMS about it are allowed, WhatsApp is not.
 * Every change is written to consent_events (append-only) with its source, so a consent can always be shown.
 */

export const CONSENT_CHANNELS = ['EMAIL', 'SMS', 'WHATSAPP'];

/** Current choices for several people: Map(userId -> { EMAIL, SMS, WHATSAPP }) with 'GRANTED' | 'WITHDRAWN' | null. */
export async function consentMap(userIds, transaction) {
  const ids = [...new Set(userIds.filter(Boolean))];
  const map = new Map(ids.map((id) => [id, { EMAIL: null, SMS: null, WHATSAPP: null }]));
  if (!ids.length) return map;
  const list = await sequelize.query('SELECT user_id, channel, status FROM communication_consents WHERE user_id IN (:ids)', { replacements: { ids }, transaction, type: QueryTypes.SELECT });
  for (const c of list) map.get(c.user_id)[c.channel] = c.status;
  return map;
}

/** Whether a message may go, and if not, why ('NO_CONSENT' for a missing opt-in, 'OPTED_OUT'). */
export function consentDecision({ channel, essential, choices, contact }) {
  if (channel === 'IN_APP') return { allowed: true };
  if (channel === 'WHATSAPP') return choices?.WHATSAPP === 'GRANTED' ? { allowed: true } : { allowed: false, reason: 'NO_CONSENT' };
  if (contact && !choices) return { allowed: true };
  if (essential) return { allowed: true };
  return choices?.[channel] === 'WITHDRAWN' ? { allowed: false, reason: 'OPTED_OUT' } : { allowed: true };
}

/** A person's choices as the account page shows them. */
export async function getPreferences(userId) {
  const choices = (await consentMap([userId])).get(userId);
  return {
    email: choices.EMAIL !== 'WITHDRAWN',
    sms: choices.SMS !== 'WITHDRAWN',
    whatsapp: choices.WHATSAPP === 'GRANTED',
    essentialNote: 'Sign-in codes and messages about your orders, payments, refunds and requests are always sent by e-mail or SMS, because you need them to use Sakhi Cart. WhatsApp messages are sent only if you turn them on.',
  };
}

/**
 * Records a choice (only when it changes) and its history row. A withdrawal also cancels the person's queued,
 * non-essential messages on that channel (and every queued WhatsApp message), so nothing goes after they said no.
 */
export async function setConsent(userId, channel, granted, { source, actorUserId = null, ip = null, userAgent = null }, transaction) {
  const status = granted ? 'GRANTED' : 'WITHDRAWN';
  const current = await models.CommunicationConsent.findOne({ where: { userId, channel }, transaction, lock: transaction?.LOCK.UPDATE });
  const effective = current?.status ?? (channel === 'WHATSAPP' ? 'WITHDRAWN' : 'GRANTED');
  if (current?.status === status || (!current && effective === status)) return false;
  if (current) await current.update({ status, source, recordedAt: new Date() }, { transaction });
  else await models.CommunicationConsent.create({ userId, channel, status, source, recordedAt: new Date() }, { transaction });
  await models.ConsentEvent.create({ userId, channel, status, source, actorUserId, ipAddress: ip, userAgent: userAgent?.slice(0, 300) ?? null }, { transaction });
  if (channel === 'WHATSAPP') {
    // Kept in step with the customer profile's opt-in, which earlier screens read.
    await models.CustomerProfile.update({ whatsappConsent: granted, consentUpdatedAt: new Date() }, { where: { userId }, transaction });
  }
  if (!granted) {
    await sequelize.query(
      `UPDATE notifications n SET status = 'CANCELLED', last_error = 'The person withdrew consent for this channel.'
        WHERE n.user_id = :userId AND n.channel = :channel AND n.status = 'QUEUED'
          AND (:channel = 'WHATSAPP' OR NOT EXISTS (SELECT 1 FROM notification_events e WHERE e.code = n.event_code AND e.essential))`,
      { replacements: { userId, channel }, transaction },
    );
  }
  return true;
}

/** Saves the account page's switches. Returns the new preferences. */
export async function updatePreferences(req, { email, sms, whatsapp }) {
  const userId = req.auth.userId;
  await sequelize.transaction(async (transaction) => {
    const meta = { source: 'ACCOUNT_SETTINGS', actorUserId: userId, ip: req.ip ?? null, userAgent: req.get?.('user-agent') ?? null };
    if (email !== undefined) await setConsent(userId, 'EMAIL', email, meta, transaction);
    if (sms !== undefined) await setConsent(userId, 'SMS', sms, meta, transaction);
    if (whatsapp !== undefined) await setConsent(userId, 'WHATSAPP', whatsapp, meta, transaction);
  });
  return getPreferences(userId);
}

/** History of a person's choices, newest first (staff view and the person's own). */
export async function consentHistory(userId) {
  const list = await models.ConsentEvent.findAll({ where: { userId }, order: [['createdAt', 'DESC']], limit: 100 });
  return list.map((e) => ({ channel: e.channel, status: e.status, source: e.source, at: e.createdAt }));
}
