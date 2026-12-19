-- Migration 0020: index the session-rotation link (Milestone 2, Phase 10: production readiness).
--
-- user_sessions.replaced_by references user_sessions(id) ON DELETE SET NULL. Deleting a session makes PostgreSQL look
-- for sessions that point at it; without an index that is a full scan of the table for every deleted row, and the
-- housekeeping job (src/jobs/retention.js) deletes expired sessions in batches of 5,000.
-- The other unindexed foreign keys found in the review are "who did this" columns (approved_by, created_by, ...) on
-- users, which are never deleted, so they are left as they are (docs/TESTING_REPORT.md section 7).

-- migrate:up
CREATE INDEX user_sessions_replaced_by_idx ON user_sessions (replaced_by) WHERE replaced_by IS NOT NULL;

-- migrate:down
DROP INDEX IF EXISTS user_sessions_replaced_by_idx;
