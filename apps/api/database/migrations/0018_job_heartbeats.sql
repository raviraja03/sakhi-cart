-- Migration 0018: background job heartbeats (Milestone 2, Phase 10: production readiness).
--
-- The background jobs (stock-hold expiry, payment sweep, seller ledger, notification sender, enquiry reminders,
-- housekeeping) run either inside the API process or in a separate worker process (src/worker.js). Each run records
-- one row per job: when it last started, finished and succeeded, and the last error. GET /health/jobs reads this table
-- and answers 503 when a job has stopped running or keeps failing, so an uptime monitor can alert on a dead worker
-- (a crashed worker otherwise fails silently: the website keeps working while payments, stock holds and e-mails stall).
-- One row per job, updated in place: this is a status board, not a log (the process log keeps the history).

-- migrate:up

CREATE TABLE job_heartbeats (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job               text NOT NULL UNIQUE CHECK (job ~ '^[a-z][a-z0-9-]*$'),
  interval_seconds  integer NOT NULL CHECK (interval_seconds > 0),
  instance          text NOT NULL,
  runs              bigint NOT NULL DEFAULT 0 CHECK (runs >= 0),
  failures          bigint NOT NULL DEFAULT 0 CHECK (failures >= 0),
  last_started_at   timestamptz,
  last_finished_at  timestamptz,
  last_success_at   timestamptz,
  last_error_at     timestamptz,
  last_error        text,
  last_duration_ms  integer CHECK (last_duration_ms >= 0),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
SELECT sakhi_add_updated_at_trigger('job_heartbeats');

-- migrate:down

DROP TABLE job_heartbeats;
