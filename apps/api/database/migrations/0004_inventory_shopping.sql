-- Migration 0004: inventory, carts, wishlists, coupons

-- migrate:up

-- Current stock per variant. available = on_hand - reserved. Updated only with atomic statements
-- (UPDATE ... SET reserved = reserved + $n WHERE on_hand - reserved >= $n) so two buyers cannot take the last unit.
CREATE TABLE inventory_items (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id           uuid NOT NULL UNIQUE REFERENCES product_variants(id) ON DELETE CASCADE,
  on_hand              integer NOT NULL DEFAULT 0 CHECK (on_hand >= 0),
  reserved             integer NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  low_stock_threshold  integer NOT NULL DEFAULT 0 CHECK (low_stock_threshold >= 0),
  allow_backorder      boolean NOT NULL DEFAULT false,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_reserved_within_on_hand CHECK (reserved <= on_hand OR allow_backorder)
);
CREATE INDEX inventory_items_low_stock_idx ON inventory_items (on_hand) WHERE on_hand <= low_stock_threshold;

-- Append-only stock ledger. Every change to inventory_items has a row here.
CREATE TABLE inventory_movements (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id      uuid NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  movement_type   text NOT NULL CHECK (movement_type IN
                    ('RECEIPT','SALE','RESERVE','RELEASE','RETURN','ADJUSTMENT','DAMAGE')),
  quantity_delta  integer NOT NULL CHECK (quantity_delta <> 0),
  on_hand_after   integer NOT NULL CHECK (on_hand_after >= 0),
  reference_type  text,
  reference_id    uuid,
  note            text,
  created_by      uuid REFERENCES users(id) ON DELETE RESTRICT,   -- append-only table: users are soft-deleted, never removed
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inventory_movements_variant_idx ON inventory_movements (variant_id, created_at DESC);
CREATE INDEX inventory_movements_reference_idx ON inventory_movements (reference_type, reference_id);

CREATE TABLE coupons (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code                    text NOT NULL CHECK (code ~ '^[A-Z0-9_-]{3,32}$'),
  description             text,
  discount_type           text NOT NULL CHECK (discount_type IN ('PERCENT','FIXED','FREE_SHIPPING')),
  -- PERCENT: basis points (1000 = 10%). FIXED: paise. FREE_SHIPPING: must be 0.
  discount_value          integer NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  max_discount_minor      integer CHECK (max_discount_minor IS NULL OR max_discount_minor > 0),
  min_order_minor         integer NOT NULL DEFAULT 0 CHECK (min_order_minor >= 0),
  seller_id               uuid REFERENCES sellers(id) ON DELETE CASCADE,   -- NULL = platform-wide
  starts_at               timestamptz,
  ends_at                 timestamptz,
  usage_limit_total       integer CHECK (usage_limit_total IS NULL OR usage_limit_total > 0),
  usage_limit_per_user    integer CHECK (usage_limit_per_user IS NULL OR usage_limit_per_user > 0),
  used_count              integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  is_active               boolean NOT NULL DEFAULT true,
  created_by              uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT coupons_value_matches_type CHECK (
    (discount_type = 'PERCENT' AND discount_value BETWEEN 1 AND 10000) OR
    (discount_type = 'FIXED' AND discount_value > 0) OR
    (discount_type = 'FREE_SHIPPING' AND discount_value = 0)),
  CONSTRAINT coupons_valid_window CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at),
  CONSTRAINT coupons_usage_within_limit CHECK (usage_limit_total IS NULL OR used_count <= usage_limit_total)
);
CREATE UNIQUE INDEX coupons_code_unique ON coupons (upper(code));
CREATE INDEX coupons_active_window_idx ON coupons (is_active, ends_at);
CREATE INDEX coupons_seller_idx ON coupons (seller_id) WHERE seller_id IS NOT NULL;

CREATE TABLE carts (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               uuid REFERENCES users(id) ON DELETE CASCADE,
  anonymous_token_hash  text UNIQUE,                       -- hash of the first-party cookie value
  status                text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','CONVERTED','ABANDONED','MERGED')),
  coupon_id             uuid REFERENCES coupons(id) ON DELETE SET NULL,
  currency              char(3) NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  expires_at            timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT carts_has_owner CHECK (user_id IS NOT NULL OR anonymous_token_hash IS NOT NULL)
);
CREATE UNIQUE INDEX carts_one_active_per_user ON carts (user_id) WHERE status = 'ACTIVE' AND user_id IS NOT NULL;
CREATE INDEX carts_status_updated_idx ON carts (status, updated_at);
CREATE INDEX carts_coupon_idx ON carts (coupon_id) WHERE coupon_id IS NOT NULL;

CREATE TABLE cart_items (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cart_id             uuid NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  variant_id          uuid NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  quantity            integer NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  -- Informational only. Checkout always re-prices from product_variants (TRD 5.4, 9.3).
  unit_price_seen_minor integer CHECK (unit_price_seen_minor IS NULL OR unit_price_seen_minor >= 0),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cart_id, variant_id)
);
CREATE INDEX cart_items_variant_idx ON cart_items (variant_id);

CREATE TABLE wishlist_items (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id  uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, product_id)
);
CREATE INDEX wishlist_items_product_idx ON wishlist_items (product_id);

SELECT sakhi_add_updated_at_trigger('inventory_items');
SELECT sakhi_add_updated_at_trigger('coupons');
SELECT sakhi_add_updated_at_trigger('carts');
SELECT sakhi_add_updated_at_trigger('cart_items');
SELECT sakhi_make_append_only('inventory_movements');

-- migrate:down

DROP TABLE IF EXISTS wishlist_items, cart_items, carts, coupons, inventory_movements, inventory_items CASCADE;
