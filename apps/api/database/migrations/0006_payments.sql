-- Migration 0006: payments, refunds, webhook events, idempotency keys
-- Rule from TRD 9.3: a client redirect alone never marks an order paid; only a verified webhook or provider query does.

-- migrate:up

CREATE TABLE payments (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id              uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  provider              text NOT NULL,                 -- e.g. RAZORPAY, COD (gateway not yet selected)
  method                text CHECK (method IN ('UPI','CARD','NETBANKING','WALLET','COD','OTHER')),
  provider_order_id     text,
  provider_payment_id   text,
  amount_minor          integer NOT NULL CHECK (amount_minor > 0),
  currency              char(3) NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  status                text NOT NULL DEFAULT 'CREATED' CHECK (status IN
                          ('CREATED','PENDING','AUTHORIZED','CAPTURED','FAILED','CANCELLED','EXPIRED')),
  failure_code          text,
  failure_reason        text,
  idempotency_key       text UNIQUE,
  captured_at           timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payments_captured_has_timestamp CHECK (status <> 'CAPTURED' OR captured_at IS NOT NULL)
);
CREATE INDEX payments_order_idx ON payments (order_id);
CREATE INDEX payments_status_created_idx ON payments (status, created_at);
CREATE UNIQUE INDEX payments_provider_order_unique ON payments (provider, provider_order_id) WHERE provider_order_id IS NOT NULL;
CREATE UNIQUE INDEX payments_provider_payment_unique ON payments (provider, provider_payment_id) WHERE provider_payment_id IS NOT NULL;

-- Append-only status log for each payment.
CREATE TABLE payment_events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id    uuid NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  event_type    text NOT NULL,
  from_status   text,
  to_status     text,
  amount_minor  integer CHECK (amount_minor IS NULL OR amount_minor >= 0),
  source        text NOT NULL CHECK (source IN ('WEBHOOK','API','RECONCILIATION','ADMIN','SYSTEM')),
  payload       jsonb,                       -- never store card data or secrets here
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payment_events_payment_idx ON payment_events (payment_id, created_at);

CREATE TABLE refunds (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id          uuid NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  order_id            uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  order_item_id       uuid REFERENCES order_items(id) ON DELETE RESTRICT,   -- item-level refunds (TRD 9.4)
  amount_minor        integer NOT NULL CHECK (amount_minor > 0),
  reason              text,
  status              text NOT NULL DEFAULT 'REQUESTED' CHECK (status IN
                        ('REQUESTED','APPROVED','PROCESSING','COMPLETED','FAILED','REJECTED')),
  provider_refund_id  text,
  idempotency_key     text UNIQUE,
  requested_by        uuid REFERENCES users(id) ON DELETE RESTRICT,
  approved_by         uuid REFERENCES users(id) ON DELETE RESTRICT,
  completed_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT refunds_completed_has_timestamp CHECK (status <> 'COMPLETED' OR completed_at IS NOT NULL)
);
CREATE INDEX refunds_payment_idx ON refunds (payment_id);
CREATE INDEX refunds_order_idx ON refunds (order_id);
CREATE INDEX refunds_order_item_idx ON refunds (order_item_id) WHERE order_item_id IS NOT NULL;
CREATE INDEX refunds_status_idx ON refunds (status);
CREATE UNIQUE INDEX refunds_provider_unique ON refunds (provider_refund_id) WHERE provider_refund_id IS NOT NULL;

-- Raw inbound webhooks, de-duplicated by (provider, event_id) so a replay cannot be processed twice.
CREATE TABLE webhook_events (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider         text NOT NULL,
  event_id         text NOT NULL,
  event_type       text NOT NULL,
  signature_valid  boolean NOT NULL,
  payload          jsonb NOT NULL,
  status           text NOT NULL DEFAULT 'RECEIVED' CHECK (status IN ('RECEIVED','PROCESSED','FAILED','IGNORED')),
  attempts         integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error       text,
  received_at      timestamptz NOT NULL DEFAULT now(),
  processed_at     timestamptz,
  UNIQUE (provider, event_id)
);
CREATE INDEX webhook_events_status_idx ON webhook_events (status, received_at);

-- Stores the first response for a retry-sensitive request so a retry returns the same result.
CREATE TABLE idempotency_keys (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope            text NOT NULL,                  -- e.g. checkout.create_order
  key              text NOT NULL CHECK (length(key) BETWEEN 8 AND 128),
  user_id          uuid REFERENCES users(id) ON DELETE CASCADE,
  request_hash     text NOT NULL,                  -- same key + different body is a conflict
  response_status  integer,
  response_body    jsonb,
  locked_at        timestamptz,
  expires_at       timestamptz NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (scope, key)
);
CREATE INDEX idempotency_keys_expiry_idx ON idempotency_keys (expires_at);
CREATE INDEX idempotency_keys_user_idx ON idempotency_keys (user_id) WHERE user_id IS NOT NULL;

SELECT sakhi_add_updated_at_trigger('payments');
SELECT sakhi_add_updated_at_trigger('refunds');
SELECT sakhi_make_append_only('payment_events');

-- migrate:down

DROP TABLE IF EXISTS idempotency_keys, webhook_events, refunds, payment_events, payments CASCADE;
