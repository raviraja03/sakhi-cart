-- Migration 0002: regions, crafts, sellers, seller users, documents, verification history, bank accounts

-- migrate:up

CREATE TABLE regions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name         text NOT NULL,
  slug         text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description  text,
  is_active    boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE crafts (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name               text NOT NULL,
  slug               text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description        text,
  primary_region_id  uuid REFERENCES regions(id) ON DELETE SET NULL,
  is_active          boolean NOT NULL DEFAULT true,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX crafts_region_idx ON crafts (primary_region_id);

CREATE TABLE sellers (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name         text NOT NULL,
  legal_name           text,
  slug                 text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  seller_type          text NOT NULL
                         CHECK (seller_type IN ('SHG','ARTISAN','HOME_ENTREPRENEUR','COOPERATIVE','OTHER')),
  contact_email        text,
  contact_phone        text CHECK (contact_phone IS NULL OR contact_phone ~ '^\+[1-9][0-9]{7,14}$'),
  short_bio            text,
  story                text,
  logo_key             text,
  cover_key            text,
  region_id            uuid REFERENCES regions(id) ON DELETE SET NULL,
  address_line1        text,
  address_line2        text,
  city                 text,
  district             text,
  state                text,
  pincode              text CHECK (pincode IS NULL OR pincode ~ '^[1-9][0-9]{5}$'),
  member_count         integer CHECK (member_count IS NULL OR member_count > 0),
  gstin                text CHECK (gstin IS NULL OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  verification_status  text NOT NULL DEFAULT 'DRAFT'
                         CHECK (verification_status IN ('DRAFT','SUBMITTED','MORE_INFO_REQUIRED','APPROVED','REJECTED')),
  status               text NOT NULL DEFAULT 'PENDING'
                         CHECK (status IN ('PENDING','ACTIVE','SUSPENDED','CLOSED')),
  submitted_at         timestamptz,
  approved_at          timestamptz,
  approved_by          uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  -- A seller can only be ACTIVE once verification is approved.
  CONSTRAINT sellers_active_requires_approval CHECK (status <> 'ACTIVE' OR verification_status = 'APPROVED')
);
CREATE INDEX sellers_status_idx ON sellers (status, verification_status);
CREATE INDEX sellers_region_idx ON sellers (region_id);
CREATE INDEX sellers_type_idx ON sellers (seller_type);

CREATE TABLE seller_users (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id    uuid NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role         text NOT NULL CHECK (role IN ('OWNER','STAFF')),
  permissions  text[] NOT NULL DEFAULT '{}',          -- explicit grants for STAFF; owners imply all
  is_active    boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (seller_id, user_id)
);
CREATE INDEX seller_users_user_idx ON seller_users (user_id);
-- Exactly one active owner per seller.
CREATE UNIQUE INDEX seller_users_one_owner ON seller_users (seller_id) WHERE role = 'OWNER' AND is_active;

-- Verification documents live in PRIVATE object storage; only the object key is stored here.
CREATE TABLE seller_documents (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id         uuid NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
  document_type     text NOT NULL CHECK (document_type IN
                      ('IDENTITY_PROOF','ADDRESS_PROOF','GROUP_REGISTRATION','BANK_PROOF','GST_CERTIFICATE',
                       'PAN','ODOP_CERTIFICATE','GI_CERTIFICATE','SHG_CERTIFICATE','OTHER')),
  object_key        text NOT NULL UNIQUE,
  original_filename text NOT NULL,
  mime_type         text NOT NULL,
  size_bytes        integer NOT NULL CHECK (size_bytes > 0),
  checksum_sha256   text CHECK (checksum_sha256 IS NULL OR checksum_sha256 ~ '^[0-9a-f]{64}$'),
  review_status     text NOT NULL DEFAULT 'PENDING' CHECK (review_status IN ('PENDING','APPROVED','REJECTED')),
  review_note       text,
  uploaded_by       uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by       uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at       timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT seller_documents_review_complete CHECK
    (review_status = 'PENDING' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);
CREATE INDEX seller_documents_seller_idx ON seller_documents (seller_id, document_type);
CREATE INDEX seller_documents_review_idx ON seller_documents (review_status);

-- Append-only review history. Kept even if the seller later changes status.
CREATE TABLE seller_verification_events (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id      uuid NOT NULL REFERENCES sellers(id) ON DELETE RESTRICT,
  from_status    text,
  to_status      text NOT NULL CHECK (to_status IN ('DRAFT','SUBMITTED','MORE_INFO_REQUIRED','APPROVED','REJECTED')),
  note           text,
  actor_user_id  uuid REFERENCES users(id) ON DELETE RESTRICT,   -- append-only table: users are soft-deleted, never removed
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX seller_verification_events_seller_idx ON seller_verification_events (seller_id, created_at);

CREATE TABLE seller_bank_accounts (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id                 uuid NOT NULL REFERENCES sellers(id) ON DELETE RESTRICT,
  account_holder_name       text NOT NULL,
  bank_name                 text NOT NULL,
  ifsc                      text NOT NULL CHECK (ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  account_number_encrypted  text NOT NULL,     -- application-level encryption; never plaintext
  account_last4             char(4) NOT NULL CHECK (account_last4 ~ '^[0-9]{4}$'),
  is_primary                boolean NOT NULL DEFAULT false,
  verification_status       text NOT NULL DEFAULT 'UNVERIFIED'
                              CHECK (verification_status IN ('UNVERIFIED','PENDING','VERIFIED','REJECTED')),
  verified_at               timestamptz,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX seller_bank_accounts_seller_idx ON seller_bank_accounts (seller_id);
CREATE UNIQUE INDEX seller_bank_accounts_one_primary ON seller_bank_accounts (seller_id) WHERE is_primary;

SELECT sakhi_add_updated_at_trigger('regions');
SELECT sakhi_add_updated_at_trigger('crafts');
SELECT sakhi_add_updated_at_trigger('sellers');
SELECT sakhi_add_updated_at_trigger('seller_users');
SELECT sakhi_add_updated_at_trigger('seller_documents');
SELECT sakhi_add_updated_at_trigger('seller_bank_accounts');
SELECT sakhi_make_append_only('seller_verification_events');

-- migrate:down

DROP TABLE IF EXISTS seller_bank_accounts, seller_verification_events, seller_documents, seller_users,
  sellers, crafts, regions CASCADE;
