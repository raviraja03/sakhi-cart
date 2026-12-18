import { randomUUID } from 'node:crypto';
import { models, sequelize } from '../../db/models/index.js';
import { objectStream, putObject, removeObject } from '../../integrations/storage.js';
import { ApiError } from '../../utils/ApiError.js';
import { recordAudit } from '../audit/audit.service.js';
import { notify } from '../notifications/notify.service.js';
import { inspectUpload } from '../onboarding/fileCheck.js';
import { rows } from './shared.js';

/**
 * Support tickets for signed-in customers (My account > Help), and attachments on ticket messages for customers and
 * agents alike.
 *
 * A customer sees only their own tickets and only the messages meant for them (never internal notes). A ticket can be
 * linked to one of the customer's own orders. Attachments (PDF, JPG, PNG, up to 3 per message) are checked from their
 * bytes (not their name), kept in private storage under support/<ticket>/, and downloaded only through the API after
 * checking who is asking.
 */

export const MAX_FILES = 3;
const CATEGORIES = ['GENERAL', 'ORDER', 'PAYMENT', 'SHIPPING', 'RETURN_REFUND', 'PRODUCT', 'SELLER', 'ACCOUNT'];
export { CATEGORIES as TICKET_CATEGORIES };

/** Inspects every file first (nothing is stored if one is refused), then stores them; returns what to record. */
async function storeFiles(ticketId, files) {
  if (files.length > MAX_FILES) throw ApiError.validation({ files: `Attach at most ${MAX_FILES} files.` });
  const checked = files.map((f) => ({ file: f, info: inspectUpload(f) }));
  const stored = [];
  try {
    for (const { file, info } of checked) {
      const key = `support/${ticketId}/${randomUUID()}.${info.extension}`;
      await putObject(key, file.buffer);
      stored.push({ storageKey: key, fileName: info.filename, contentType: info.mimeType, sizeBytes: file.buffer.length });
    }
  } catch (error) {
    await Promise.all(stored.map((s) => removeObject(s.storageKey).catch(() => {})));
    throw error;
  }
  return stored;
}

/**
 * Adds a message with its attachments. Runs `inTransaction(transaction, message)` for the status changes that go with it.
 * When the database work fails, the stored files are removed again.
 */
export async function addMessageWithFiles(ticketId, { authorType, authorUserId, body, isInternal = false }, files, inTransaction) {
  const stored = files.length ? await storeFiles(ticketId, files) : [];
  try {
    return await sequelize.transaction(async (transaction) => {
      const message = await models.SupportMessage.create({ ticketId, authorType, authorUserId, body, isInternal }, { transaction });
      if (stored.length) await models.SupportAttachment.bulkCreate(stored.map((s) => ({ ...s, ticketId, messageId: message.id, uploadedBy: authorUserId })), { transaction });
      await inTransaction?.(transaction, message);
      return message;
    });
  } catch (error) {
    await Promise.all(stored.map((s) => removeObject(s.storageKey).catch(() => {})));
    throw error;
  }
}

export async function attachmentsFor(ticketId, { includeInternal }) {
  const list = await rows(
    `SELECT a.id, a.message_id, a.file_name, a.content_type, a.size_bytes, a.created_at FROM support_attachments a JOIN support_messages m ON m.id = a.message_id
      WHERE a.ticket_id = :ticketId ${includeInternal ? '' : 'AND NOT m.is_internal'} ORDER BY a.created_at, a.id`,
    { ticketId },
  );
  return list.map((a) => ({ id: a.id, messageId: a.message_id, fileName: a.file_name, contentType: a.content_type, sizeBytes: a.size_bytes, createdAt: a.created_at }));
}

/** Opens an attachment: staff any; a customer only on their own ticket and not on an internal note. */
export async function openAttachment(id, { userId = null, staff = false }) {
  const [a] = await rows(
    `SELECT a.*, t.user_id, m.is_internal FROM support_attachments a JOIN support_tickets t ON t.id = a.ticket_id JOIN support_messages m ON m.id = a.message_id WHERE a.id = :id`,
    { id },
  );
  if (!a || (!staff && (a.user_id !== userId || a.is_internal))) throw ApiError.notFound('File not found.');
  const stream = await objectStream(a.storage_key).catch(() => { throw ApiError.notFound('File not found.'); });
  return { doc: { mimeType: a.content_type, sizeBytes: a.size_bytes, detectedType: a.storage_key.split('.').pop(), originalFilename: a.file_name }, stream };
}

// ---- The customer's own tickets ------------------------------------------------------------------------------------

const toMine = (t) => ({
  id: t.id, ticketNumber: t.ticket_number, subject: t.subject, category: t.category, status: t.status, order: t.order_id ? { id: t.order_id, orderNumber: t.order_number } : null,
  lastMessageAt: t.last_message_at, awaitingYou: t.status === 'PENDING_CUSTOMER', createdAt: t.created_at, resolvedAt: t.resolved_at,
});

export async function listMyTickets(userId) {
  const list = await rows(
    `SELECT t.*, o.order_number, (SELECT max(m.created_at) FROM support_messages m WHERE m.ticket_id = t.id AND NOT m.is_internal) AS last_message_at
       FROM support_tickets t LEFT JOIN orders o ON o.id = t.order_id WHERE t.user_id = :userId ORDER BY t.updated_at DESC LIMIT 100`,
    { userId },
  );
  return list.map(toMine);
}

export async function getMyTicket(userId, id) {
  const [t] = await rows('SELECT t.*, o.order_number FROM support_tickets t LEFT JOIN orders o ON o.id = t.order_id WHERE t.id = :id AND t.user_id = :userId', { id, userId });
  if (!t) throw ApiError.notFound('Ticket not found.');
  const messages = await rows(
    `SELECT m.id, m.author_type, m.body, m.created_at, u.full_name FROM support_messages m LEFT JOIN users u ON u.id = m.author_user_id
      WHERE m.ticket_id = :id AND NOT m.is_internal AND m.author_type <> 'SYSTEM' ORDER BY m.created_at, m.id`,
    { id },
  );
  const files = await attachmentsFor(id, { includeInternal: false });
  return {
    ...toMine(t),
    messages: messages.map((m) => ({
      id: m.id, from: m.author_type === 'CUSTOMER' ? 'YOU' : 'SAKHI_CART', author: m.author_type === 'CUSTOMER' ? 'You' : `${String(m.full_name ?? 'Sakhi Cart').split(' ')[0]} from Sakhi Cart`,
      body: m.body, at: m.created_at, attachments: files.filter((f) => f.messageId === m.id),
    })),
  };
}

/** A new ticket from a signed-in customer, optionally about one of their own orders. */
export async function createMyTicket(req, { subject, category, orderId, message }, files) {
  const userId = req.auth.userId;
  const user = await models.User.findByPk(userId, { attributes: ['id', 'fullName', 'email', 'phone'] });
  if (orderId) {
    const order = await models.Order.findOne({ where: { id: orderId, customerId: userId }, attributes: ['id'] });
    if (!order) throw ApiError.validation({ orderId: 'Choose one of your orders.' });
  }
  const ticket = await models.SupportTicket.create({
    userId, orderId: orderId ?? null, requesterName: user.fullName, requesterEmail: user.email, requesterPhone: user.phone, subject, category,
    priority: category === 'RETURN_REFUND' || category === 'PAYMENT' ? 'HIGH' : 'NORMAL',
  });
  try {
    await addMessageWithFiles(ticket.id, { authorType: 'CUSTOMER', authorUserId: userId, body: message }, files, async (transaction) => {
      await recordAudit(req, { action: 'ticket.create', entityType: 'support_ticket', entityId: ticket.id, after: { category, orderId: orderId ?? null, files: files.length } }, { transaction });
      await notify('support.ticket_created', { ticketId: ticket.id }, transaction);
    });
  } catch (error) {
    await ticket.destroy().catch(() => {});
    throw error;
  }
  return getMyTicket(userId, ticket.id);
}

/** The customer replies. A resolved ticket opens again; a closed one cannot take replies (start a new one). */
export async function replyToMyTicket(req, id, { message }, files) {
  const userId = req.auth.userId;
  const t = await models.SupportTicket.findOne({ where: { id, userId } });
  if (!t) throw ApiError.notFound('Ticket not found.');
  if (t.status === 'CLOSED') throw ApiError.conflict('This request is closed. Please open a new one.');
  await addMessageWithFiles(id, { authorType: 'CUSTOMER', authorUserId: userId, body: message }, files, async (transaction) => {
    const locked = await models.SupportTicket.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    const from = locked.status;
    if (from !== 'OPEN') {
      await locked.update({ status: 'OPEN', resolvedAt: null }, { transaction });
      await models.SupportMessage.create({ ticketId: id, authorType: 'SYSTEM', authorUserId: userId, body: `The customer replied: status ${from.toLowerCase().replace(/_/g, ' ')} → open.`, isInternal: true }, { transaction });
    }
    await recordAudit(req, { action: 'ticket.customer_reply', entityType: 'support_ticket', entityId: id, after: { files: files.length } }, { transaction });
  });
  return getMyTicket(userId, id);
}

/** The customer says their problem is solved. */
export async function resolveMyTicket(req, id) {
  const userId = req.auth.userId;
  await sequelize.transaction(async (transaction) => {
    const t = await models.SupportTicket.findOne({ where: { id, userId }, transaction, lock: transaction.LOCK.UPDATE });
    if (!t) throw ApiError.notFound('Ticket not found.');
    if (['RESOLVED', 'CLOSED'].includes(t.status)) return;
    await t.update({ status: 'RESOLVED', resolvedAt: new Date() }, { transaction });
    await models.SupportMessage.create({ ticketId: id, authorType: 'SYSTEM', authorUserId: userId, body: 'The customer marked this request as solved.', isInternal: true }, { transaction });
    await recordAudit(req, { action: 'ticket.customer_resolve', entityType: 'support_ticket', entityId: id }, { transaction });
  });
  return getMyTicket(userId, id);
}

/** The customer's orders to choose from when opening a ticket (most recent first). */
export async function myOrdersForSupport(userId) {
  const list = await rows("SELECT id, order_number, placed_at, status FROM orders WHERE customer_id = :userId AND status <> 'PENDING_PAYMENT' ORDER BY coalesce(placed_at, created_at) DESC LIMIT 50", { userId });
  return list.map((o) => ({ id: o.id, orderNumber: o.order_number, placedAt: o.placed_at, status: o.status }));
}
