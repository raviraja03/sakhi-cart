-- Migration 0019: trigram indexes for the admin searches (Milestone 2, Phase 10: production readiness).
--
-- The admin order and customer searches match substrings (ILIKE '%term%'), which a B-tree
-- index cannot serve. Trigram indexes (pg_trgm, created in 0011) can. Measured on 60,000 orders and 30,000 users with
-- scripts/perf-check.js; see docs/TESTING_REPORT.md section 7.

-- migrate:up
CREATE INDEX orders_number_trgm_idx ON orders USING gin (order_number gin_trgm_ops);
CREATE INDEX orders_guest_email_trgm_idx ON orders USING gin (guest_email gin_trgm_ops) WHERE guest_email IS NOT NULL;
CREATE INDEX users_full_name_trgm_idx ON users USING gin (full_name gin_trgm_ops);
CREATE INDEX users_email_trgm_idx ON users USING gin (email gin_trgm_ops) WHERE email IS NOT NULL;
CREATE INDEX users_phone_trgm_idx ON users USING gin (phone gin_trgm_ops) WHERE phone IS NOT NULL;

-- migrate:down
DROP INDEX IF EXISTS users_phone_trgm_idx;
DROP INDEX IF EXISTS users_email_trgm_idx;
DROP INDEX IF EXISTS users_full_name_trgm_idx;
DROP INDEX IF EXISTS orders_guest_email_trgm_idx;
DROP INDEX IF EXISTS orders_number_trgm_idx;
