import { logger } from '../../config/logger.js';
import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { recordAudit } from '../audit/audit.service.js';
import { notify } from '../notifications/notify.service.js';
import { money } from '../notifications/resolvers.js';
import { rows } from './shared.js';

/**
 * Quotations for corporate and bulk enquiries. A quotation is versioned per enquiry (QT5001 v1, v2 ...) and at most one is
 * open (DRAFT or SENT) at a time:
 *   DRAFT -> SENT (the team sent it to the customer by e-mail; the enquiry becomes QUOTED)
 *   SENT  -> ACCEPTED (the enquiry is WON) | DECLINED (with the customer's reason) | EXPIRED (past its validity date)
 *   DRAFT or SENT -> WITHDRAWN (replaced by a revised quotation)
 * The quotation document itself is prepared and e-mailed by the team; this records its terms and its status. Every step
 * is written to the enquiry's timeline and the audit log.
 */

const CLOSED = ['WON', 'LOST', 'CLOSED', 'SPAM'];
const dateText = (d) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const todayIst = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

export const toQuotation = (x) => ({
  id: x.id, number: x.quotationNumber ?? x.quotation_number, version: x.version, status: x.status, amountMinor: Number(x.amountMinor ?? x.amount_minor),
  validUntil: x.validUntil ?? x.valid_until, summary: x.summary, terms: x.terms, decisionNote: x.decisionNote ?? x.decision_note,
  createdBy: x.created_by_name ?? null, sentAt: x.sentAt ?? x.sent_at, decidedAt: x.decidedAt ?? x.decided_at, createdAt: x.createdAt ?? x.created_at,
  expired: (x.status === 'SENT') && String(x.validUntil ?? x.valid_until) < todayIst(),
});

export async function quotationsFor(enquiryId) {
  const list = await rows('SELECT q.*, u.full_name AS created_by_name FROM enquiry_quotations q LEFT JOIN users u ON u.id = q.created_by WHERE q.enquiry_id = :enquiryId ORDER BY q.version DESC', { enquiryId });
  return list.map(toQuotation);
}

async function lockedEnquiry(id, transaction) {
  const e = await models.Enquiry.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!e) throw ApiError.notFound('Enquiry not found.');
  return e;
}
const note = (enquiryId, req, kind, body, transaction) => models.EnquiryNote.create({ enquiryId, authorUserId: req?.auth?.userId ?? null, kind, body }, { transaction });

export async function createQuotation(req, enquiryId, { amountMinor, validUntil, summary, terms }) {
  if (validUntil < todayIst()) throw ApiError.validation({ validUntil: 'The quotation must be valid until today or later.' });
  return sequelize.transaction(async (transaction) => {
    const e = await lockedEnquiry(enquiryId, transaction);
    if (CLOSED.includes(e.status)) throw ApiError.conflict('This enquiry is closed. Reopen it before quoting.');
    const open = await models.EnquiryQuotation.findOne({ where: { enquiryId, status: ['DRAFT', 'SENT'] }, transaction });
    if (open) throw ApiError.conflict(`Quotation ${open.quotationNumber} is still open. Withdraw it before preparing a revised one.`);
    const [{ next }] = await rows('SELECT coalesce(max(version), 0) + 1 AS next FROM enquiry_quotations WHERE enquiry_id = :enquiryId', { enquiryId }, transaction);
    const q = await models.EnquiryQuotation.create({ enquiryId, version: next, amountMinor, validUntil, summary, terms: terms ?? null, createdBy: req.auth.userId }, { transaction });
    await note(enquiryId, req, 'QUOTATION', `Quotation ${q.quotationNumber} (version ${next}) drafted: ${money(amountMinor)}, valid until ${dateText(validUntil)}.`, transaction);
    await recordAudit(req, { action: 'enquiry_quotation.create', entityType: 'enquiry_quotation', entityId: q.id, after: { enquiryId, version: next, amountMinor, validUntil } }, { transaction });
    return toQuotation(q);
  });
}

export async function updateQuotation(req, id, input) {
  if (input.validUntil && input.validUntil < todayIst()) throw ApiError.validation({ validUntil: 'The quotation must be valid until today or later.' });
  return sequelize.transaction(async (transaction) => {
    const q = await models.EnquiryQuotation.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!q) throw ApiError.notFound('Quotation not found.');
    if (q.status !== 'DRAFT') throw ApiError.conflict('A quotation can be changed only while it is a draft. Withdraw it and prepare a revised one.');
    const before = { amountMinor: Number(q.amountMinor), validUntil: q.validUntil };
    await q.update(input, { transaction });
    await recordAudit(req, { action: 'enquiry_quotation.update', entityType: 'enquiry_quotation', entityId: id, before, after: input }, { transaction });
    return toQuotation(q);
  });
}

const STEPS = {
  send: { from: ['DRAFT'], to: 'SENT' },
  accept: { from: ['SENT'], to: 'ACCEPTED' },
  decline: { from: ['SENT'], to: 'DECLINED' },
  withdraw: { from: ['DRAFT', 'SENT'], to: 'WITHDRAWN' },
};

/** send / accept / decline / withdraw, with their effect on the enquiry. */
export async function quotationAction(req, id, action, { note: text } = {}) {
  const step = STEPS[action];
  return sequelize.transaction(async (transaction) => {
    const q = await models.EnquiryQuotation.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!q) throw ApiError.notFound('Quotation not found.');
    const e = await lockedEnquiry(q.enquiryId, transaction);
    if (!step.from.includes(q.status)) throw ApiError.conflict(`A ${q.status.toLowerCase()} quotation cannot be ${{ send: 'sent', accept: 'accepted', decline: 'declined', withdraw: 'withdrawn' }[action]}.`);
    if (action === 'send' && q.validUntil < todayIst()) throw ApiError.conflict('This draft is already past its validity date. Change the date first.');
    if (action === 'accept' && q.validUntil < todayIst()) throw ApiError.conflict('This quotation has expired. Prepare a revised one for the customer.');
    const now = new Date();
    await q.update({ status: step.to, ...(action === 'send' && { sentAt: now }), ...(['accept', 'decline'].includes(action) && { decidedAt: now }), ...(text && { decisionNote: text }) }, { transaction });
    const changes = {};
    if (action === 'send' && ['NEW', 'IN_PROGRESS'].includes(e.status)) changes.status = 'QUOTED';
    if (action === 'send') changes.lastContactedAt = now;
    if (action === 'accept') changes.status = 'WON';
    if (Object.keys(changes).length) await e.update(changes, { transaction });
    const label = { send: 'sent to the customer', accept: 'accepted by the customer', decline: 'declined by the customer', withdraw: 'withdrawn' }[action];
    await note(e.id, req, 'QUOTATION', `Quotation ${q.quotationNumber} (${money(q.amountMinor)}) ${label}${text ? `: ${text}` : '.'}${changes.status ? ` Enquiry status: ${changes.status.toLowerCase()}.` : ''}`, transaction);
    await recordAudit(req, { action: `enquiry_quotation.${action}`, entityType: 'enquiry_quotation', entityId: id, before: { status: step.from }, after: { status: step.to, enquiryStatus: changes.status ?? e.status } }, { transaction });
    return toQuotation(q);
  });
}

// ---- Reminders and expiry (background) -------------------------------------------------------------------------------

/**
 * Enquiries whose follow-up time has arrived remind the person they are assigned to, once per follow-up date (in-app
 * and e-mail). Sent quotations past their validity date become EXPIRED. Returns what it did.
 */
export async function runEnquiryReminders(now = new Date()) {
  const due = await rows(
    `SELECT id FROM enquiries WHERE follow_up_at <= :now AND assigned_to IS NOT NULL AND status IN ('NEW','IN_PROGRESS','QUOTED')
        AND (follow_up_reminded_at IS NULL OR follow_up_reminded_at < follow_up_at) ORDER BY follow_up_at LIMIT 100`,
    { now },
  );
  let reminded = 0;
  for (const { id } of due) {
    await sequelize.transaction(async (transaction) => {
      const e = await models.Enquiry.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE, skipLocked: true });
      if (!e || !e.followUpAt || (e.followUpRemindedAt && e.followUpRemindedAt >= e.followUpAt)) return;
      await e.update({ followUpRemindedAt: now }, { transaction });
      await models.EnquiryNote.create({ enquiryId: id, kind: 'REMINDER', body: 'Follow-up reminder sent to the assignee.' }, { transaction });
      await notify('enquiry.follow_up_due', { enquiryId: id }, transaction);
      reminded += 1;
    });
  }
  const expired = await rows(
    `UPDATE enquiry_quotations SET status = 'EXPIRED' WHERE status = 'SENT' AND valid_until < (now() AT TIME ZONE 'Asia/Kolkata')::date
      RETURNING id, enquiry_id, quotation_number`,
  );
  for (const q of expired) await models.EnquiryNote.create({ enquiryId: q.enquiry_id, kind: 'QUOTATION', body: `Quotation ${q.quotation_number} expired without a decision.` });
  return { reminded, expired: expired.length };
}

export function startFollowUpReminders({ intervalMs = 15 * 60_000 } = {}) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const r = await runEnquiryReminders();
      if (r.reminded || r.expired) logger.info({ enquiries: r }, 'enquiry reminders');
    } catch (error) {
      logger.error({ err: error }, 'enquiry reminders failed');
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
