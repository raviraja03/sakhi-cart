-- Migration 0012: admin operations. Returns, refund decisions, corporate-enquiry notes and follow-ups, artisan stories
-- and homepage sections for the CMS, and indexes for the dashboard and reports.

-- migrate:up

-- ---- Returns ---------------------------------------------------------------------------------------------------------
-- A return is requested per order item. REQUESTED -> APPROVED -> RECEIVED -> REFUNDED, or REJECTED (reason required),
-- and CLOSED for a resolution without a refund. A refund for a return is a row in `refunds` linked here.
CREATE SEQUENCE return_number_seq START 100001;
CREATE TABLE return_requests (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  return_number   text NOT NULL UNIQUE DEFAULT ('RT' || nextval('return_number_seq')),
  order_id        uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  order_item_id   uuid NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
  seller_id       uuid NOT NULL REFERENCES sellers(id) ON DELETE RESTRICT,
  customer_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  quantity        integer NOT NULL CHECK (quantity > 0),
  reason_code     text NOT NULL CHECK (reason_code IN ('DAMAGED','WRONG_ITEM','NOT_AS_DESCRIBED','SIZE_OR_FIT','CHANGED_MIND','OTHER')),
  reason_text     text,
  status          text NOT NULL DEFAULT 'REQUESTED'
                    CHECK (status IN ('REQUESTED','APPROVED','REJECTED','RECEIVED','REFUNDED','CLOSED')),
  decision_note   text,
  decided_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at      timestamptz,
  received_at     timestamptz,
  closed_at       timestamptz,
  refund_id       uuid REFERENCES refunds(id) ON DELETE RESTRICT,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT return_requests_rejection_has_reason CHECK (status <> 'REJECTED' OR (decision_note IS NOT NULL AND length(btrim(decision_note)) > 0)),
  CONSTRAINT return_requests_refunded_has_refund CHECK (status <> 'REFUNDED' OR refund_id IS NOT NULL)
);
CREATE INDEX return_requests_status_idx ON return_requests (status, created_at DESC);
CREATE INDEX return_requests_order_idx ON return_requests (order_id);
CREATE INDEX return_requests_item_idx ON return_requests (order_item_id);
CREATE INDEX return_requests_seller_idx ON return_requests (seller_id, created_at DESC);
CREATE INDEX return_requests_customer_idx ON return_requests (customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX return_requests_decided_by_idx ON return_requests (decided_by) WHERE decided_by IS NOT NULL;
CREATE INDEX return_requests_refund_idx ON return_requests (refund_id) WHERE refund_id IS NOT NULL;
SELECT sakhi_add_updated_at_trigger('return_requests');

-- ---- Refund decisions ---------------------------------------------------------------------------------------------
-- No payment gateway is integrated yet: a refund is approved by finance and completed by recording the manual transfer
-- reference (provider_refund_id). REJECTED and FAILED need a reason.
ALTER TABLE refunds
  ADD COLUMN decision_note   text,
  ADD COLUMN decided_at      timestamptz,
  ADD COLUMN failure_reason  text;
ALTER TABLE refunds ADD CONSTRAINT refunds_rejection_has_reason CHECK (status <> 'REJECTED' OR (decision_note IS NOT NULL AND length(btrim(decision_note)) > 0));
ALTER TABLE refunds ADD CONSTRAINT refunds_completed_has_time CHECK (status <> 'COMPLETED' OR completed_at IS NOT NULL);
CREATE INDEX refunds_requested_by_idx ON refunds (requested_by) WHERE requested_by IS NOT NULL;
CREATE INDEX refunds_approved_by_idx ON refunds (approved_by) WHERE approved_by IS NOT NULL;
CREATE INDEX refunds_created_idx ON refunds (created_at DESC);

-- ---- Corporate enquiries ---------------------------------------------------------------------------------------------
ALTER TABLE enquiries
  ADD COLUMN follow_up_at       timestamptz,
  ADD COLUMN last_contacted_at  timestamptz;
CREATE INDEX enquiries_follow_up_idx ON enquiries (follow_up_at) WHERE follow_up_at IS NOT NULL AND status NOT IN ('WON','LOST','CLOSED','SPAM');

CREATE TABLE enquiry_notes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_id      uuid NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
  author_user_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  kind            text NOT NULL DEFAULT 'NOTE' CHECK (kind IN ('NOTE','STATUS','ASSIGNMENT','FOLLOW_UP','CONTACT')),
  body            text NOT NULL CHECK (length(btrim(body)) > 0),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX enquiry_notes_enquiry_idx ON enquiry_notes (enquiry_id, created_at DESC);
CREATE INDEX enquiry_notes_author_idx ON enquiry_notes (author_user_id) WHERE author_user_id IS NOT NULL;

-- ---- Support ------------------------------------------------------------------------------------------------------
ALTER TABLE support_tickets ADD COLUMN first_response_at timestamptz;
CREATE INDEX support_messages_author_idx ON support_messages (author_user_id) WHERE author_user_id IS NOT NULL;

-- ---- CMS -----------------------------------------------------------------------------------------------------------
-- Artisan stories are CMS pages of type STORY. Homepage sections switch the storefront's homepage blocks on and off,
-- order them and hold their titles.
ALTER TABLE cms_pages DROP CONSTRAINT cms_pages_page_type_check;
ALTER TABLE cms_pages ADD CONSTRAINT cms_pages_page_type_check CHECK (page_type IN ('PAGE','JOURNAL','LANDING','STORY'));
ALTER TABLE cms_pages ADD COLUMN seller_id uuid REFERENCES sellers(id) ON DELETE SET NULL; -- an artisan story may feature a seller
CREATE INDEX cms_pages_seller_idx ON cms_pages (seller_id) WHERE seller_id IS NOT NULL;
CREATE INDEX cms_pages_author_idx ON cms_pages (author_id) WHERE author_id IS NOT NULL;
CREATE INDEX cms_pages_updated_by_idx ON cms_pages (updated_by) WHERE updated_by IS NOT NULL;
CREATE INDEX policy_versions_approved_by_idx ON policy_versions (approved_by) WHERE approved_by IS NOT NULL;
CREATE INDEX policy_versions_key_idx ON policy_versions (policy_key, locale, version DESC);

CREATE TABLE homepage_sections (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  section_key  text NOT NULL UNIQUE CHECK (section_key ~ '^[a-z]+(_[a-z]+)*$'),
  title        text NOT NULL,
  subtitle     text,
  is_visible   boolean NOT NULL DEFAULT true,
  sort_order   integer NOT NULL DEFAULT 0,
  config       jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX homepage_sections_updated_by_idx ON homepage_sections (updated_by) WHERE updated_by IS NOT NULL;
SELECT sakhi_add_updated_at_trigger('homepage_sections');

-- ---- Dashboard and reports ------------------------------------------------------------------------------------------
CREATE INDEX orders_placed_idx ON orders (placed_at DESC) WHERE placed_at IS NOT NULL;
CREATE INDEX payments_captured_idx ON payments (captured_at DESC) WHERE captured_at IS NOT NULL;
CREATE INDEX users_created_idx ON users (created_at DESC);
CREATE INDEX audit_logs_entity_type_idx ON audit_logs (entity_type, created_at DESC);

-- migrate:down

DROP INDEX audit_logs_entity_type_idx;
DROP INDEX users_created_idx;
DROP INDEX payments_captured_idx;
DROP INDEX orders_placed_idx;

DROP TABLE homepage_sections;
DROP INDEX policy_versions_key_idx;
DROP INDEX policy_versions_approved_by_idx;
DROP INDEX cms_pages_updated_by_idx;
DROP INDEX cms_pages_author_idx;
DROP INDEX cms_pages_seller_idx;
ALTER TABLE cms_pages DROP COLUMN seller_id;
DELETE FROM cms_pages WHERE page_type = 'STORY';
ALTER TABLE cms_pages DROP CONSTRAINT cms_pages_page_type_check;
ALTER TABLE cms_pages ADD CONSTRAINT cms_pages_page_type_check CHECK (page_type IN ('PAGE','JOURNAL','LANDING'));

DROP INDEX support_messages_author_idx;
ALTER TABLE support_tickets DROP COLUMN first_response_at;

DROP TABLE enquiry_notes;
DROP INDEX enquiries_follow_up_idx;
ALTER TABLE enquiries DROP COLUMN last_contacted_at, DROP COLUMN follow_up_at;

DROP INDEX refunds_created_idx;
DROP INDEX refunds_approved_by_idx;
DROP INDEX refunds_requested_by_idx;
ALTER TABLE refunds DROP CONSTRAINT refunds_completed_has_time;
ALTER TABLE refunds DROP CONSTRAINT refunds_rejection_has_reason;
ALTER TABLE refunds DROP COLUMN failure_reason, DROP COLUMN decided_at, DROP COLUMN decision_note;

DROP TABLE return_requests;
DROP SEQUENCE return_number_seq;
