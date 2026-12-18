import { QueryTypes, UniqueConstraintError } from 'sequelize';
import { models, sequelize } from '../../db/models/index.js';
import { channelProvider, providerStatus } from '../../integrations/messaging/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { recordAudit } from '../audit/audit.service.js';
import { like, page } from '../backoffice/shared.js';
import { CHANNELS, EVENT_BY_CODE, LIMITS } from './catalog.js';
import { consentHistory, getPreferences } from './consent.service.js';
import { checkTemplate, emailHtml, placeholders, render } from './render.js';
import { queueDepth } from './worker.js';

/**
 * Staff side of notifications (Settings > Notifications in the admin panel):
 *   events      which channels each event uses (within what the event allows), or switch an event off
 *   templates   versioned wording: draft -> submit -> approve (by someone other than the author) or reject. Approving a
 *               version retires the previous approved one. SMS and WhatsApp versions need the provider's template id
 *               (DLT template id / Meta template name) before they can be approved.
 *   log         every message, its status and attempts; retry a failed message, cancel a queued one
 */

const select = (sql, replacements, transaction) => sequelize.query(sql, { replacements, transaction, type: QueryTypes.SELECT });
const audit = (req, action, entityType, entityId, before, after, transaction) => recordAudit(req, { action, entityType, entityId, before, after }, { transaction });

// ---- Overview and events ------------------------------------------------------------------------------------------------

export async function overview() {
  const [counts] = await select(
    `SELECT count(*) FILTER (WHERE status = 'SENT' OR status = 'DELIVERED')::int AS sent, count(*) FILTER (WHERE status = 'FAILED')::int AS failed,
            count(*) FILTER (WHERE status = 'SKIPPED')::int AS skipped, count(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled
       FROM notifications WHERE created_at >= now() - interval '7 days' AND channel <> 'IN_APP'`,
  );
  const skipped = await select(
    `SELECT skip_reason AS reason, count(*)::int AS count FROM notifications WHERE status = 'SKIPPED' AND created_at >= now() - interval '7 days' GROUP BY 1 ORDER BY 2 DESC`,
  );
  const [pending] = await select("SELECT count(*)::int AS n FROM notification_templates WHERE status = 'PENDING_APPROVAL'");
  return { lastSevenDays: counts, skippedReasons: skipped, queue: await queueDepth(), providers: providerStatus(), templatesAwaitingApproval: pending.n };
}

const toEvent = (e, templates) => {
  const def = EVENT_BY_CODE.get(e.code);
  return {
    code: e.code, name: e.name, description: e.description, audience: e.audience, essential: e.essential, locked: Boolean(def?.locked),
    allowedChannels: e.allowed_channels ?? e.allowedChannels, channels: e.channels, isEnabled: e.is_enabled ?? e.isEnabled, variables: def ? Object.keys(def.variables) : [],
    templates: CHANNELS.filter((c) => (e.allowed_channels ?? e.allowedChannels).includes(c)).map((channel) => {
      const mine = templates.filter((t) => t.code === e.code && t.channel === channel);
      const approved = mine.find((t) => t.status === 'APPROVED');
      const open = mine.find((t) => ['DRAFT', 'PENDING_APPROVAL'].includes(t.status));
      return { channel, approved: approved ? { id: approved.id, version: approved.version } : null, open: open ? { id: open.id, version: open.version, status: open.status } : null };
    }),
  };
};

export async function listEvents() {
  const [events, templates] = await Promise.all([
    select('SELECT * FROM notification_events ORDER BY audience, code'),
    select("SELECT id, code, channel, version, status FROM notification_templates WHERE locale = 'en' AND status IN ('APPROVED','DRAFT','PENDING_APPROVAL')"),
  ]);
  return events.map((e) => toEvent(e, templates));
}

export async function updateEvent(req, code, { channels, isEnabled }) {
  const result = await sequelize.transaction(async (transaction) => {
    const e = await models.NotificationEvent.findOne({ where: { code }, transaction, lock: transaction.LOCK.UPDATE });
    if (!e) throw ApiError.notFound('Event not found.');
    const def = EVENT_BY_CODE.get(code);
    if (def?.locked && (isEnabled === false || (channels && !channels.length))) throw ApiError.conflict('Sign-in codes cannot be switched off: people would be unable to sign up or sign in.');
    if (channels) {
      const bad = channels.filter((c) => !e.allowedChannels.includes(c));
      if (bad.length) throw ApiError.validation({ channels: `This event cannot use ${bad.join(', ').toLowerCase()}.` });
    }
    const before = { channels: e.channels, isEnabled: e.isEnabled };
    await e.update({ ...(channels && { channels: CHANNELS.filter((c) => channels.includes(c)) }), ...(isEnabled !== undefined && { isEnabled }), updatedBy: req.auth.userId }, { transaction });
    await audit(req, 'notification_event.update', 'notification_event', e.id, before, { channels: e.channels, isEnabled: e.isEnabled }, transaction);
    return e;
  });
  return (await listEvents()).find((x) => x.code === result.code);
}

// ---- Templates --------------------------------------------------------------------------------------------------------

const TEMPLATE_SELECT = `t.*, cu.full_name AS created_by_name, au.full_name AS approved_by_name,
  (SELECT count(*)::int FROM notifications n WHERE n.template_id = t.id) AS used`;
const TEMPLATE_FROM = 'FROM notification_templates t LEFT JOIN users cu ON cu.id = t.created_by LEFT JOIN users au ON au.id = t.approved_by';
const toTemplate = (t) => ({
  id: t.id, event: t.code, channel: t.channel, locale: t.locale, version: t.version, status: t.status, subject: t.subject, body: t.body,
  providerTemplateId: t.provider_template_id, createdBy: t.created_by ? { id: t.created_by, name: t.created_by_name } : null,
  approvedBy: t.approved_by ? { id: t.approved_by, name: t.approved_by_name } : null, approvedAt: t.approved_at, submittedAt: t.submitted_at, reviewNote: t.review_note,
  retiredAt: t.retired_at, createdAt: t.created_at, updatedAt: t.updated_at, used: t.used ?? 0, builtIn: !t.created_by,
});

export function listTemplates({ event, channel, status, page: p, pageSize }) {
  const where = [];
  const r = {};
  if (event) { where.push('t.code = :event'); r.event = event; }
  if (channel) { where.push('t.channel = :channel'); r.channel = channel; }
  if (status) { where.push('t.status = :status'); r.status = status; }
  return page(TEMPLATE_SELECT, TEMPLATE_FROM, where, r, { page: p, pageSize, orderBy: "CASE t.status WHEN 'PENDING_APPROVAL' THEN 0 WHEN 'DRAFT' THEN 1 ELSE 2 END, t.code, t.channel, t.version DESC", map: toTemplate });
}

export async function getTemplate(id) {
  const [t] = await select(`SELECT ${TEMPLATE_SELECT} ${TEMPLATE_FROM} WHERE t.id = :id`, { id });
  if (!t) throw ApiError.notFound('Template not found.');
  const versions = await select(`SELECT ${TEMPLATE_SELECT} ${TEMPLATE_FROM} WHERE t.code = :code AND t.channel = :channel AND t.locale = :locale ORDER BY t.version DESC`, { code: t.code, channel: t.channel, locale: t.locale });
  const def = EVENT_BY_CODE.get(t.code);
  return { ...toTemplate(t), variables: def ? def.variables : {}, limits: LIMITS[t.channel], history: versions.map(toTemplate), preview: preview({ event: t.code, channel: t.channel, subject: t.subject, body: t.body }) };
}

const fail = (problems) => {
  if (Object.keys(problems).length) throw ApiError.validation(problems, 'Please correct the template.');
};

/** A new version (a DRAFT), starting from the given wording. Only one draft or pending version per template at a time. */
export async function createDraft(req, { event, channel, locale = 'en', subject = null, body, providerTemplateId = null }) {
  fail(checkTemplate({ event, channel, subject, body, providerTemplateId }));
  try {
    return await sequelize.transaction(async (transaction) => {
      const ev = await models.NotificationEvent.findOne({ where: { code: event }, transaction });
      if (!ev) throw ApiError.notFound('Event not found.');
      const [{ next }] = await select('SELECT coalesce(max(version), 0) + 1 AS next FROM notification_templates WHERE code = :event AND channel = :channel AND locale = :locale', { event, channel, locale }, transaction);
      const t = await models.NotificationTemplate.create({ code: event, channel, locale, version: next, subject: channel === 'SMS' || channel === 'WHATSAPP' ? null : subject, body, providerTemplateId, status: 'DRAFT', createdBy: req.auth.userId }, { transaction });
      await audit(req, 'notification_template.draft', 'notification_template', t.id, null, { event, channel, version: next }, transaction);
      return t.id;
    }).then(getTemplate);
  } catch (error) {
    if (error instanceof UniqueConstraintError) throw ApiError.conflict('There is already a draft or a version waiting for approval for this message. Finish or withdraw it first.');
    throw error;
  }
}

async function locked(id, transaction) {
  const t = await models.NotificationTemplate.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!t) throw ApiError.notFound('Template not found.');
  return t;
}

export async function updateDraft(req, id, input) {
  await sequelize.transaction(async (transaction) => {
    const t = await locked(id, transaction);
    if (t.status !== 'DRAFT') throw ApiError.conflict('Only a draft can be edited. Withdraw it from approval first, or start a new version.');
    const next = { subject: input.subject !== undefined ? input.subject : t.subject, body: input.body ?? t.body, providerTemplateId: input.providerTemplateId !== undefined ? input.providerTemplateId : t.providerTemplateId };
    fail(checkTemplate({ event: t.code, channel: t.channel, ...next }));
    await t.update(next, { transaction });
    await audit(req, 'notification_template.update', 'notification_template', id, null, { version: t.version }, transaction);
  });
  return getTemplate(id);
}

export async function deleteDraft(req, id) {
  await sequelize.transaction(async (transaction) => {
    const t = await locked(id, transaction);
    if (!['DRAFT', 'REJECTED'].includes(t.status)) throw ApiError.conflict('Only drafts and rejected versions can be deleted.');
    await t.destroy({ transaction });
    await audit(req, 'notification_template.delete', 'notification_template', id, { event: t.code, channel: t.channel, version: t.version }, null, transaction);
  });
  return { deleted: true };
}

/** submit: DRAFT -> PENDING_APPROVAL. withdraw: back to DRAFT. approve / reject: decided by someone else. */
export async function templateAction(req, id, action, { note } = {}) {
  await sequelize.transaction(async (transaction) => {
    const t = await locked(id, transaction);
    const from = t.status;
    if (action === 'submit') {
      if (t.status !== 'DRAFT') throw ApiError.conflict('Only a draft can be sent for approval.');
      fail(checkTemplate({ event: t.code, channel: t.channel, subject: t.subject, body: t.body, providerTemplateId: t.providerTemplateId }));
      await t.update({ status: 'PENDING_APPROVAL', submittedAt: new Date(), reviewNote: null }, { transaction });
    } else if (action === 'withdraw') {
      if (t.status !== 'PENDING_APPROVAL') throw ApiError.conflict('Only a version waiting for approval can be withdrawn.');
      if (t.createdBy && t.createdBy !== req.auth.userId) throw ApiError.forbidden('Only the author can withdraw this version.');
      await t.update({ status: 'DRAFT', submittedAt: null }, { transaction });
    } else if (action === 'approve') {
      if (t.status !== 'PENDING_APPROVAL') throw ApiError.conflict('Only a version waiting for approval can be approved.');
      if (t.createdBy === req.auth.userId) throw ApiError.forbidden('You wrote this version. Someone else must approve it.');
      if (['SMS', 'WHATSAPP'].includes(t.channel) && !t.providerTemplateId) {
        throw ApiError.validation({ providerTemplateId: t.channel === 'SMS' ? 'Add the DLT-registered template id before approving an SMS.' : 'Add the Meta-approved template name before approving a WhatsApp message.' });
      }
      const current = await models.NotificationTemplate.findOne({ where: { code: t.code, channel: t.channel, locale: t.locale, status: 'APPROVED' }, transaction, lock: transaction.LOCK.UPDATE });
      if (current) await current.update({ status: 'RETIRED', retiredAt: new Date() }, { transaction });
      await t.update({ status: 'APPROVED', approvedBy: req.auth.userId, approvedAt: new Date(), reviewNote: note ?? null }, { transaction });
    } else if (action === 'reject') {
      if (t.status !== 'PENDING_APPROVAL') throw ApiError.conflict('Only a version waiting for approval can be rejected.');
      if (t.createdBy === req.auth.userId) throw ApiError.forbidden('You cannot review your own version. Withdraw it instead.');
      await t.update({ status: 'REJECTED', reviewNote: note }, { transaction });
    }
    await audit(req, `notification_template.${action}`, 'notification_template', id, { status: from }, { status: t.status, version: t.version, note: note ?? null }, transaction);
  });
  return getTemplate(id);
}

/** Wording rendered with the event's sample values, and any problems with it. */
export function preview({ event, channel, subject, body }) {
  const def = EVENT_BY_CODE.get(event);
  if (!def) throw ApiError.notFound('Event not found.');
  const renderedSubject = render(subject, def.variables);
  const renderedBody = render(body, def.variables) ?? '';
  return {
    subject: renderedSubject, body: renderedBody, length: renderedBody.length, smsParts: channel === 'SMS' ? Math.max(1, Math.ceil(renderedBody.length / (/[^\x20-\x7e\n]/.test(renderedBody) ? 67 : 153))) : undefined,
    html: channel === 'EMAIL' ? emailHtml(renderedSubject, renderedBody) : undefined, variablesUsed: placeholders(`${subject ?? ''} ${body}`), problems: checkTemplate({ event, channel, subject, body }),
  };
}

// ---- Log --------------------------------------------------------------------------------------------------------------

const maskEmail = (e) => e.replace(/^(.{0,2})[^@]*(@.*)$/, (_, a, b) => `${a}***${b}`);
const maskPhone = (p) => p.replace(/^(\+?\d{2})\d+(\d{4})$/, '$1******$2');
export const maskRecipient = (channel, r) => (!r ? null : channel === 'EMAIL' ? maskEmail(r) : maskPhone(r));

const LOG_SELECT = 'n.id, n.channel, n.event_code, n.status, n.recipient, n.subject, n.attempts, n.max_attempts, n.skip_reason, n.last_error, n.provider, n.created_at, n.sent_at, n.scheduled_at, n.entity_type, n.entity_id, n.user_id, u.full_name';
const toLog = (n) => ({
  id: n.id, channel: n.channel, event: n.event_code, status: n.status, recipient: maskRecipient(n.channel, n.recipient), person: n.user_id ? { id: n.user_id, name: n.full_name } : null,
  subject: n.subject, attempts: n.attempts, maxAttempts: n.max_attempts, skipReason: n.skip_reason, lastError: n.last_error, provider: n.provider,
  createdAt: n.created_at, sentAt: n.sent_at, nextAttemptAt: n.status === 'QUEUED' ? n.scheduled_at : null, entityType: n.entity_type, entityId: n.entity_id,
});

export function listLog({ status, channel, event, q, from, to, entityId, page: p, pageSize }) {
  const where = ["n.channel <> 'IN_APP'"];
  const r = {};
  if (status) { where.push('n.status = :status'); r.status = status; }
  if (channel) { where.push('n.channel = :channel'); r.channel = channel; }
  if (event) { where.push('n.event_code = :event'); r.event = event; }
  if (entityId) { where.push('n.entity_id = :entityId'); r.entityId = entityId; }
  if (q) { where.push('(n.recipient ILIKE :like OR n.subject ILIKE :like OR u.full_name ILIKE :like)'); r.like = like(q); }
  if (from) { where.push("n.created_at >= (CAST(:from AS timestamp) AT TIME ZONE 'Asia/Kolkata')"); r.from = from; }
  if (to) { where.push("n.created_at < ((CAST(:to AS timestamp) + interval '1 day') AT TIME ZONE 'Asia/Kolkata')"); r.to = to; }
  return page(LOG_SELECT, 'FROM notifications n LEFT JOIN users u ON u.id = n.user_id', where, r, { page: p, pageSize, orderBy: 'n.created_at DESC, n.id', map: toLog });
}

export async function getLogEntry(id) {
  const [n] = await select(`SELECT ${LOG_SELECT}, n.body, n.template_id, t.version AS template_version FROM notifications n LEFT JOIN users u ON u.id = n.user_id LEFT JOIN notification_templates t ON t.id = n.template_id WHERE n.id = :id`, { id });
  if (!n) throw ApiError.notFound('Message not found.');
  const attempts = await models.NotificationAttempt.findAll({ where: { notificationId: id }, order: [['attempt', 'ASC']] });
  return {
    ...toLog(n), body: n.body, template: n.template_id ? { id: n.template_id, version: n.template_version } : null,
    attemptsLog: attempts.map((a) => ({ attempt: a.attempt, provider: a.provider, outcome: a.outcome, error: a.error, providerMessageId: a.providerMessageId, durationMs: a.durationMs, at: a.createdAt })),
  };
}

/** A failed message goes back in the queue with three more tries. Sign-in codes are never re-sent (they expired). */
export async function retryMessage(req, id) {
  await sequelize.transaction(async (transaction) => {
    const n = await models.Notification.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!n) throw ApiError.notFound('Message not found.');
    if (n.eventCode === 'auth.otp') throw ApiError.conflict('One-time codes are never sent again: they expire within minutes. The person can request a new code.');
    if (!['FAILED', 'CANCELLED'].includes(n.status)) throw ApiError.conflict('Only a failed or cancelled message can be sent again.');
    if (!channelProvider(n.channel)) throw ApiError.conflict('This channel is switched off, so the message cannot be sent.');
    const before = n.status;
    await n.update({ status: 'QUEUED', scheduledAt: new Date(), maxAttempts: Math.min(n.attempts + 3, 20), failedAt: null, cancelledBy: null }, { transaction });
    await audit(req, 'notification.retry', 'notification', id, { status: before }, { status: 'QUEUED' }, transaction);
  });
  return getLogEntry(id);
}

export async function cancelMessage(req, id) {
  await sequelize.transaction(async (transaction) => {
    const n = await models.Notification.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!n) throw ApiError.notFound('Message not found.');
    if (n.status !== 'QUEUED') throw ApiError.conflict('Only a message waiting to be sent can be cancelled.');
    await n.update({ status: 'CANCELLED', cancelledBy: req.auth.userId, lastError: 'Cancelled by staff.' }, { transaction });
    await audit(req, 'notification.cancel', 'notification', id, { status: 'QUEUED' }, { status: 'CANCELLED' }, transaction);
  });
  return getLogEntry(id);
}

/** A person's communication choices and their history, for support staff (Customers > customer). */
export async function personConsent(userId) {
  const user = await models.User.findByPk(userId, { attributes: ['id'] });
  if (!user) throw ApiError.notFound('Customer not found.');
  return { current: await getPreferences(userId), history: await consentHistory(userId) };
}
