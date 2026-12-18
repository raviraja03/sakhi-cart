import { models, sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { recordAudit } from '../audit/audit.service.js';
import { notify } from '../notifications/notify.service.js';
import { quotationsFor } from './quotations.service.js';
import { addMessageWithFiles, attachmentsFor } from './tickets.service.js';
import { like, page, rows } from './shared.js';

/**
 * Corporate enquiries and customer support: public submission from the storefront forms, and the staff queues
 * (assignment, status, internal notes, follow-ups, quotations, replies). The person who wrote in is told by e-mail
 * (notifications: enquiry.received, support.ticket_created, support.agent_replied); internal notes are never sent.
 */

const toPhone = (p) => (p ? (p.startsWith('+') ? p : `+91${p.replace(/\D/g, '').slice(-10)}`) : null);
const refOf = (prefix, id) => `${prefix}-${id.slice(0, 8).toUpperCase()}`;

/** Staff who can be assigned work needing `permission` (active, holding it through a role). */
export async function assignees(permission) {
  const list = await rows(
    `SELECT DISTINCT u.id, u.full_name FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN role_permissions rp ON rp.role_id = ur.role_id
       JOIN permissions p ON p.id = rp.permission_id WHERE p.code = :permission AND u.status = 'ACTIVE' ORDER BY u.full_name`,
    { permission },
  );
  return list.map((u) => ({ id: u.id, name: u.full_name }));
}
async function assertAssignable(userId, permission, transaction) {
  if (!userId) return;
  const [ok] = await rows(
    `SELECT 1 FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN role_permissions rp ON rp.role_id = ur.role_id JOIN permissions p ON p.id = rp.permission_id
      WHERE u.id = :userId AND u.status = 'ACTIVE' AND p.code = :permission LIMIT 1`,
    { userId, permission },
    transaction,
  );
  if (!ok) throw ApiError.validation({ assignedTo: 'Choose an active team member who handles this work.' });
}

// ---- Corporate enquiries -------------------------------------------------------------------------------------------

export async function submitEnquiry(input) {
  return sequelize.transaction(async (transaction) => {
    const e = await models.Enquiry.create({
      enquiryType: input.type, name: input.contactPerson, company: input.companyName ?? null, email: input.email.toLowerCase(), phone: toPhone(input.phone),
      productInterest: input.productInterest ?? null, quantity: input.quantity ?? null, budgetRange: input.budgetRange ?? null, requiredBy: input.deliveryDate ?? null,
      deliveryLocation: input.deliveryLocation ?? null, customisation: input.customisation ?? null, message: input.message ?? null, consentGiven: true,
    }, { transaction });
    await notify('enquiry.received', { enquiryId: e.id }, transaction);
    return { reference: refOf('ENQ', e.id), submittedAt: e.createdAt };
  });
}

const toEnquiry = (e) => ({
  id: e.id, reference: refOf('ENQ', e.id), type: e.enquiry_type, name: e.name, company: e.company, email: e.email, phone: e.phone, productInterest: e.product_interest,
  quantity: e.quantity, budgetRange: e.budget_range, requiredBy: e.required_by, deliveryLocation: e.delivery_location, customisation: e.customisation, message: e.message,
  status: e.status, assignedTo: e.assigned_to ? { id: e.assigned_to, name: e.assignee_name } : null, followUpAt: e.follow_up_at, lastContactedAt: e.last_contacted_at,
  quotation: e.quote_status ? { status: e.quote_status, number: e.quote_number, amountMinor: Number(e.quote_amount_minor), validUntil: e.quote_valid_until } : null,
  createdAt: e.created_at, updatedAt: e.updated_at,
});

const LATEST_QUOTE = `LEFT JOIN LATERAL (SELECT q.status AS quote_status, q.quotation_number AS quote_number, q.amount_minor AS quote_amount_minor, q.valid_until AS quote_valid_until
  FROM enquiry_quotations q WHERE q.enquiry_id = e.id ORDER BY q.version DESC LIMIT 1) lq ON true`;

export function listEnquiries(auth, { status, type, assigned, followUp, quotation, q, page: p, pageSize }) {
  const where = [];
  const r = {};
  if (status === 'OPEN') where.push(`e.status IN ('NEW','IN_PROGRESS','QUOTED')`);
  else if (status) { where.push('e.status = :status'); r.status = status; }
  if (type) { where.push('e.enquiry_type = :type'); r.type = type; }
  if (assigned === 'me') { where.push('e.assigned_to = :me'); r.me = auth.userId; }
  if (assigned === 'unassigned') where.push('e.assigned_to IS NULL');
  if (followUp === 'due') where.push(`e.follow_up_at <= now() AND e.status IN ('NEW','IN_PROGRESS','QUOTED')`);
  if (quotation === 'NONE') where.push('lq.quote_status IS NULL');
  else if (quotation) { where.push('lq.quote_status = :quotation'); r.quotation = quotation; }
  if (q) { where.push('(e.name ILIKE :like OR e.company ILIKE :like OR e.email ILIKE :like)'); r.like = like(q); }
  return page('e.*, u.full_name AS assignee_name, lq.*', `FROM enquiries e LEFT JOIN users u ON u.id = e.assigned_to ${LATEST_QUOTE}`, where, r, {
    page: p, pageSize, orderBy: followUp === 'due' ? 'e.follow_up_at ASC, e.id' : 'e.created_at DESC, e.id', map: toEnquiry,
  });
}

export async function getEnquiry(id) {
  const [e] = await rows(`SELECT e.*, u.full_name AS assignee_name, lq.* FROM enquiries e LEFT JOIN users u ON u.id = e.assigned_to ${LATEST_QUOTE} WHERE e.id = :id`, { id });
  if (!e) throw ApiError.notFound('Enquiry not found.');
  const notes = await rows('SELECT n.*, u.full_name AS author FROM enquiry_notes n LEFT JOIN users u ON u.id = n.author_user_id WHERE n.enquiry_id = :id ORDER BY n.created_at DESC, n.id DESC', { id });
  return { ...toEnquiry(e), quotations: await quotationsFor(id), notes: notes.map((n) => ({ id: n.id, kind: n.kind, body: n.body, author: n.author ?? 'System', at: n.created_at })) };
}

/** Status, assignee and follow-up date changes, each written to the enquiry's timeline. */
export async function updateEnquiry(req, id, { status, assignedTo, followUpAt }) {
  await sequelize.transaction(async (transaction) => {
    const e = await models.Enquiry.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!e) throw ApiError.notFound('Enquiry not found.');
    const notes = [];
    const changes = {};
    if (status !== undefined && status !== e.status) { changes.status = status; notes.push(['STATUS', `Status: ${e.status.toLowerCase().replace(/_/g, ' ')} → ${status.toLowerCase().replace(/_/g, ' ')}`]); }
    if (assignedTo !== undefined && assignedTo !== e.assignedTo) {
      await assertAssignable(assignedTo, 'enquiries.manage', transaction);
      changes.assignedTo = assignedTo;
      const [who] = assignedTo ? await rows('SELECT full_name FROM users WHERE id = :id', { id: assignedTo }, transaction) : [];
      notes.push(['ASSIGNMENT', assignedTo ? `Assigned to ${who.full_name}` : 'Unassigned']);
    }
    if (followUpAt !== undefined) {
      changes.followUpAt = followUpAt;
      changes.followUpRemindedAt = null; // a new date gets its own reminder
      notes.push(['FOLLOW_UP', followUpAt ? `Follow up on ${new Date(followUpAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}` : 'Follow-up cleared']);
    }
    if (!notes.length) return;
    await e.update(changes, { transaction });
    for (const [kind, body] of notes) await models.EnquiryNote.create({ enquiryId: id, authorUserId: req.auth.userId, kind, body }, { transaction });
    await recordAudit(req, { action: 'enquiry.update', entityType: 'enquiry', entityId: id, after: changes }, { transaction });
  });
  return getEnquiry(id);
}

/** An internal note, or a record of contact with the customer (CONTACT also sets last contacted). */
export async function addEnquiryNote(req, id, { body, kind }) {
  await sequelize.transaction(async (transaction) => {
    const e = await models.Enquiry.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!e) throw ApiError.notFound('Enquiry not found.');
    await models.EnquiryNote.create({ enquiryId: id, authorUserId: req.auth.userId, kind, body }, { transaction });
    if (kind === 'CONTACT') await e.update({ lastContactedAt: new Date(), ...(e.status === 'NEW' && { status: 'IN_PROGRESS' }) }, { transaction });
    await recordAudit(req, { action: `enquiry.${kind.toLowerCase()}`, entityType: 'enquiry', entityId: id }, { transaction });
  });
  return getEnquiry(id);
}

// ---- Support ------------------------------------------------------------------------------------------------------

const TOPIC_CATEGORY = {
  'An order I placed': 'ORDER', 'A product question': 'PRODUCT', 'Shipping and delivery': 'SHIPPING', 'Returns, refunds or cancellation': 'RETURN_REFUND',
  'Selling on Sakhi Cart': 'SELLER', 'Corporate or bulk gifting': 'GENERAL', 'Press or partnerships': 'GENERAL', 'Something else': 'GENERAL',
};
export const CONTACT_TOPICS = Object.keys(TOPIC_CATEGORY);

/** A contact-form message becomes a ticket with the message as its first entry. A matching order number is linked. */
export async function submitContact(input, { userId = null } = {}) {
  return sequelize.transaction(async (transaction) => {
    const order = input.orderNumber ? await models.Order.findOne({ where: { orderNumber: input.orderNumber.trim().toUpperCase() }, attributes: ['id'], transaction }) : null;
    const ticket = await models.SupportTicket.create({
      userId, orderId: order?.id ?? null, requesterName: input.fullName, requesterEmail: input.email.toLowerCase(), requesterPhone: toPhone(input.phone || null),
      subject: `${input.topic}${input.orderNumber ? ` (${input.orderNumber})` : ''}`, category: TOPIC_CATEGORY[input.topic] ?? 'GENERAL',
      priority: TOPIC_CATEGORY[input.topic] === 'RETURN_REFUND' ? 'HIGH' : 'NORMAL',
    }, { transaction });
    await models.SupportMessage.create({ ticketId: ticket.id, authorType: 'CUSTOMER', authorUserId: userId, body: input.message }, { transaction });
    await notify('support.ticket_created', { ticketId: ticket.id }, transaction);
    return { reference: ticket.ticketNumber, submittedAt: ticket.createdAt };
  });
}

const toTicket = (t) => ({
  id: t.id, ticketNumber: t.ticket_number, subject: t.subject, category: t.category, priority: t.priority, status: t.status,
  requester: { userId: t.user_id, name: t.requester_name, email: t.requester_email, phone: t.requester_phone },
  orderId: t.order_id, orderNumber: t.order_number ?? null, assignedTo: t.assigned_to ? { id: t.assigned_to, name: t.assignee_name } : null,
  messages: t.messages ?? undefined, firstResponseAt: t.first_response_at, resolvedAt: t.resolved_at, createdAt: t.created_at, updatedAt: t.updated_at,
});
const TICKET_FROM = 'FROM support_tickets t LEFT JOIN users u ON u.id = t.assigned_to LEFT JOIN orders o ON o.id = t.order_id';

export function listTickets(auth, { status, priority, category, assigned, q, page: p, pageSize }) {
  const where = [];
  const r = {};
  if (status === 'OPEN') where.push(`t.status IN ('OPEN','PENDING_INTERNAL','PENDING_CUSTOMER')`);
  else if (status) { where.push('t.status = :status'); r.status = status; }
  if (priority) { where.push('t.priority = :priority'); r.priority = priority; }
  if (category) { where.push('t.category = :category'); r.category = category; }
  if (assigned === 'me') { where.push('t.assigned_to = :me'); r.me = auth.userId; }
  if (assigned === 'unassigned') where.push('t.assigned_to IS NULL');
  if (q) { where.push('(t.ticket_number ILIKE :like OR t.subject ILIKE :like OR t.requester_name ILIKE :like OR t.requester_email ILIKE :like OR o.order_number ILIKE :like)'); r.like = like(q); }
  return page(
    `t.*, u.full_name AS assignee_name, o.order_number, (SELECT count(*)::int FROM support_messages m WHERE m.ticket_id = t.id AND NOT m.is_internal) AS messages`,
    TICKET_FROM, where, r,
    // Urgent first, then the oldest waiting: a queue, not a feed.
    { page: p, pageSize, orderBy: "CASE t.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'NORMAL' THEN 2 ELSE 3 END, t.created_at ASC, t.id", map: toTicket },
  );
}

export async function getTicket(id) {
  const [t] = await rows(`SELECT t.*, u.full_name AS assignee_name, o.order_number ${TICKET_FROM} WHERE t.id = :id`, { id });
  if (!t) throw ApiError.notFound('Ticket not found.');
  const messages = await rows('SELECT m.*, u.full_name AS author FROM support_messages m LEFT JOIN users u ON u.id = m.author_user_id WHERE m.ticket_id = :id ORDER BY m.created_at, m.id', { id });
  const files = await attachmentsFor(id, { includeInternal: true });
  return toTicket({
    ...t,
    messages: messages.map((m) => ({
      id: m.id, authorType: m.author_type, author: m.author ?? (m.author_type === 'CUSTOMER' ? t.requester_name : 'System'), body: m.body, internal: m.is_internal, at: m.created_at,
      attachments: files.filter((f) => f.messageId === m.id),
    })),
  });
}

export async function updateTicket(req, id, { status, priority, category, assignedTo }) {
  await sequelize.transaction(async (transaction) => {
    const t = await models.SupportTicket.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!t) throw ApiError.notFound('Ticket not found.');
    const changes = {};
    const log = [];
    if (status !== undefined && status !== t.status) {
      changes.status = status;
      changes.resolvedAt = ['RESOLVED', 'CLOSED'].includes(status) ? (t.resolvedAt ?? new Date()) : null;
      log.push(`Status: ${t.status.toLowerCase().replace(/_/g, ' ')} → ${status.toLowerCase().replace(/_/g, ' ')}`);
    }
    if (priority !== undefined && priority !== t.priority) { changes.priority = priority; log.push(`Priority: ${priority.toLowerCase()}`); }
    if (category !== undefined && category !== t.category) { changes.category = category; log.push(`Category: ${category.toLowerCase().replace(/_/g, ' ')}`); }
    if (assignedTo !== undefined && assignedTo !== t.assignedTo) {
      await assertAssignable(assignedTo, 'support.handle', transaction);
      changes.assignedTo = assignedTo;
      const [who] = assignedTo ? await rows('SELECT full_name FROM users WHERE id = :id', { id: assignedTo }, transaction) : [];
      log.push(assignedTo ? `Assigned to ${who.full_name}` : 'Unassigned');
    }
    if (!log.length) return;
    await t.update(changes, { transaction });
    await models.SupportMessage.create({ ticketId: id, authorType: 'SYSTEM', authorUserId: req.auth.userId, body: log.join('. '), isInternal: true }, { transaction });
    await recordAudit(req, { action: 'ticket.update', entityType: 'support_ticket', entityId: id, after: changes }, { transaction });
  });
  return getTicket(id);
}

/**
 * A reply to the customer, or an internal note, with up to three attachments. A reply moves the ticket to "waiting for
 * customer" (unless it is being resolved), records the first response time, and is sent to the customer
 * (support.agent_replied). An internal note is never shown or sent to the customer.
 */
export async function addTicketMessage(req, id, { body, internal, resolve }, files = []) {
  const t = await models.SupportTicket.findByPk(id, { attributes: ['id', 'status'] });
  if (!t) throw ApiError.notFound('Ticket not found.');
  if (t.status === 'CLOSED') throw ApiError.conflict('This ticket is closed. Reopen it to reply.');
  await addMessageWithFiles(id, { authorType: 'AGENT', authorUserId: req.auth.userId, body, isInternal: internal }, files, async (transaction, message) => {
    const locked = await models.SupportTicket.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (locked.status === 'CLOSED') throw ApiError.conflict('This ticket is closed. Reopen it to reply.');
    if (!internal) {
      await locked.update({
        ...(!locked.firstResponseAt && { firstResponseAt: new Date() }),
        status: resolve ? 'RESOLVED' : 'PENDING_CUSTOMER', ...(resolve && { resolvedAt: new Date() }),
        ...(!locked.assignedTo && { assignedTo: req.auth.userId }),
      }, { transaction });
      await notify('support.agent_replied', { ticketId: id, messageId: message.id }, transaction);
    }
    await recordAudit(req, { action: internal ? 'ticket.note' : 'ticket.reply', entityType: 'support_ticket', entityId: id, after: { resolve: Boolean(resolve), files: files.length } }, { transaction });
  });
  return getTicket(id);
}
