import { QueryTypes } from 'sequelize';
import { z } from 'zod';
import { sequelize } from '../../db/models/index.js';
import { paginationQuery, toLimitOffset } from '../../utils/pagination.js';

export const rows = (sql, replacements, transaction) => sequelize.query(sql, { replacements, transaction, type: QueryTypes.SELECT });
export const one = async (sql, replacements, transaction) => (await rows(sql, replacements, transaction))[0];
export const like = (q) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
export const uuid = z.uuid('Invalid id.');
export const idParams = { id: uuid };
export const q = z.string().trim().min(1).max(100).optional();
export const dateParam = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.');

/** Runs a list query and its count with the same WHERE; returns { items, total }. */
export async function page(select, from, where, replacements, { page: p, pageSize, orderBy, map = (r) => r }) {
  const { limit, offset } = toLimitOffset({ page: p, pageSize });
  const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [items, [{ total }]] = await Promise.all([
    rows(`SELECT ${select} ${from} ${filter} ORDER BY ${orderBy} LIMIT :limit OFFSET :offset`, { ...replacements, limit, offset }),
    rows(`SELECT count(*)::int AS total ${from} ${filter}`, replacements),
  ]);
  return { items: items.map(map), total };
}

export { paginationQuery, z };
