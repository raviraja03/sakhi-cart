-- Migration 0008: reviews, enquiries, support, CMS, notifications, audit logs, system settings

-- migrate:up

CREATE TABLE product_reviews (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id           uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  user_id              uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_item_id        uuid UNIQUE REFERENCES order_items(id) ON DELETE SET NULL,
  rating               smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title                text,
  body                 text,
  status               text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','PUBLISHED','REJECTED','HIDDEN')),
  is_verified_purchase boolean NOT NULL DEFAULT false,   -- set by the server from order_item_id, never by the client
  moderated_by         uuid REFERENCES users(id) ON DELETE SET NULL,
  moderated_at         timestamptz,
  seller_reply         text,
  seller_replied_at    timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, user_id)
);
CREATE INDEX product_reviews_product_status_idx ON product_reviews (product_id, status, created_at DESC);
CREATE INDEX product_reviews_status_idx ON product_reviews (status, created_at);
CREATE INDEX product_reviews_user_idx ON product_reviews (user_id);

CREATE TABLE enquiries (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_type       text NOT NULL CHECK (enquiry_type IN ('CORPORATE','BULK','CONTACT','SELLER_INTEREST')),
  name               text NOT NULL,
  company            text,
  email              text NOT NULL CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone              text CHECK (phone IS NULL OR phone ~ '^\+[1-9][0-9]{7,14}$'),
  product_interest   text,
  quantity           integer CHECK (quantity IS NULL OR quantity > 0),
  budget_range       text,
  required_by        date,
  delivery_location  text,
  customisation      text,
  message            text,
  status             text NOT NULL DEFAULT 'NEW' CHECK (status IN
                       ('NEW','IN_PROGRESS','QUOTED','WON','LOST','CLOSED','SPAM')),
  assigned_to        uuid REFERENCES users(id) ON DELETE SET NULL,
  internal_notes     text,
  consent_given      boolean NOT NULL DEFAULT false,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX enquiries_status_created_idx ON enquiries (status, created_at DESC);
CREATE INDEX enquiries_type_idx ON enquiries (enquiry_type, created_at DESC);
CREATE INDEX enquiries_assigned_idx ON enquiries (assigned_to) WHERE assigned_to IS NOT NULL;

CREATE SEQUENCE support_ticket_seq START 10001;

CREATE TABLE support_tickets (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number    text NOT NULL UNIQUE DEFAULT ('TKT' || nextval('support_ticket_seq')),
  user_id          uuid REFERENCES users(id) ON DELETE SET NULL,
  order_id         uuid REFERENCES orders(id) ON DELETE SET NULL,
  requester_name   text NOT NULL,
  requester_email  text,
  requester_phone  text,
  subject          text NOT NULL,
  category         text NOT NULL DEFAULT 'GENERAL' CHECK (category IN
                     ('GENERAL','ORDER','PAYMENT','SHIPPING','RETURN_REFUND','PRODUCT','SELLER','ACCOUNT')),
  priority         text NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW','NORMAL','HIGH','URGENT')),
  status           text NOT NULL DEFAULT 'OPEN' CHECK (status IN
                     ('OPEN','PENDING_CUSTOMER','PENDING_INTERNAL','RESOLVED','CLOSED')),
  assigned_to      uuid REFERENCES users(id) ON DELETE SET NULL,
  resolved_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT support_tickets_has_contact CHECK (user_id IS NOT NULL OR requester_email IS NOT NULL OR requester_phone IS NOT NULL)
);
CREATE INDEX support_tickets_user_idx ON support_tickets (user_id, created_at DESC);
CREATE INDEX support_tickets_queue_idx ON support_tickets (status, priority, created_at);
CREATE INDEX support_tickets_assigned_idx ON support_tickets (assigned_to, status) WHERE assigned_to IS NOT NULL;
CREATE INDEX support_tickets_order_idx ON support_tickets (order_id) WHERE order_id IS NOT NULL;

CREATE TABLE support_messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id       uuid NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  author_user_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  author_type     text NOT NULL CHECK (author_type IN ('CUSTOMER','AGENT','SYSTEM')),
  body            text NOT NULL CHECK (length(btrim(body)) > 0),
  is_internal     boolean NOT NULL DEFAULT false,     -- internal notes are never shown to the customer
  attachments     jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX support_messages_ticket_idx ON support_messages (ticket_id, created_at);

CREATE TABLE cms_pages (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug              text NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  locale            text NOT NULL DEFAULT 'en',
  page_type         text NOT NULL DEFAULT 'PAGE' CHECK (page_type IN ('PAGE','JOURNAL','LANDING')),
  title             text NOT NULL,
  summary           text,
  body              text NOT NULL DEFAULT '',          -- sanitised before storage (TRD 12)
  hero_image_key    text,
  status            text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','PUBLISHED','ARCHIVED')),
  seo_title         text,
  seo_description   text,
  published_at      timestamptz,
  author_id         uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by        uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (slug, locale),
  CONSTRAINT cms_pages_published_has_date CHECK (status <> 'PUBLISHED' OR published_at IS NOT NULL)
);
CREATE INDEX cms_pages_type_status_idx ON cms_pages (page_type, status, published_at DESC);

CREATE TABLE banners (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  placement         text NOT NULL CHECK (placement IN ('HOME_HERO','HOME_STRIP','CATEGORY','ANNOUNCEMENT')),
  title             text NOT NULL,
  subtitle          text,
  image_key         text,
  mobile_image_key  text,
  alt_text          text,
  link_url          text,
  sort_order        integer NOT NULL DEFAULT 0,
  starts_at         timestamptz,
  ends_at           timestamptz,
  is_active         boolean NOT NULL DEFAULT true,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT banners_valid_window CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX banners_placement_idx ON banners (placement, is_active, sort_order);

CREATE TABLE faqs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category      text NOT NULL,
  question      text NOT NULL,
  answer        text NOT NULL,
  locale        text NOT NULL DEFAULT 'en',
  sort_order    integer NOT NULL DEFAULT 0,
  is_published  boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX faqs_listing_idx ON faqs (locale, is_published, category, sort_order);

-- Legal / customer policies are versioned and need an explicit approval before they are published.
CREATE TABLE policy_versions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_key      text NOT NULL CHECK (policy_key ~ '^[a-z]+(-[a-z]+)*$'),   -- shipping, returns, privacy ...
  version         integer NOT NULL CHECK (version > 0),
  locale          text NOT NULL DEFAULT 'en',
  title           text NOT NULL,
  body            text NOT NULL,
  status          text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','PUBLISHED','RETIRED')),
  legally_approved boolean NOT NULL DEFAULT false,
  effective_from  timestamptz,
  approved_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (policy_key, locale, version),
  CONSTRAINT policy_versions_publish_requires_approval CHECK
    (status <> 'PUBLISHED' OR (legally_approved AND effective_from IS NOT NULL))
);
CREATE UNIQUE INDEX policy_versions_one_published ON policy_versions (policy_key, locale) WHERE status = 'PUBLISHED';

CREATE TABLE notification_templates (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code                 text NOT NULL CHECK (code ~ '^[a-z0-9_.]+$'),       -- order.confirmed
  channel              text NOT NULL CHECK (channel IN ('EMAIL','SMS','WHATSAPP','IN_APP')),
  locale               text NOT NULL DEFAULT 'en',
  subject              text,
  body                 text NOT NULL,
  provider_template_id text,                                               -- DLT / WhatsApp template reference
  is_active            boolean NOT NULL DEFAULT true,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (code, channel, locale)
);

CREATE TABLE notifications (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid REFERENCES users(id) ON DELETE CASCADE,
  channel        text NOT NULL CHECK (channel IN ('EMAIL','SMS','WHATSAPP','IN_APP')),
  template_code  text,
  recipient      text,                                  -- address or number for non-in-app channels
  subject        text,
  body           text NOT NULL,
  payload        jsonb NOT NULL DEFAULT '{}'::jsonb,
  entity_type    text,
  entity_id      uuid,
  status         text NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','SENT','DELIVERED','FAILED','CANCELLED')),
  attempts       integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error     text,
  scheduled_at   timestamptz NOT NULL DEFAULT now(),
  sent_at        timestamptz,
  read_at        timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notifications_has_target CHECK (user_id IS NOT NULL OR recipient IS NOT NULL)
);
CREATE INDEX notifications_dispatch_idx ON notifications (scheduled_at) WHERE status = 'QUEUED';
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);
CREATE INDEX notifications_entity_idx ON notifications (entity_type, entity_id);

-- Append-only record of privileged actions (TRD 12). actor_user_id is RESTRICT because users are soft-deleted.
CREATE TABLE audit_logs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id  uuid REFERENCES users(id) ON DELETE RESTRICT,
  actor_roles    text[] NOT NULL DEFAULT '{}',
  action         text NOT NULL,                         -- seller.approve, product.reject, settlement.mark_paid ...
  entity_type    text NOT NULL,
  entity_id      uuid,
  before_data    jsonb,
  after_data     jsonb,
  request_id     text,
  ip_address     inet,
  user_agent     text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_entity_idx ON audit_logs (entity_type, entity_id, created_at DESC);
CREATE INDEX audit_logs_actor_idx ON audit_logs (actor_user_id, created_at DESC);
CREATE INDEX audit_logs_action_idx ON audit_logs (action, created_at DESC);
CREATE INDEX audit_logs_created_idx ON audit_logs (created_at DESC);

CREATE TABLE system_settings (
  key          text PRIMARY KEY CHECK (key ~ '^[a-z0-9_.]+$'),
  value        jsonb NOT NULL,
  description  text,
  is_public    boolean NOT NULL DEFAULT false,         -- safe to expose to the storefront
  updated_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

SELECT sakhi_add_updated_at_trigger('product_reviews');
SELECT sakhi_add_updated_at_trigger('enquiries');
SELECT sakhi_add_updated_at_trigger('support_tickets');
SELECT sakhi_add_updated_at_trigger('cms_pages');
SELECT sakhi_add_updated_at_trigger('banners');
SELECT sakhi_add_updated_at_trigger('faqs');
SELECT sakhi_add_updated_at_trigger('policy_versions');
SELECT sakhi_add_updated_at_trigger('notification_templates');
SELECT sakhi_add_updated_at_trigger('notifications');
SELECT sakhi_add_updated_at_trigger('system_settings');
SELECT sakhi_make_append_only('audit_logs');

-- migrate:down

DROP TABLE IF EXISTS system_settings, audit_logs, notifications, notification_templates, policy_versions,
  faqs, banners, cms_pages, support_messages, support_tickets, enquiries, product_reviews CASCADE;
DROP SEQUENCE IF EXISTS support_ticket_seq;
