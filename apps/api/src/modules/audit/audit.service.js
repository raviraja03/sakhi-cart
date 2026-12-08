import { models } from '../../db/models/index.js';
import { logger } from '../../config/logger.js';

const REDACT = /(password|hash|secret|token|code|otp|account_number)/i;

function scrub(value) {
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, REDACT.test(k) ? '[redacted]' : scrub(v)]));
  }
  return value;
}

/**
 * Writes an append-only audit row for a sensitive action (TRD 12). Pass `transaction` so the audit row commits or rolls
 * back together with the change it describes. Secrets are scrubbed from before/after snapshots by key name.
 * `req` supplies the actor (req.auth), request ID, IP and user agent; pass `actor` to override (login, where there is no req.auth yet).
 */
export async function recordAudit(req, { action, entityType, entityId = null, before, after, actor }, { transaction } = {}) {
  const who = actor ?? { userId: req?.auth?.userId ?? null, roles: req?.auth?.roles ?? [] };
  try {
    await models.AuditLog.create(
      {
        actorUserId: who.userId,
        actorRoles: who.roles,
        action,
        entityType,
        entityId,
        beforeData: before === undefined ? null : scrub(before),
        afterData: after === undefined ? null : scrub(after),
        requestId: req?.id ?? null,
        ipAddress: req?.ip ?? null,
        userAgent: req?.get?.('user-agent')?.slice(0, 300) ?? null,
      },
      { transaction },
    );
  } catch (error) {
    // Inside a transaction a failed audit write must fail the action (no unaudited privileged change).
    if (transaction) throw error;
    logger.error({ err: error, action }, 'audit write failed');
  }
}
