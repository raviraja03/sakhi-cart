import { QueryTypes } from 'sequelize';
import { sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { LIST_COLUMNS, PUBLIC_FROM, PUBLIC_WHERE, toListItem } from '../catalogue/search.service.js';

/**
 * A signed-in customer's wishlist, so it follows them across devices and sessions. Guests keep theirs in the browser;
 * after sign-in the browser sends those product ids to POST /me/wishlist/merge.
 * Only products currently on the storefront can be added. A saved product that later leaves the storefront stays saved
 * (it may come back) but is listed separately as unavailable, with no price.
 */
export const MAX_ITEMS = 200;

const select = (sql, replacements, transaction) => sequelize.query(sql, { replacements, transaction, type: QueryTypes.SELECT });
const run = (sql, replacements, transaction) => sequelize.query(sql, { replacements, transaction });

export async function listWishlist(userId) {
  const saved = await select('SELECT product_id, created_at FROM wishlist_items WHERE user_id = :userId ORDER BY created_at DESC, id', { userId });
  if (!saved.length) return { items: [], unavailable: [] };
  const ids = saved.map((s) => s.product_id);
  const listed = await select(`SELECT ${LIST_COLUMNS} ${PUBLIC_FROM} WHERE ${PUBLIC_WHERE} AND p.id IN (:ids)`, { ids });
  const byId = new Map(listed.map((r) => [r.id, toListItem(r)]));
  const gone = ids.filter((id) => !byId.has(id));
  const unavailable = gone.length ? await select('SELECT id, slug, title FROM products WHERE id IN (:gone)', { gone }) : [];
  return {
    items: saved.filter((s) => byId.has(s.product_id)).map((s) => ({ ...byId.get(s.product_id), savedAt: s.created_at })),
    unavailable: unavailable.map((p) => ({ productId: p.id, slug: p.slug, title: p.title })),
  };
}

async function listedIds(ids, transaction) {
  if (!ids.length) return [];
  return (await select(`SELECT p.id ${PUBLIC_FROM} WHERE ${PUBLIC_WHERE} AND p.id IN (:ids)`, { ids }, transaction)).map((r) => r.id);
}

async function insert(userId, productIds, transaction) {
  const [{ count }] = await select('SELECT count(*)::int AS count FROM wishlist_items WHERE user_id = :userId', { userId }, transaction);
  const existing = new Set((await select('SELECT product_id FROM wishlist_items WHERE user_id = :userId AND product_id IN (:productIds)', { userId, productIds }, transaction)).map((r) => r.product_id));
  const fresh = productIds.filter((id) => !existing.has(id)).slice(0, Math.max(MAX_ITEMS - count, 0));
  for (const productId of fresh) {
    await run('INSERT INTO wishlist_items (user_id, product_id) VALUES (:userId, :productId) ON CONFLICT (user_id, product_id) DO NOTHING', { userId, productId }, transaction);
  }
  return { added: fresh.length, skipped: productIds.length - existing.size - fresh.length };
}

/** Saves one product. Idempotent: saving it again changes nothing. */
export async function addToWishlist(userId, productId) {
  return sequelize.transaction(async (transaction) => {
    // Serialise per customer so the size limit holds under concurrent requests.
    await run('SELECT id FROM users WHERE id = :userId FOR UPDATE', { userId }, transaction);
    const [listed] = await listedIds([productId], transaction);
    if (!listed) throw ApiError.notFound('This product is not available.');
    const { added, skipped } = await insert(userId, [productId], transaction);
    if (skipped) throw new ApiError(422, 'WISHLIST_FULL', `A wishlist can hold up to ${MAX_ITEMS} products.`);
    return { saved: true, added: added > 0 };
  });
}

export async function removeFromWishlist(userId, productId) {
  await run('DELETE FROM wishlist_items WHERE user_id = :userId AND product_id = :productId', { userId, productId });
}

/** Adds the browser's saved products (ids not on the storefront are ignored). Returns the merged list. */
export async function mergeWishlist(userId, productIds) {
  const unique = [...new Set(productIds)];
  await sequelize.transaction(async (transaction) => {
    await run('SELECT id FROM users WHERE id = :userId FOR UPDATE', { userId }, transaction);
    const listed = await listedIds(unique, transaction);
    if (listed.length) await insert(userId, unique.filter((id) => listed.includes(id)), transaction);
  });
  return listWishlist(userId);
}
