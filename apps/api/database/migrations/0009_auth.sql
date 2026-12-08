-- Migration 0009: authentication support (one-time codes, login-attempt tracking, session hardening)

-- migrate:up

-- One-time codes for mobile / e-mail OTP. Only an HMAC of the code is stored, never the code.
CREATE TABLE otp_codes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose       text NOT NULL CHECK (purpose IN ('REGISTER','LOGIN')),
  channel       text NOT NULL CHECK (channel IN ('SMS','EMAIL')),
  destination   text NOT NULL,                 -- normalised: lower-case e-mail or E.164 phone
  code_hmac     text NOT NULL,
  attempts      integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts  integer NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  expires_at    timestamptz NOT NULL,
  consumed_at   timestamptz,
  ip_address    inet,
  created_at    timestamptz NOT NULL DEFAULT now()
);
-- Send-rate checks look up recent codes per destination and per IP.
CREATE INDEX otp_codes_destination_idx ON otp_codes (destination, purpose, created_at DESC);
CREATE INDEX otp_codes_ip_idx ON otp_codes (ip_address, created_at DESC) WHERE ip_address IS NOT NULL;
CREATE INDEX otp_codes_expiry_idx ON otp_codes (expires_at);

-- Password-login attempts, keyed by a hash of the identifier so unknown accounts are throttled exactly like real ones
-- (an attacker cannot tell the two apart from the lock-out behaviour).
CREATE TABLE login_attempts (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identifier_hash   text NOT NULL,
  ip_address        inet,
  succeeded         boolean NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX login_attempts_identifier_idx ON login_attempts (identifier_hash, created_at DESC);
CREATE INDEX login_attempts_ip_idx ON login_attempts (ip_address, created_at DESC) WHERE ip_address IS NOT NULL;

ALTER TABLE users
  ADD COLUMN password_changed_at timestamptz;

-- Sessions carry the portal they were issued for, an absolute lifetime that rotation cannot extend,
-- and MFA state so MFA can be enforced later without a schema change.
ALTER TABLE user_sessions
  ADD COLUMN audience             text NOT NULL DEFAULT 'customer' CHECK (audience IN ('customer','seller','admin')),
  ADD COLUMN absolute_expires_at  timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  ADD COLUMN mfa_verified_at      timestamptz,
  ADD COLUMN last_used_at         timestamptz,
  ADD COLUMN revoked_reason       text CHECK (revoked_reason IS NULL OR revoked_reason IN
                                    ('LOGOUT','ROTATED','REUSE_DETECTED','LOGOUT_ALL','ADMIN','PASSWORD_CHANGED','USER_SUSPENDED','EXPIRED'));

-- migrate:down

ALTER TABLE user_sessions
  DROP COLUMN revoked_reason, DROP COLUMN last_used_at, DROP COLUMN mfa_verified_at,
  DROP COLUMN absolute_expires_at, DROP COLUMN audience;
ALTER TABLE users DROP COLUMN password_changed_at;
DROP TABLE IF EXISTS login_attempts, otp_codes CASCADE;
