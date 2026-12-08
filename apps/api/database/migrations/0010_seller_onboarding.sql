-- Migration 0010: seller and SHG onboarding (application lifecycle, categories, document review history)

-- migrate:up

-- UNDER_REVIEW: an administrator has picked the application up. SUSPENDED is not stored in this column: it is the account
-- `status` of an approved seller (docs/SELLER_ONBOARDING.md shows how the two combine into one application status).
ALTER TABLE sellers DROP CONSTRAINT sellers_verification_status_check;
ALTER TABLE sellers ADD CONSTRAINT sellers_verification_status_check
  CHECK (verification_status IN ('DRAFT','SUBMITTED','UNDER_REVIEW','MORE_INFO_REQUIRED','APPROVED','REJECTED'));

ALTER TABLE sellers
  ADD COLUMN contact_person        text,
  ADD COLUMN business_description  text,
  ADD COLUMN status_reason         text,          -- latest request-for-information / rejection / suspension reason, shown to the seller
  ADD COLUMN reviewed_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN reviewed_at           timestamptz,
  ADD COLUMN review_started_at     timestamptz;
CREATE INDEX sellers_reviewed_by_idx ON sellers (reviewed_by) WHERE reviewed_by IS NOT NULL;

-- Product categories the seller intends to sell in (validated against active categories by the service).
CREATE TABLE seller_categories (
  seller_id    uuid NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
  category_id  uuid NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (seller_id, category_id)
);
CREATE INDEX seller_categories_category_idx ON seller_categories (category_id);

-- Removing a document is a soft delete so review history stays intact; the file itself is removed from storage.
ALTER TABLE seller_documents
  ADD COLUMN deleted_at     timestamptz,
  ADD COLUMN detected_type  text;                 -- type found by inspecting the file's bytes, not the client's claim
CREATE INDEX seller_documents_live_idx ON seller_documents (seller_id, document_type) WHERE deleted_at IS NULL;

-- Verification history also records document reviews and internal notes. `visible_to_seller` separates what the applicant
-- may read (reasons, requests for information) from reviewers' internal notes.
ALTER TABLE seller_verification_events DROP CONSTRAINT seller_verification_events_to_status_check;
ALTER TABLE seller_verification_events
  ADD COLUMN kind               text NOT NULL DEFAULT 'STATUS' CHECK (kind IN ('STATUS','DOCUMENT','NOTE')),
  ADD COLUMN document_id        uuid REFERENCES seller_documents(id) ON DELETE RESTRICT,
  ADD COLUMN document_status    text CHECK (document_status IS NULL OR document_status IN ('PENDING','APPROVED','REJECTED')),
  ADD COLUMN visible_to_seller  boolean NOT NULL DEFAULT true,
  ALTER COLUMN to_status DROP NOT NULL;
ALTER TABLE seller_verification_events ADD CONSTRAINT seller_verification_events_to_status_check
  CHECK (to_status IS NULL OR to_status IN ('DRAFT','SUBMITTED','UNDER_REVIEW','MORE_INFO_REQUIRED','APPROVED','REJECTED','SUSPENDED'));
ALTER TABLE seller_verification_events ADD CONSTRAINT seller_verification_events_kind_fields
  CHECK ((kind = 'STATUS' AND to_status IS NOT NULL)
      OR (kind = 'DOCUMENT' AND document_id IS NOT NULL AND document_status IS NOT NULL)
      OR kind = 'NOTE');
CREATE INDEX seller_verification_events_document_idx ON seller_verification_events (document_id) WHERE document_id IS NOT NULL;

-- migrate:down

-- The history table rejects deletes by trigger; reverting the schema is the one legitimate reason to bypass it.
ALTER TABLE seller_verification_events DISABLE TRIGGER USER;
DELETE FROM seller_verification_events WHERE kind <> 'STATUS' OR to_status IN ('UNDER_REVIEW','SUSPENDED');
DROP INDEX seller_verification_events_document_idx;
ALTER TABLE seller_verification_events DROP CONSTRAINT seller_verification_events_kind_fields;
ALTER TABLE seller_verification_events DROP CONSTRAINT seller_verification_events_to_status_check;
ALTER TABLE seller_verification_events
  DROP COLUMN visible_to_seller, DROP COLUMN document_status, DROP COLUMN document_id, DROP COLUMN kind,
  ALTER COLUMN to_status SET NOT NULL;
ALTER TABLE seller_verification_events ADD CONSTRAINT seller_verification_events_to_status_check
  CHECK (to_status IN ('DRAFT','SUBMITTED','MORE_INFO_REQUIRED','APPROVED','REJECTED'));
ALTER TABLE seller_verification_events ENABLE TRIGGER USER;

DROP INDEX seller_documents_live_idx;
ALTER TABLE seller_documents DROP COLUMN detected_type, DROP COLUMN deleted_at;
DROP TABLE seller_categories;

UPDATE sellers SET verification_status = 'SUBMITTED' WHERE verification_status = 'UNDER_REVIEW';
DROP INDEX sellers_reviewed_by_idx;
ALTER TABLE sellers
  DROP COLUMN review_started_at, DROP COLUMN reviewed_at, DROP COLUMN reviewed_by,
  DROP COLUMN status_reason, DROP COLUMN business_description, DROP COLUMN contact_person;
ALTER TABLE sellers DROP CONSTRAINT sellers_verification_status_check;
ALTER TABLE sellers ADD CONSTRAINT sellers_verification_status_check
  CHECK (verification_status IN ('DRAFT','SUBMITTED','MORE_INFO_REQUIRED','APPROVED','REJECTED'));
