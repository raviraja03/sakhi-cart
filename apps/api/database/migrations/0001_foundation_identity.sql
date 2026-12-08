-- Migration 0001: shared helpers, identity (users, roles, permissions, sessions, addresses, customer profiles)
-- Conventions (see docs/DATABASE_DESIGN.md):
--   * UUID primary keys (gen_random_uuid(), built in since PostgreSQL 13)
--   * timestamptz everywhere, stored in UTC; money as integer paise in *_minor columns
--   * status columns are text with CHECK constraints (easy to evolve with a migration, unlike enum types)

-- migrate:up

-- Keeps updated_at correct even for writes that bypass the ORM (SQL scripts, other services).
CREATE OR REPLACE FUNCTION sakhi_set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Ledger and history tables are append-only: corrections are new rows, never edits.
CREATE OR REPLACE FUNCTION sakhi_forbid_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only; % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION sakhi_add_updated_at_trigger(tbl regclass) RETURNS void AS $$
BEGIN
  EXECUTE format(
    'CREATE TRIGGER %I BEFORE UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION sakhi_set_updated_at()',
    'trg_' || replace(tbl::text, '"', '') || '_updated_at', tbl);
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION sakhi_make_append_only(tbl regclass) RETURNS void AS $$
BEGIN
  EXECUTE format(
    'CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION sakhi_forbid_mutation()',
    'trg_' || replace(tbl::text, '"', '') || '_append_only', tbl);
END;
$$ LANGUAGE plpgsql;

CREATE TABLE users (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name          text NOT NULL CHECK (length(btrim(full_name)) > 0),
  email              text,
  email_verified_at  timestamptz,
  phone              text,                       -- E.164, e.g. +919876543210
  phone_verified_at  timestamptz,
  password_hash      text,                       -- bcrypt; NULL for OTP-only accounts
  status             text NOT NULL DEFAULT 'ACTIVE'
                       CHECK (status IN ('PENDING','ACTIVE','SUSPENDED','DELETED')),
  mfa_enabled        boolean NOT NULL DEFAULT false,
  preferred_locale   text NOT NULL DEFAULT 'en',
  last_login_at      timestamptz,
  deleted_at         timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_contact_present CHECK (email IS NOT NULL OR phone IS NOT NULL),
  CONSTRAINT users_email_format CHECK (email IS NULL OR email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  CONSTRAINT users_phone_format CHECK (phone IS NULL OR phone ~ '^\+[1-9][0-9]{7,14}$')
);
CREATE UNIQUE INDEX users_email_unique ON users (lower(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX users_phone_unique ON users (phone) WHERE phone IS NOT NULL;
CREATE INDEX users_status_idx ON users (status);

CREATE TABLE roles (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code         text NOT NULL UNIQUE CHECK (code ~ '^[A-Z][A-Z_]*$'),
  name         text NOT NULL,
  description  text,
  scope        text NOT NULL CHECK (scope IN ('PLATFORM','SELLER','CUSTOMER')),
  is_system    boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE permissions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code         text NOT NULL UNIQUE CHECK (code ~ '^[a-z_]+\.[a-z_]+$'),   -- e.g. products.approve
  module       text NOT NULL,
  description  text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE role_permissions (
  role_id        uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id  uuid NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role_id, permission_id)
);
CREATE INDEX role_permissions_permission_idx ON role_permissions (permission_id);

CREATE TABLE user_roles (
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id     uuid NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  granted_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_id)
);
CREATE INDEX user_roles_role_idx ON user_roles (role_id);

-- Refresh-token sessions. Only a hash of the token is stored; family_id supports rotation and reuse detection.
CREATE TABLE user_sessions (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id           uuid NOT NULL DEFAULT gen_random_uuid(),
  refresh_token_hash  text NOT NULL UNIQUE,
  user_agent          text,
  ip_address          inet,
  expires_at          timestamptz NOT NULL,
  revoked_at          timestamptz,
  replaced_by         uuid REFERENCES user_sessions(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX user_sessions_user_idx ON user_sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX user_sessions_family_idx ON user_sessions (family_id);
CREATE INDEX user_sessions_expiry_idx ON user_sessions (expires_at);

CREATE TABLE addresses (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label             text,
  full_name         text NOT NULL,
  phone             text NOT NULL CHECK (phone ~ '^\+[1-9][0-9]{7,14}$'),
  line1             text NOT NULL,
  line2             text,
  landmark          text,
  city              text NOT NULL,
  state             text NOT NULL,
  pincode           text NOT NULL CHECK (pincode ~ '^[1-9][0-9]{5}$'),
  country_code      char(2) NOT NULL DEFAULT 'IN',
  is_default        boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX addresses_user_idx ON addresses (user_id);
CREATE UNIQUE INDEX addresses_one_default_per_user ON addresses (user_id) WHERE is_default;

-- Customer-specific profile data, one row per customer user.
CREATE TABLE customer_profiles (
  user_id             uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  date_of_birth       date,
  gender              text CHECK (gender IN ('FEMALE','MALE','OTHER','UNDISCLOSED')),
  marketing_consent   boolean NOT NULL DEFAULT false,
  whatsapp_consent    boolean NOT NULL DEFAULT false,
  consent_updated_at  timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

SELECT sakhi_add_updated_at_trigger('users');
SELECT sakhi_add_updated_at_trigger('roles');
SELECT sakhi_add_updated_at_trigger('user_sessions');
SELECT sakhi_add_updated_at_trigger('addresses');
SELECT sakhi_add_updated_at_trigger('customer_profiles');

-- migrate:down

DROP TABLE IF EXISTS customer_profiles, addresses, user_sessions, user_roles, role_permissions, permissions, roles, users CASCADE;
DROP FUNCTION IF EXISTS sakhi_make_append_only(regclass);
DROP FUNCTION IF EXISTS sakhi_add_updated_at_trigger(regclass);
DROP FUNCTION IF EXISTS sakhi_forbid_mutation();
DROP FUNCTION IF EXISTS sakhi_set_updated_at();
