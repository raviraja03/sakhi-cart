-- Migration 0017: content and customer communication (Milestone 2, Phase 9).
--
-- Notifications are an outbox. A business change (an order confirmed, a shipment dispatched, a settlement paid) writes
-- one `notifications` row per recipient and channel inside its own transaction, so a message exists only if the change
-- committed. A background worker sends QUEUED rows through the channel's provider (e-mail, SMS, WhatsApp) and retries
-- failures with back-off. Every attempt is kept (notification_attempts, append-only). A row that cannot be sent at all
-- (no consent, no approved template, no address) is written as SKIPPED with the reason, so the log explains every
-- event.
--
--   notification_events     the events the platform emits, with the channels the business has switched on for each
--   notification_templates  versioned wording per event, channel and language. A new version is a DRAFT, goes for
--                           approval, and is APPROVED by someone other than its author; only the approved version is sent.
--                           Approved wording never changes: the next version replaces it (the old one is RETIRED).
--   communication_consents  each person's current choice per channel; consent_events keeps every change (append-only)
--
-- Corporate enquiries gain quotations (versioned, one open at a time) and follow-up reminders. Support tickets gain
-- attachments (private files, served only after an authorisation check). The CMS gains brand stories.

-- migrate:up

-- ---- Notification events ------------------------------------------------------------------------------------------
CREATE TABLE notification_events (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code              text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9_]+(\.[a-z0-9_]+)+$'),
  name              text NOT NULL,
  description       text,
  audience          text NOT NULL CHECK (audience IN ('CUSTOMER','SELLER','STAFF','CONTACT')),
  -- Essential messages (sign-in codes, order, payment, cancellation and refund confirmations, payouts) go to e-mail and SMS
  -- even when the person has opted out of updates on that channel. WhatsApp always needs an opt-in.
  essential         boolean NOT NULL DEFAULT false,
  allowed_channels  text[] NOT NULL CHECK (allowed_channels <@ ARRAY['EMAIL','SMS','WHATSAPP','IN_APP']::text[] AND cardinality(allowed_channels) > 0),
  channels          text[] NOT NULL DEFAULT '{}',
  is_enabled        boolean NOT NULL DEFAULT true,
  updated_by        uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notification_events_channels_allowed CHECK (channels <@ allowed_channels)
);
SELECT sakhi_add_updated_at_trigger('notification_events');

-- ---- Templates: versions and approval ----------------------------------------------------------------------------------
-- No template has been sent yet (no provider existed), so existing rows become version 1 drafts.
ALTER TABLE notification_templates DROP CONSTRAINT notification_templates_code_channel_locale_key;
ALTER TABLE notification_templates
  ADD COLUMN version               integer NOT NULL DEFAULT 1 CHECK (version > 0),
  ADD COLUMN status                text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','PENDING_APPROVAL','APPROVED','REJECTED','RETIRED')),
  ADD COLUMN created_by            uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN submitted_at          timestamptz,
  ADD COLUMN approved_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN approved_at           timestamptz,
  ADD COLUMN review_note           text,
  ADD COLUMN retired_at            timestamptz;
UPDATE notification_templates SET is_active = false;
ALTER TABLE notification_templates DROP COLUMN is_active;
ALTER TABLE notification_templates ADD CONSTRAINT notification_templates_event_fk FOREIGN KEY (code) REFERENCES notification_events(code) ON UPDATE CASCADE ON DELETE RESTRICT NOT VALID;
ALTER TABLE notification_templates ADD CONSTRAINT notification_templates_email_subject CHECK (channel <> 'EMAIL' OR (subject IS NOT NULL AND length(btrim(subject)) > 0));
ALTER TABLE notification_templates ADD CONSTRAINT notification_templates_body_present CHECK (length(btrim(body)) > 0);
-- The author cannot approve their own wording (a seeded template has no author and is approved by the system).
ALTER TABLE notification_templates ADD CONSTRAINT notification_templates_four_eyes CHECK (status NOT IN ('APPROVED','RETIRED') OR approved_by IS NULL OR created_by IS NULL OR approved_by <> created_by);
ALTER TABLE notification_templates ADD CONSTRAINT notification_templates_approved_has_time CHECK (status NOT IN ('APPROVED','RETIRED') OR approved_at IS NOT NULL);
ALTER TABLE notification_templates ADD CONSTRAINT notification_templates_rejection_has_reason CHECK (status <> 'REJECTED' OR (review_note IS NOT NULL AND length(btrim(review_note)) > 0));
CREATE UNIQUE INDEX notification_templates_version_key ON notification_templates (code, channel, locale, version);
CREATE UNIQUE INDEX notification_templates_one_approved ON notification_templates (code, channel, locale) WHERE status = 'APPROVED';
CREATE UNIQUE INDEX notification_templates_one_open ON notification_templates (code, channel, locale) WHERE status IN ('DRAFT','PENDING_APPROVAL');

-- Wording is fixed once submitted; decided versions are kept as history.
CREATE FUNCTION sakhi_notification_template_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('APPROVED','RETIRED') THEN
      RAISE EXCEPTION 'template % has been approved and is kept as history; it cannot be deleted', OLD.id USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status <> 'DRAFT' AND (NEW.subject IS DISTINCT FROM OLD.subject OR NEW.body IS DISTINCT FROM OLD.body
      OR NEW.provider_template_id IS DISTINCT FROM OLD.provider_template_id OR NEW.code IS DISTINCT FROM OLD.code
      OR NEW.channel IS DISTINCT FROM OLD.channel OR NEW.locale IS DISTINCT FROM OLD.locale OR NEW.version IS DISTINCT FROM OLD.version) THEN
    RAISE EXCEPTION 'template wording is fixed once submitted for approval; start a new version instead' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'DRAFT' AND NEW.status IN ('PENDING_APPROVAL','APPROVED'))
    OR (OLD.status = 'PENDING_APPROVAL' AND NEW.status IN ('APPROVED','REJECTED','DRAFT'))
    OR (OLD.status = 'APPROVED' AND NEW.status = 'RETIRED')) THEN
    RAISE EXCEPTION 'a template cannot go from % to %', OLD.status, NEW.status USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.status IN ('APPROVED','RETIRED') AND (NEW.approved_by IS DISTINCT FROM OLD.approved_by OR NEW.approved_at IS DISTINCT FROM OLD.approved_at) THEN
    RAISE EXCEPTION 'a recorded approval cannot be changed' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_notification_templates_guard BEFORE UPDATE OR DELETE ON notification_templates
  FOR EACH ROW EXECUTE FUNCTION sakhi_notification_template_guard();

-- ---- Notification log ----------------------------------------------------------------------------------------------
ALTER TABLE notifications DROP CONSTRAINT notifications_status_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_status_check CHECK (status IN ('QUEUED','SENDING','SENT','DELIVERED','FAILED','CANCELLED','SKIPPED'));
ALTER TABLE notifications
  ADD COLUMN event_code           text,
  ADD COLUMN template_id          uuid REFERENCES notification_templates(id) ON DELETE RESTRICT,
  ADD COLUMN locale               text NOT NULL DEFAULT 'en',
  ADD COLUMN provider             text,
  ADD COLUMN provider_message_id  text,
  ADD COLUMN dedupe_key           text,
  ADD COLUMN max_attempts         integer NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 20),
  ADD COLUMN skip_reason          text,
  ADD COLUMN claimed_at           timestamptz,
  ADD COLUMN failed_at            timestamptz,
  ADD COLUMN cancelled_by         uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE notifications ADD CONSTRAINT notifications_skipped_has_reason CHECK (status <> 'SKIPPED' OR skip_reason IS NOT NULL);
ALTER TABLE notifications ADD CONSTRAINT notifications_sent_has_time CHECK (status NOT IN ('SENT','DELIVERED') OR sent_at IS NOT NULL);
ALTER TABLE notifications ADD CONSTRAINT notifications_attempts_bounded CHECK (attempts <= max_attempts);
-- The same event never produces the same message twice (a retried request, a webhook delivered twice).
CREATE UNIQUE INDEX notifications_dedupe_key ON notifications (dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX notifications_template_idx ON notifications (template_id) WHERE template_id IS NOT NULL;
CREATE INDEX notifications_event_idx ON notifications (event_code, created_at DESC);
CREATE INDEX notifications_status_idx ON notifications (status, created_at DESC);
CREATE INDEX notifications_claimed_idx ON notifications (claimed_at) WHERE status = 'SENDING';
CREATE INDEX notifications_inbox_idx ON notifications (user_id, created_at DESC) WHERE channel = 'IN_APP';

CREATE TABLE notification_attempts (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id      uuid NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  attempt              integer NOT NULL CHECK (attempt > 0),
  provider             text NOT NULL,
  outcome              text NOT NULL CHECK (outcome IN ('SENT','RETRY','FAILED')),
  provider_message_id  text,
  error                text,
  duration_ms          integer CHECK (duration_ms IS NULL OR duration_ms >= 0),
  created_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (notification_id, attempt)
);
SELECT sakhi_make_append_only('notification_attempts');

-- ---- Consent -------------------------------------------------------------------------------------------------------
CREATE TABLE communication_consents (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel      text NOT NULL CHECK (channel IN ('EMAIL','SMS','WHATSAPP')),
  status       text NOT NULL CHECK (status IN ('GRANTED','WITHDRAWN')),
  source       text NOT NULL CHECK (source IN ('SIGN_UP','ACCOUNT_SETTINGS','CHECKOUT','SUPPORT','MIGRATION','STAFF')),
  recorded_at  timestamptz NOT NULL DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, channel)
);
SELECT sakhi_add_updated_at_trigger('communication_consents');

CREATE TABLE consent_events (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel        text NOT NULL CHECK (channel IN ('EMAIL','SMS','WHATSAPP')),
  status         text NOT NULL CHECK (status IN ('GRANTED','WITHDRAWN')),
  source         text NOT NULL,
  actor_user_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  ip_address     inet,
  user_agent     text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX consent_events_user_idx ON consent_events (user_id, created_at DESC);
SELECT sakhi_make_append_only('consent_events');

-- WhatsApp opt-ins recorded on customer profiles before this phase.
INSERT INTO communication_consents (user_id, channel, status, source, recorded_at)
  SELECT user_id, 'WHATSAPP', 'GRANTED', 'MIGRATION', coalesce(consent_updated_at, now()) FROM customer_profiles WHERE whatsapp_consent;
INSERT INTO consent_events (user_id, channel, status, source, created_at)
  SELECT user_id, 'WHATSAPP', 'GRANTED', 'MIGRATION', coalesce(consent_updated_at, now()) FROM customer_profiles WHERE whatsapp_consent;

-- ---- Corporate enquiries: quotations and reminders --------------------------------------------------------------------
CREATE SEQUENCE enquiry_quotation_seq START 5001;
CREATE TABLE enquiry_quotations (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quotation_number  text NOT NULL UNIQUE DEFAULT ('QT' || nextval('enquiry_quotation_seq')),
  enquiry_id        uuid NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
  version           integer NOT NULL CHECK (version > 0),
  status            text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','SENT','ACCEPTED','DECLINED','EXPIRED','WITHDRAWN')),
  amount_minor      bigint NOT NULL CHECK (amount_minor > 0),
  valid_until       date NOT NULL,
  summary           text NOT NULL CHECK (length(btrim(summary)) > 0),
  terms             text,
  decision_note     text,
  created_by        uuid REFERENCES users(id) ON DELETE SET NULL,
  sent_at           timestamptz,
  decided_at        timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (enquiry_id, version),
  CONSTRAINT enquiry_quotations_sent_has_time CHECK (status = 'DRAFT' OR status = 'WITHDRAWN' OR sent_at IS NOT NULL),
  CONSTRAINT enquiry_quotations_decided_has_time CHECK (status NOT IN ('ACCEPTED','DECLINED') OR decided_at IS NOT NULL)
);
CREATE UNIQUE INDEX enquiry_quotations_one_open ON enquiry_quotations (enquiry_id) WHERE status IN ('DRAFT','SENT');
CREATE INDEX enquiry_quotations_status_idx ON enquiry_quotations (status, valid_until);
SELECT sakhi_add_updated_at_trigger('enquiry_quotations');

ALTER TABLE enquiries ADD COLUMN follow_up_reminded_at timestamptz;
ALTER TABLE enquiry_notes DROP CONSTRAINT enquiry_notes_kind_check;
ALTER TABLE enquiry_notes ADD CONSTRAINT enquiry_notes_kind_check CHECK (kind IN ('NOTE','STATUS','ASSIGNMENT','FOLLOW_UP','CONTACT','QUOTATION','REMINDER'));

-- ---- Support attachments --------------------------------------------------------------------------------------------
CREATE TABLE support_attachments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id     uuid NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  message_id    uuid NOT NULL REFERENCES support_messages(id) ON DELETE CASCADE,
  storage_key   text NOT NULL UNIQUE,
  file_name     text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 200),
  content_type  text NOT NULL CHECK (content_type IN ('application/pdf','image/jpeg','image/png','image/webp')),
  size_bytes    integer NOT NULL CHECK (size_bytes > 0),
  uploaded_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX support_attachments_ticket_idx ON support_attachments (ticket_id);
CREATE INDEX support_attachments_message_idx ON support_attachments (message_id);
ALTER TABLE support_messages DROP COLUMN attachments;

-- ---- CMS: brand stories --------------------------------------------------------------------------------------------
ALTER TABLE cms_pages DROP CONSTRAINT cms_pages_page_type_check;
ALTER TABLE cms_pages ADD CONSTRAINT cms_pages_page_type_check CHECK (page_type IN ('PAGE','JOURNAL','LANDING','STORY','BRAND_STORY'));

-- migrate:down

ALTER TABLE cms_pages DROP CONSTRAINT cms_pages_page_type_check;
DELETE FROM cms_pages WHERE page_type = 'BRAND_STORY';
ALTER TABLE cms_pages ADD CONSTRAINT cms_pages_page_type_check CHECK (page_type IN ('PAGE','JOURNAL','LANDING','STORY'));

ALTER TABLE support_messages ADD COLUMN attachments jsonb NOT NULL DEFAULT '[]'::jsonb;
DROP TABLE support_attachments;

ALTER TABLE enquiry_notes DROP CONSTRAINT enquiry_notes_kind_check;
DELETE FROM enquiry_notes WHERE kind IN ('QUOTATION','REMINDER');
ALTER TABLE enquiry_notes ADD CONSTRAINT enquiry_notes_kind_check CHECK (kind IN ('NOTE','STATUS','ASSIGNMENT','FOLLOW_UP','CONTACT'));
ALTER TABLE enquiries DROP COLUMN follow_up_reminded_at;
DROP TABLE enquiry_quotations;
DROP SEQUENCE enquiry_quotation_seq;

DROP TABLE consent_events;
DROP TABLE communication_consents;

DROP TABLE notification_attempts;
DROP INDEX notifications_inbox_idx;
DROP INDEX notifications_claimed_idx;
DROP INDEX notifications_status_idx;
DROP INDEX notifications_event_idx;
DROP INDEX notifications_template_idx;
DROP INDEX notifications_dedupe_key;
ALTER TABLE notifications DROP CONSTRAINT notifications_attempts_bounded;
ALTER TABLE notifications DROP CONSTRAINT notifications_sent_has_time;
ALTER TABLE notifications DROP CONSTRAINT notifications_skipped_has_reason;
ALTER TABLE notifications DROP COLUMN cancelled_by, DROP COLUMN failed_at, DROP COLUMN claimed_at, DROP COLUMN skip_reason, DROP COLUMN max_attempts,
  DROP COLUMN dedupe_key, DROP COLUMN provider_message_id, DROP COLUMN provider, DROP COLUMN locale, DROP COLUMN template_id, DROP COLUMN event_code;
UPDATE notifications SET status = 'CANCELLED' WHERE status IN ('SENDING','SKIPPED');
ALTER TABLE notifications DROP CONSTRAINT notifications_status_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_status_check CHECK (status IN ('QUEUED','SENT','DELIVERED','FAILED','CANCELLED'));

DROP TRIGGER trg_notification_templates_guard ON notification_templates;
DROP FUNCTION sakhi_notification_template_guard();
DROP INDEX notification_templates_one_open;
DROP INDEX notification_templates_one_approved;
DROP INDEX notification_templates_version_key;
ALTER TABLE notification_templates DROP CONSTRAINT notification_templates_rejection_has_reason;
ALTER TABLE notification_templates DROP CONSTRAINT notification_templates_approved_has_time;
ALTER TABLE notification_templates DROP CONSTRAINT notification_templates_four_eyes;
ALTER TABLE notification_templates DROP CONSTRAINT notification_templates_body_present;
ALTER TABLE notification_templates DROP CONSTRAINT notification_templates_email_subject;
ALTER TABLE notification_templates DROP CONSTRAINT notification_templates_event_fk;
DELETE FROM notification_templates WHERE version > 1;
ALTER TABLE notification_templates ADD COLUMN is_active boolean NOT NULL DEFAULT true;
UPDATE notification_templates SET is_active = (status = 'APPROVED');
ALTER TABLE notification_templates DROP COLUMN retired_at, DROP COLUMN review_note, DROP COLUMN approved_at, DROP COLUMN approved_by,
  DROP COLUMN submitted_at, DROP COLUMN created_by, DROP COLUMN status, DROP COLUMN version;
ALTER TABLE notification_templates ADD CONSTRAINT notification_templates_code_channel_locale_key UNIQUE (code, channel, locale);

DROP TABLE notification_events;
