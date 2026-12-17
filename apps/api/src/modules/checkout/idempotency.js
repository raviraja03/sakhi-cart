import { createHash } from 'node:crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../../db/models/index.js';
import { ApiError } from '../../utils/ApiError.js';

/**
 * Idempotency keys for requests that must never run twice (placing an order, starting a payment). The client sends an
 * Idempotency-Key header (a fresh random value per intended action, reused on retries).
 *  - First request with a key: the key is claimed (a row inserted, unique per scope), the work runs, and its response is
 *    stored. A retry with the same key and the same body gets the stored response back, nothing is done again.
 *  - Same key, different body: refused (422), because it is a client bug.
 *  - Same key while the first request is still running: 409, retry shortly.
 *  - If the work fails, the claim is released so the customer can try again with the same key.
 * Keys are scoped to the signed-in user and kept for 24 hours.
 */
const TTL_HOURS = 24;
const STALE_LOCK_MS = 120_000;

const select = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
const run = (sql, replacements) => sequelize.query(sql, { replacements });

export const KEY_FORMAT = /^[A-Za-z0-9_-]{8,128}$/;
const hashOf = (body) => createHash('sha256').update(JSON.stringify(body ?? {})).digest('hex');

export function idempotencyKey(req) {
  const key = req.get('idempotency-key');
  if (!key) throw ApiError.validation({ 'Idempotency-Key': 'Send an Idempotency-Key header (a new random value for each order).' });
  if (!KEY_FORMAT.test(key)) throw ApiError.validation({ 'Idempotency-Key': 'Use 8 to 128 letters, digits, dashes or underscores.' });
  return key;
}

/** Runs `work()` once per (scope, key). Returns { status, body, replayed }. */
export async function once({ scope, key, userId, body }, work) {
  const requestHash = hashOf(body);
  const scoped = `${scope}:${userId ?? 'anonymous'}`;
  const [claimed] = await select(
    `INSERT INTO idempotency_keys (scope, key, user_id, request_hash, locked_at, expires_at)
     VALUES (:scope, :key, :userId, :requestHash, now(), now() + make_interval(hours => :ttl))
     ON CONFLICT (scope, key) DO NOTHING RETURNING id`,
    { scope: scoped, key, userId, requestHash, ttl: TTL_HOURS },
  );
  if (!claimed) {
    const [existing] = await select('SELECT id, request_hash, response_status, response_body, locked_at, expires_at FROM idempotency_keys WHERE scope = :scope AND key = :key', { scope: scoped, key });
    if (!existing) return once({ scope, key, userId, body }, work); // released between the two statements
    if (existing.request_hash !== requestHash) throw new ApiError(422, 'IDEMPOTENCY_KEY_REUSED', 'This request key was already used for a different request.');
    if (existing.response_status !== null) return { status: existing.response_status, body: existing.response_body, replayed: true };
    if (Date.now() - new Date(existing.locked_at).getTime() < STALE_LOCK_MS) throw new ApiError(409, 'REQUEST_IN_PROGRESS', 'This request is still being processed. Please wait a moment.');
    // A crashed earlier attempt: take the claim over.
    await run('UPDATE idempotency_keys SET locked_at = now() WHERE id = :id', { id: existing.id });
    return finish(existing.id, work);
  }
  return finish(claimed.id, work);
}

async function finish(id, work) {
  let result;
  try {
    result = await work();
  } catch (error) {
    await run('DELETE FROM idempotency_keys WHERE id = :id', { id }).catch(() => {});
    throw error;
  }
  await run('UPDATE idempotency_keys SET response_status = :status, response_body = CAST(:body AS jsonb), locked_at = NULL WHERE id = :id', {
    id, status: result.status, body: JSON.stringify(result.body),
  });
  return { ...result, replayed: false };
}

/** Housekeeping: expired keys are deleted. */
export async function purgeExpiredKeys() {
  const [, meta] = await run('DELETE FROM idempotency_keys WHERE expires_at <= now()');
  return meta?.rowCount ?? 0;
}
