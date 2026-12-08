-- Migration 0005: orders, seller orders, order items, addresses snapshot, reservations, redemptions, shipments
-- Orders and everything financial are retained: foreign keys to them use RESTRICT, never CASCADE.

-- migrate:up

CREATE SEQUENCE order_number_seq START 100001;

CREATE TABLE orders (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number          text NOT NULL UNIQUE DEFAULT ('SC' || nextval('order_number_seq')),
  customer_id           uuid REFERENCES users(id) ON DELETE RESTRICT,     -- NULL for guest checkout
  guest_email           text,
  guest_phone           text,
  status                text NOT NULL DEFAULT 'PENDING_PAYMENT' CHECK (status IN
                          ('PENDING_PAYMENT','CONFIRMED','PROCESSING','PARTIALLY_SHIPPED','SHIPPED',
                           'PARTIALLY_DELIVERED','DELIVERED','CANCELLED','COMPLETED')),
  payment_status        text NOT NULL DEFAULT 'PENDING' CHECK (payment_status IN
                          ('PENDING','AUTHORIZED','PAID','COD_PENDING','FAILED','PARTIALLY_REFUNDED','REFUNDED')),
  payment_method        text NOT NULL CHECK (payment_method IN ('ONLINE','COD')),
  currency              char(3) NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  subtotal_minor        integer NOT NULL CHECK (subtotal_minor >= 0),
  discount_minor        integer NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
  shipping_minor        integer NOT NULL DEFAULT 0 CHECK (shipping_minor >= 0),
  tax_minor             integer NOT NULL DEFAULT 0 CHECK (tax_minor >= 0),
  total_minor           integer NOT NULL CHECK (total_minor >= 0),
  coupon_id             uuid REFERENCES coupons(id) ON DELETE SET NULL,
  coupon_code_snapshot  text,
  idempotency_key       text UNIQUE,                                      -- client retry safety (TRD 6.1)
  customer_note         text,
  cancellation_reason   text,
  placed_at             timestamptz,
  cancelled_at          timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT orders_total_is_consistent CHECK (total_minor = subtotal_minor - discount_minor + shipping_minor + tax_minor),
  CONSTRAINT orders_discount_not_above_subtotal CHECK (discount_minor <= subtotal_minor),
  CONSTRAINT orders_has_buyer CHECK (customer_id IS NOT NULL OR guest_email IS NOT NULL OR guest_phone IS NOT NULL)
);
CREATE INDEX orders_customer_created_idx ON orders (customer_id, created_at DESC);
CREATE INDEX orders_status_created_idx ON orders (status, created_at DESC);
CREATE INDEX orders_payment_status_idx ON orders (payment_status, created_at DESC);
CREATE INDEX orders_coupon_idx ON orders (coupon_id) WHERE coupon_id IS NOT NULL;

-- Immutable address snapshots taken at order time (later edits to the customer's address book never change an order).
CREATE TABLE order_addresses (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id      uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  address_type  text NOT NULL CHECK (address_type IN ('SHIPPING','BILLING')),
  full_name     text NOT NULL,
  phone         text NOT NULL,
  line1         text NOT NULL,
  line2         text,
  landmark      text,
  city          text NOT NULL,
  state         text NOT NULL,
  pincode       text NOT NULL CHECK (pincode ~ '^[1-9][0-9]{5}$'),
  country_code  char(2) NOT NULL DEFAULT 'IN',
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, address_type)
);

-- One fulfilment group per seller within a parent order (TRD 9.4).
CREATE TABLE seller_orders (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id        uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  seller_id       uuid NOT NULL REFERENCES sellers(id) ON DELETE RESTRICT,
  status          text NOT NULL DEFAULT 'PENDING' CHECK (status IN
                    ('PENDING','ACCEPTED','PACKED','SHIPPED','DELIVERED','CANCELLED')),
  subtotal_minor  integer NOT NULL CHECK (subtotal_minor >= 0),
  discount_minor  integer NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
  shipping_minor  integer NOT NULL DEFAULT 0 CHECK (shipping_minor >= 0),
  tax_minor       integer NOT NULL DEFAULT 0 CHECK (tax_minor >= 0),
  total_minor     integer NOT NULL CHECK (total_minor >= 0),
  accepted_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, seller_id),
  CONSTRAINT seller_orders_total_is_consistent CHECK
    (total_minor = subtotal_minor - discount_minor + shipping_minor + tax_minor)
);
CREATE INDEX seller_orders_seller_status_idx ON seller_orders (seller_id, status, created_at DESC);

CREATE TABLE order_items (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id              uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  seller_order_id       uuid NOT NULL REFERENCES seller_orders(id) ON DELETE RESTRICT,
  seller_id             uuid NOT NULL REFERENCES sellers(id) ON DELETE RESTRICT,
  product_id            uuid REFERENCES products(id) ON DELETE SET NULL,
  variant_id            uuid REFERENCES product_variants(id) ON DELETE SET NULL,
  title_snapshot        text NOT NULL,
  variant_title_snapshot text,
  sku_snapshot          text NOT NULL,
  image_key_snapshot    text,
  unit_price_minor      integer NOT NULL CHECK (unit_price_minor >= 0),
  quantity              integer NOT NULL CHECK (quantity > 0),
  discount_minor        integer NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
  tax_minor             integer NOT NULL DEFAULT 0 CHECK (tax_minor >= 0),
  line_total_minor      integer NOT NULL CHECK (line_total_minor >= 0),   -- before tax
  status                text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','CANCELLED','RETURNED')),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_items_line_total_consistent CHECK
    (line_total_minor = unit_price_minor * quantity - discount_minor)
);
CREATE INDEX order_items_order_idx ON order_items (order_id);
CREATE INDEX order_items_seller_idx ON order_items (seller_id, created_at DESC);
CREATE INDEX order_items_seller_order_idx ON order_items (seller_order_id);
CREATE INDEX order_items_variant_idx ON order_items (variant_id) WHERE variant_id IS NOT NULL;
CREATE INDEX order_items_product_idx ON order_items (product_id) WHERE product_id IS NOT NULL;

CREATE TABLE order_status_history (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id         uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  seller_order_id  uuid REFERENCES seller_orders(id) ON DELETE RESTRICT,
  from_status      text,
  to_status        text NOT NULL,
  note             text,
  actor_user_id    uuid REFERENCES users(id) ON DELETE RESTRICT,   -- append-only table: users are soft-deleted
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_status_history_order_idx ON order_status_history (order_id, created_at);
CREATE INDEX order_status_history_seller_order_idx ON order_status_history (seller_order_id) WHERE seller_order_id IS NOT NULL;

-- Stock held for a pending order. A job expires ACTIVE rows whose expires_at has passed.
CREATE TABLE stock_reservations (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id   uuid NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  order_id     uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  quantity     integer NOT NULL CHECK (quantity > 0),
  status       text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','COMMITTED','RELEASED','EXPIRED')),
  expires_at   timestamptz NOT NULL,
  settled_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stock_reservations_expiry_idx ON stock_reservations (expires_at) WHERE status = 'ACTIVE';
CREATE INDEX stock_reservations_order_idx ON stock_reservations (order_id);
CREATE INDEX stock_reservations_variant_idx ON stock_reservations (variant_id, status);

CREATE TABLE coupon_redemptions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  coupon_id       uuid NOT NULL REFERENCES coupons(id) ON DELETE RESTRICT,
  order_id        uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  user_id         uuid REFERENCES users(id) ON DELETE RESTRICT,
  discount_minor  integer NOT NULL CHECK (discount_minor >= 0),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (coupon_id, order_id)
);
CREATE INDEX coupon_redemptions_user_idx ON coupon_redemptions (user_id, coupon_id);
CREATE INDEX coupon_redemptions_order_idx ON coupon_redemptions (order_id);

CREATE TABLE shipments (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id               uuid NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  seller_order_id        uuid NOT NULL REFERENCES seller_orders(id) ON DELETE RESTRICT,
  seller_id              uuid NOT NULL REFERENCES sellers(id) ON DELETE RESTRICT,
  carrier                text,
  service_level          text,
  tracking_number        text,
  tracking_url           text,
  provider_shipment_id   text,
  status                 text NOT NULL DEFAULT 'PENDING' CHECK (status IN
                           ('PENDING','LABEL_CREATED','PICKED_UP','IN_TRANSIT','OUT_FOR_DELIVERY','DELIVERED',
                            'DELIVERY_FAILED','RTO_INITIATED','RTO_DELIVERED','CANCELLED')),
  weight_grams           integer CHECK (weight_grams IS NULL OR weight_grams > 0),
  shipping_cost_minor    integer CHECK (shipping_cost_minor IS NULL OR shipping_cost_minor >= 0),
  estimated_delivery_at  timestamptz,
  shipped_at             timestamptz,
  delivered_at           timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shipments_delivered_has_timestamp CHECK (status <> 'DELIVERED' OR delivered_at IS NOT NULL)
);
CREATE INDEX shipments_order_idx ON shipments (order_id);
CREATE INDEX shipments_seller_order_idx ON shipments (seller_order_id);
CREATE INDEX shipments_seller_status_idx ON shipments (seller_id, status);
CREATE UNIQUE INDEX shipments_tracking_unique ON shipments (carrier, tracking_number) WHERE tracking_number IS NOT NULL;

CREATE TABLE shipment_items (
  shipment_id    uuid NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  order_item_id  uuid NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
  quantity       integer NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (shipment_id, order_item_id)
);
CREATE INDEX shipment_items_order_item_idx ON shipment_items (order_item_id);

CREATE TABLE shipment_events (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id        uuid NOT NULL REFERENCES shipments(id) ON DELETE RESTRICT,
  status             text NOT NULL,
  description        text,
  location           text,
  provider_event_id  text,
  raw_payload        jsonb,
  occurred_at        timestamptz NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX shipment_events_shipment_idx ON shipment_events (shipment_id, occurred_at);
CREATE UNIQUE INDEX shipment_events_provider_unique ON shipment_events (shipment_id, provider_event_id)
  WHERE provider_event_id IS NOT NULL;

SELECT sakhi_add_updated_at_trigger('orders');
SELECT sakhi_add_updated_at_trigger('seller_orders');
SELECT sakhi_add_updated_at_trigger('order_items');
SELECT sakhi_add_updated_at_trigger('stock_reservations');
SELECT sakhi_add_updated_at_trigger('shipments');
SELECT sakhi_make_append_only('order_status_history');
SELECT sakhi_make_append_only('shipment_events');
SELECT sakhi_make_append_only('order_addresses');

-- migrate:down

DROP TABLE IF EXISTS shipment_events, shipment_items, shipments, coupon_redemptions, stock_reservations,
  order_status_history, order_items, seller_orders, order_addresses, orders CASCADE;
DROP SEQUENCE IF EXISTS order_number_seq;
