-- Migration 0003: categories, products, variants, media, provenance, collections

-- migrate:up

CREATE TABLE categories (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id    uuid REFERENCES categories(id) ON DELETE RESTRICT,
  name         text NOT NULL,
  slug         text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description  text,
  image_key    text,
  sort_order   integer NOT NULL DEFAULT 0,
  is_active    boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT categories_not_own_parent CHECK (parent_id IS NULL OR parent_id <> id)
);
CREATE INDEX categories_parent_idx ON categories (parent_id, sort_order);

CREATE TABLE products (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id               uuid NOT NULL REFERENCES sellers(id) ON DELETE RESTRICT,
  category_id             uuid NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  craft_id                uuid REFERENCES crafts(id) ON DELETE SET NULL,
  region_id               uuid REFERENCES regions(id) ON DELETE SET NULL,
  title                   text NOT NULL CHECK (length(btrim(title)) > 0),
  slug                    text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  short_description       text,
  description             text,
  status                  text NOT NULL DEFAULT 'DRAFT'
                            CHECK (status IN ('DRAFT','PENDING_REVIEW','ACTIVE','REJECTED','SUSPENDED','ARCHIVED')),
  base_price_minor        integer NOT NULL CHECK (base_price_minor >= 0),            -- paise
  compare_at_price_minor  integer CHECK (compare_at_price_minor IS NULL OR compare_at_price_minor >= base_price_minor),
  currency                char(3) NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),  -- INR only until multi-currency is approved
  is_handmade             boolean NOT NULL DEFAULT false,
  hsn_code                text CHECK (hsn_code IS NULL OR hsn_code ~ '^[0-9]{4,8}$'),
  materials               text[] NOT NULL DEFAULT '{}',
  colour                  text,
  care_instructions       text,
  origin_state            text,
  dimensions              jsonb,                    -- {length,width,height,unit}
  weight_grams            integer CHECK (weight_grams IS NULL OR weight_grams > 0),
  tags                    text[] NOT NULL DEFAULT '{}',
  attributes              jsonb NOT NULL DEFAULT '{}'::jsonb,
  rating_average          numeric(3,2) NOT NULL DEFAULT 0 CHECK (rating_average BETWEEN 0 AND 5),
  rating_count            integer NOT NULL DEFAULT 0 CHECK (rating_count >= 0),
  moderation_note         text,
  submitted_at            timestamptz,
  approved_at             timestamptz,
  approved_by             uuid REFERENCES users(id) ON DELETE SET NULL,
  published_at            timestamptz,
  search_vector           tsvector GENERATED ALWAYS AS (
                            to_tsvector('simple',
                              coalesce(title, '') || ' ' || coalesce(short_description, '') || ' ' ||
                              coalesce(colour, '') || ' ' || coalesce(origin_state, ''))
                          ) STORED,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  -- A product is only publicly visible after review (TRD 9.2).
  CONSTRAINT products_active_requires_approval CHECK
    (status <> 'ACTIVE' OR (approved_at IS NOT NULL AND published_at IS NOT NULL))
);
CREATE INDEX products_status_category_idx ON products (status, category_id);
CREATE INDEX products_seller_status_idx ON products (seller_id, status);
CREATE INDEX products_category_idx ON products (category_id);
CREATE INDEX products_craft_idx ON products (craft_id) WHERE craft_id IS NOT NULL;
CREATE INDEX products_region_idx ON products (region_id) WHERE region_id IS NOT NULL;
CREATE INDEX products_published_idx ON products (published_at DESC) WHERE status = 'ACTIVE';
CREATE INDEX products_price_idx ON products (base_price_minor) WHERE status = 'ACTIVE';
CREATE INDEX products_search_idx ON products USING gin (search_vector);
CREATE INDEX products_tags_idx ON products USING gin (tags);

CREATE TABLE product_variants (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id              uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sku                     text NOT NULL CHECK (length(btrim(sku)) > 0),
  title                   text,
  option_values           jsonb NOT NULL DEFAULT '{}'::jsonb,   -- {"Size":"M","Colour":"Indigo"}
  price_minor             integer NOT NULL CHECK (price_minor >= 0),
  compare_at_price_minor  integer CHECK (compare_at_price_minor IS NULL OR compare_at_price_minor >= price_minor),
  weight_grams            integer CHECK (weight_grams IS NULL OR weight_grams > 0),
  barcode                 text,
  is_default              boolean NOT NULL DEFAULT false,
  is_active               boolean NOT NULL DEFAULT true,
  sort_order              integer NOT NULL DEFAULT 0,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX product_variants_sku_unique ON product_variants (upper(sku));
CREATE INDEX product_variants_product_idx ON product_variants (product_id, sort_order);
CREATE UNIQUE INDEX product_variants_one_default ON product_variants (product_id) WHERE is_default;

CREATE TABLE product_media (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id  uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id  uuid REFERENCES product_variants(id) ON DELETE SET NULL,
  media_type  text NOT NULL DEFAULT 'IMAGE' CHECK (media_type IN ('IMAGE','VIDEO')),
  object_key  text NOT NULL,
  mime_type   text,
  size_bytes  integer CHECK (size_bytes IS NULL OR size_bytes > 0),
  width       integer CHECK (width IS NULL OR width > 0),
  height      integer CHECK (height IS NULL OR height > 0),
  alt_text    text,
  credit      text,                          -- photographer or source; required for licensed images
  licence     text,
  sort_order  integer NOT NULL DEFAULT 0,
  is_primary  boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX product_media_product_idx ON product_media (product_id, sort_order);
CREATE INDEX product_media_variant_idx ON product_media (variant_id) WHERE variant_id IS NOT NULL;
CREATE UNIQUE INDEX product_media_one_primary ON product_media (product_id) WHERE is_primary;

-- Handmade / ODOP / GI / SHG claims. Verification is an explicit admin decision and is never inferred
-- from a seller's checkbox (TRD 8.2, PRD: unverified claims must not show as verified).
CREATE TABLE product_provenance (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id            uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  provenance_type       text NOT NULL CHECK (provenance_type IN ('ODOP','GI','SHG','HANDMADE')),
  claim_text            text,
  reference_code        text,                 -- e.g. GI application number, ODOP district
  evidence_document_id  uuid REFERENCES seller_documents(id) ON DELETE SET NULL,
  verification_status   text NOT NULL DEFAULT 'UNVERIFIED'
                          CHECK (verification_status IN ('UNVERIFIED','PENDING','VERIFIED','REJECTED')),
  verified_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  verified_at           timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, provenance_type),
  CONSTRAINT product_provenance_verified_has_actor CHECK
    (verification_status <> 'VERIFIED' OR (verified_at IS NOT NULL))
);
CREATE INDEX product_provenance_type_idx ON product_provenance (provenance_type, verification_status);
CREATE INDEX product_provenance_evidence_idx ON product_provenance (evidence_document_id) WHERE evidence_document_id IS NOT NULL;

CREATE TABLE collections (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug         text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title        text NOT NULL,
  description  text,
  image_key    text,
  collection_type text NOT NULL DEFAULT 'MANUAL' CHECK (collection_type IN ('MANUAL','RULE')),
  rule         jsonb,                          -- used when collection_type = 'RULE'
  sort_order   integer NOT NULL DEFAULT 0,
  is_active    boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT collections_rule_matches_type CHECK (collection_type <> 'RULE' OR rule IS NOT NULL)
);

CREATE TABLE collection_products (
  collection_id  uuid NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  product_id     uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sort_order     integer NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (collection_id, product_id)
);
CREATE INDEX collection_products_product_idx ON collection_products (product_id);

SELECT sakhi_add_updated_at_trigger('categories');
SELECT sakhi_add_updated_at_trigger('products');
SELECT sakhi_add_updated_at_trigger('product_variants');
SELECT sakhi_add_updated_at_trigger('product_media');
SELECT sakhi_add_updated_at_trigger('product_provenance');
SELECT sakhi_add_updated_at_trigger('collections');

-- migrate:down

DROP TABLE IF EXISTS collection_products, collections, product_provenance, product_media,
  product_variants, products, categories CASCADE;
