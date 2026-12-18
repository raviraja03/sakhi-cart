import { QueryTypes } from 'sequelize';
import { sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';

/** The signed-in person's in-app notifications (customers and sellers alike), newest first. */
const select = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });

const toItem = (n) => ({ id: n.id, event: n.event_code, title: n.subject, body: n.body, entityType: n.entity_type, entityId: n.entity_id, read: Boolean(n.read_at), createdAt: n.created_at });

export async function inbox(userId, { unread = false, limit = 30, before = null } = {}) {
  const where = ["user_id = :userId", "channel = 'IN_APP'", "status = 'SENT'"];
  if (unread) where.push('read_at IS NULL');
  if (before) where.push('created_at < :before');
  const items = await select(`SELECT id, event_code, subject, body, entity_type, entity_id, read_at, created_at FROM notifications WHERE ${where.join(' AND ')} ORDER BY created_at DESC, id LIMIT :limit`, { userId, limit, before });
  const [{ n }] = await select("SELECT count(*)::int AS n FROM notifications WHERE user_id = :userId AND channel = 'IN_APP' AND status = 'SENT' AND read_at IS NULL", { userId });
  return { items: items.map(toItem), unread: n };
}

export async function markRead(userId, id) {
  const [, meta] = await sequelize.query("UPDATE notifications SET read_at = coalesce(read_at, now()) WHERE id = :id AND user_id = :userId AND channel = 'IN_APP'", { replacements: { id, userId } });
  if (!meta?.rowCount) throw ApiError.notFound('Notification not found.');
  return { read: true };
}

export async function markAllRead(userId) {
  const [, meta] = await sequelize.query("UPDATE notifications SET read_at = now() WHERE user_id = :userId AND channel = 'IN_APP' AND read_at IS NULL", { replacements: { userId } });
  return { marked: meta?.rowCount ?? 0 };
}
