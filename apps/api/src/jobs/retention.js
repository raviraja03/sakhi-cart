import { QueryTypes } from 'sequelize';
import { sequelize } from '../db/sequelize.js';

/**
 * Retention for short-lived security records (TRD 8.3: define retention for OTP, session and log data). Only records
 * that no longer do anything are removed, never business data (orders, payments, ledger, audit log, messages):
 *   otp_codes       one day after the code expired (codes live minutes; the day keeps recent abuse visible)
 *   login_attempts  after 90 days (lockouts look back minutes; 90 days covers a security investigation)
 *   user_sessions   30 days after the session could no longer be used (absolute expiry or refresh expiry, whichever
 *                   is later). Revoked sessions are kept that long too, so refresh-token reuse is still detected.
 * Deletes in batches so a large backlog never holds long locks. The audit log has its own, longer, policy
 * (kept indefinitely until the business sets one: docs/OPERATIONS_CHECKLIST.md).
 */
export const RETENTION = { otpDays: 1, loginAttemptDays: 90, sessionDays: 30 };
const BATCH = 5000;

async function deleteInBatches(sql, replacements) {
  let total = 0;
  for (;;) {
    const rows = await sequelize.query(sql, { replacements: { ...replacements, batch: BATCH }, type: QueryTypes.SELECT });
    total += rows.length;
    if (rows.length < BATCH) return total;
  }
}

export async function purgeExpiredSecurityRecords(now = new Date()) {
  const otp = await deleteInBatches(
    `DELETE FROM otp_codes WHERE id IN (SELECT id FROM otp_codes WHERE expires_at < CAST(:now AS timestamptz) - make_interval(days => :days) LIMIT :batch) RETURNING id`,
    { now, days: RETENTION.otpDays },
  );
  const attempts = await deleteInBatches(
    `DELETE FROM login_attempts WHERE id IN (SELECT id FROM login_attempts WHERE created_at < CAST(:now AS timestamptz) - make_interval(days => :days) LIMIT :batch) RETURNING id`,
    { now, days: RETENTION.loginAttemptDays },
  );
  const sessions = await deleteInBatches(
    `DELETE FROM user_sessions WHERE id IN (
       SELECT id FROM user_sessions
        WHERE greatest(expires_at, coalesce(absolute_expires_at, expires_at)) < CAST(:now AS timestamptz) - make_interval(days => :days)
        LIMIT :batch) RETURNING id`,
    { now, days: RETENTION.sessionDays },
  );
  return { otp, attempts, sessions };
}
