-- Migration 0011: catalogue management. Product life cycle and moderation history, price and stock roll-ups kept by the
-- database, provenance (GI / ODOP / SHG / Handmade) evidence and verification guard, merchandising (featured products,
-- homepage collections), stock reservations for carts, low-stock alerts, and search (weighted full text plus trigrams).

-- migrate:up

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ---- Product life cycle ----------------------------------------------------------------------------------------------
-- DRAFT -> PENDING_REVIEW -> APPROVED -> ACTIVE <-> OUT_OF_STOCK, INACTIVE (taken off sale), REJECTED (also used for a
-- moderator take-down) and ARCHIVED (kept for order and stock history instead of deleting). docs/CATALOGUE.md has the
-- full diagram. SUSPENDED is replaced by REJECTED: a suspended listing must be fixed and reviewed again.
ALTER TABLE products DROP CONSTRAINT products_active_requires_approval;
ALTER TABLE products DROP CONSTRAINT products_status_check;
UPDATE products SET status = 'REJECTED' WHERE status = 'SUSPENDED';
UPDATE products SET status = 'INACTIVE' WHERE status = 'ARCHIVED'; -- archived_at is added below; re-archive explicitly if any existed
ALTER TABLE products ADD CONSTRAINT products_status_check
  CHECK (status IN ('DRAFT','PENDING_REVIEW','APPROVED','ACTIVE','REJECTED','OUT_OF_STOCK','INACTIVE','ARCHIVED'));
-- Only reviewed products can be approved, on sale or paused; only published ones can be on sale (TRD 9.2).
ALTER TABLE products ADD CONSTRAINT products_active_requires_approval CHECK (
  (status NOT IN ('APPROVED','ACTIVE','OUT_OF_STOCK','INACTIVE') OR approved_at IS NOT NULL)
  AND (status NOT IN ('ACTIVE','OUT_OF_STOCK') OR published_at IS NOT NULL));

ALTER TABLE products
  ADD COLUMN made_to_order   boolean NOT NULL DEFAULT false,
  ADD COLUMN lead_time_days  integer CHECK (lead_time_days IS NULL OR lead_time_days BETWEEN 1 AND 120),
  ADD COLUMN is_featured     boolean NOT NULL DEFAULT false,
  ADD COLUMN featured_rank   integer NOT NULL DEFAULT 0,
  ADD COLUMN featured_at     timestamptz,
  ADD COLUMN reviewed_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN reviewed_at     timestamptz,
  ADD COLUMN created_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN archived_at     timestamptz,
  ADD COLUMN search_text     text NOT NULL DEFAULT '';
ALTER TABLE products ADD CONSTRAINT products_made_to_order_lead_time CHECK (NOT made_to_order OR lead_time_days IS NOT NULL);
ALTER TABLE products ADD CONSTRAINT products_archived_has_time CHECK ((status = 'ARCHIVED') = (archived_at IS NOT NULL));
ALTER TABLE products ADD CONSTRAINT products_featured_has_time CHECK (NOT is_featured OR featured_at IS NOT NULL);
CREATE INDEX products_reviewed_by_idx ON products (reviewed_by) WHERE reviewed_by IS NOT NULL;
CREATE INDEX products_created_by_idx ON products (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX products_moderation_queue_idx ON products (submitted_at, id) WHERE status = 'PENDING_REVIEW';

-- SKUs: letters, digits, dot, dash and underscore; unique regardless of case (existing index).
ALTER TABLE product_variants ADD CONSTRAINT product_variants_sku_format CHECK (sku ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$');

-- Product photographs are re-encoded by the server; `small_key` is the listing-size copy.
ALTER TABLE product_media
  ADD COLUMN small_key        text,
  ADD COLUMN checksum_sha256  text CHECK (checksum_sha256 IS NULL OR checksum_sha256 ~ '^[0-9a-f]{64}$'),
  ADD COLUMN uploaded_by      uuid REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX product_media_uploaded_by_idx ON product_media (uploaded_by) WHERE uploaded_by IS NOT NULL;

-- ---- Price and availability roll-ups -------------------------------------------------------------------------------
-- The listed price of a product is its cheapest active variant, and an on-sale product is ACTIVE while at least one active
-- variant can be sold and OUT_OF_STOCK otherwise. The database keeps both true whatever code path changes stock or prices.
CREATE FUNCTION sakhi_product_rollups() RETURNS trigger AS $$
DECLARE
  cheapest record;
  sellable boolean;
BEGIN
  SELECT v.price_minor, v.compare_at_price_minor INTO cheapest
    FROM product_variants v WHERE v.product_id = NEW.id AND v.is_active
    ORDER BY v.price_minor, v.sort_order, v.id LIMIT 1;
  IF FOUND THEN
    NEW.base_price_minor := cheapest.price_minor;
    NEW.compare_at_price_minor := CASE WHEN cheapest.compare_at_price_minor > cheapest.price_minor THEN cheapest.compare_at_price_minor END;
  END IF;
  IF NEW.status IN ('ACTIVE','OUT_OF_STOCK') THEN
    SELECT EXISTS (
      SELECT 1 FROM product_variants v JOIN inventory_items i ON i.variant_id = v.id
       WHERE v.product_id = NEW.id AND v.is_active AND (i.on_hand - i.reserved > 0 OR i.allow_backorder)
    ) INTO sellable;
    NEW.status := CASE WHEN sellable THEN 'ACTIVE' ELSE 'OUT_OF_STOCK' END;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER products_rollups BEFORE INSERT OR UPDATE ON products FOR EACH ROW EXECUTE FUNCTION sakhi_product_rollups();

-- A variant change re-evaluates its product (the UPDATE fires the BEFORE trigger above).
CREATE FUNCTION sakhi_variant_changed() RETURNS trigger AS $$
BEGIN
  UPDATE products SET status = status WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.product_id ELSE NEW.product_id END;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER product_variants_rollup AFTER INSERT OR DELETE OR UPDATE OF price_minor, compare_at_price_minor, is_active
  ON product_variants FOR EACH ROW EXECUTE FUNCTION sakhi_variant_changed();

-- Stock changes touch the product only when a variant starts or stops being sellable (keeps product-row locking rare),
-- and raise an in-app alert for the seller's stock managers when available stock falls to the low-stock threshold.
CREATE FUNCTION sakhi_inventory_changed() RETURNS trigger AS $$
DECLARE
  was_sellable boolean;
  is_sellable boolean;
  available integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE products SET status = status WHERE id = (SELECT product_id FROM product_variants WHERE id = OLD.variant_id);
    RETURN NULL;
  END IF;
  is_sellable := NEW.on_hand - NEW.reserved > 0 OR NEW.allow_backorder;
  was_sellable := CASE WHEN TG_OP = 'UPDATE' THEN OLD.on_hand - OLD.reserved > 0 OR OLD.allow_backorder END;
  IF TG_OP = 'INSERT' OR was_sellable IS DISTINCT FROM is_sellable THEN
    UPDATE products SET status = status WHERE id = (SELECT product_id FROM product_variants WHERE id = NEW.variant_id);
  END IF;

  available := NEW.on_hand - NEW.reserved;
  IF TG_OP = 'UPDATE' AND NOT NEW.allow_backorder
     AND OLD.on_hand - OLD.reserved > OLD.low_stock_threshold AND available <= NEW.low_stock_threshold THEN
    INSERT INTO notifications (user_id, channel, template_code, subject, body, payload, entity_type, entity_id)
    SELECT su.user_id, 'IN_APP', CASE WHEN available <= 0 THEN 'OUT_OF_STOCK' ELSE 'LOW_STOCK' END,
           CASE WHEN available <= 0 THEN 'Out of stock: ' ELSE 'Low stock: ' END || p.title,
           format('%s (SKU %s) has %s available.', p.title, v.sku, greatest(available, 0)),
           jsonb_build_object('productId', p.id, 'variantId', v.id, 'sku', v.sku, 'available', greatest(available, 0),
                              'threshold', NEW.low_stock_threshold),
           'product_variant', v.id
      FROM product_variants v
      JOIN products p ON p.id = v.product_id
      JOIN seller_users su ON su.seller_id = p.seller_id AND su.is_active
     WHERE v.id = NEW.variant_id
       AND (su.role = 'OWNER' OR 'seller_inventory.manage' = ANY (su.permissions));
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER inventory_items_changed AFTER INSERT OR DELETE OR UPDATE OF on_hand, reserved, allow_backorder, low_stock_threshold
  ON inventory_items FOR EACH ROW EXECUTE FUNCTION sakhi_inventory_changed();

DROP INDEX inventory_items_low_stock_idx;
CREATE INDEX inventory_items_low_stock_idx ON inventory_items (variant_id) WHERE on_hand - reserved <= low_stock_threshold AND NOT allow_backorder;

-- ---- Search -------------------------------------------------------------------------------------------------------
-- Weighted full text (title A; craft, category, tags and materials B; summary, colour, region and seller C; description D)
-- and a lower-case `search_text` for trigram (typo-tolerant) matching. Maintained by trigger because the names live in
-- other tables; renaming a craft, category, region or seller refreshes its products.
ALTER TABLE products DROP COLUMN search_vector;
ALTER TABLE products ADD COLUMN search_vector tsvector NOT NULL DEFAULT ''::tsvector;

CREATE FUNCTION sakhi_product_search_fields() RETURNS trigger AS $$
DECLARE
  craft_name text;
  category_name text;
  parent_name text;
  region_name text;
  seller_name text;
BEGIN
  SELECT name INTO craft_name FROM crafts WHERE id = NEW.craft_id;
  SELECT c.name, p.name INTO category_name, parent_name FROM categories c LEFT JOIN categories p ON p.id = c.parent_id WHERE c.id = NEW.category_id;
  SELECT name INTO region_name FROM regions WHERE id = NEW.region_id;
  SELECT display_name INTO seller_name FROM sellers WHERE id = NEW.seller_id;
  NEW.search_vector :=
       setweight(to_tsvector('english', coalesce(NEW.title, '')), 'A')
    || setweight(to_tsvector('english', concat_ws(' ', craft_name, category_name, parent_name,
                   array_to_string(NEW.tags, ' '), array_to_string(NEW.materials, ' '))), 'B')
    || setweight(to_tsvector('english', concat_ws(' ', NEW.short_description, NEW.colour, NEW.origin_state, region_name, seller_name)), 'C')
    || setweight(to_tsvector('english', coalesce(NEW.description, '')), 'D');
  NEW.search_text := lower(concat_ws(' ', NEW.title, craft_name, category_name, parent_name, array_to_string(NEW.materials, ' '), NEW.colour));
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER products_search_fields
  BEFORE INSERT OR UPDATE OF title, short_description, description, tags, materials, colour, origin_state, craft_id, category_id, region_id, seller_id
  ON products FOR EACH ROW EXECUTE FUNCTION sakhi_product_search_fields();

CREATE FUNCTION sakhi_refresh_product_search() RETURNS trigger AS $$
BEGIN
  IF TG_TABLE_NAME = 'crafts' THEN UPDATE products SET craft_id = craft_id WHERE craft_id = NEW.id;
  ELSIF TG_TABLE_NAME = 'categories' THEN
    UPDATE products SET category_id = category_id WHERE category_id = NEW.id OR category_id IN (SELECT id FROM categories WHERE parent_id = NEW.id);
  ELSIF TG_TABLE_NAME = 'regions' THEN UPDATE products SET region_id = region_id WHERE region_id = NEW.id;
  ELSIF TG_TABLE_NAME = 'sellers' THEN UPDATE products SET seller_id = seller_id WHERE seller_id = NEW.id;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER crafts_refresh_search AFTER UPDATE OF name ON crafts FOR EACH ROW WHEN (OLD.name IS DISTINCT FROM NEW.name)
  EXECUTE FUNCTION sakhi_refresh_product_search();
CREATE TRIGGER categories_refresh_search AFTER UPDATE OF name ON categories FOR EACH ROW WHEN (OLD.name IS DISTINCT FROM NEW.name)
  EXECUTE FUNCTION sakhi_refresh_product_search();
CREATE TRIGGER regions_refresh_search AFTER UPDATE OF name ON regions FOR EACH ROW WHEN (OLD.name IS DISTINCT FROM NEW.name)
  EXECUTE FUNCTION sakhi_refresh_product_search();
CREATE TRIGGER sellers_refresh_search AFTER UPDATE OF display_name ON sellers FOR EACH ROW WHEN (OLD.display_name IS DISTINCT FROM NEW.display_name)
  EXECUTE FUNCTION sakhi_refresh_product_search();

UPDATE products SET title = title; -- backfill search fields (and roll-ups) for existing rows

CREATE INDEX products_search_idx ON products USING gin (search_vector);
CREATE INDEX products_search_text_trgm_idx ON products USING gin (search_text gin_trgm_ops);
CREATE INDEX products_materials_idx ON products USING gin (materials);

-- Public listing: only ACTIVE and OUT_OF_STOCK products are ever listed, so the sort indexes cover exactly those rows.
DROP INDEX products_published_idx;
DROP INDEX products_price_idx;
CREATE INDEX products_public_published_idx ON products (published_at DESC, id) WHERE status IN ('ACTIVE','OUT_OF_STOCK');
CREATE INDEX products_public_price_idx ON products (base_price_minor, id) WHERE status IN ('ACTIVE','OUT_OF_STOCK');
CREATE INDEX products_public_featured_idx ON products (featured_rank, featured_at DESC) WHERE is_featured AND status IN ('ACTIVE','OUT_OF_STOCK');

-- ---- Categories: two levels (category and subcategory) -------------------------------------------------------------
CREATE FUNCTION sakhi_category_depth() RETURNS trigger AS $$
BEGIN
  IF NEW.parent_id IS NOT NULL AND EXISTS (SELECT 1 FROM categories WHERE id = NEW.parent_id AND parent_id IS NOT NULL) THEN
    RAISE EXCEPTION 'categories have two levels: a subcategory cannot have subcategories' USING ERRCODE = 'check_violation',
      CONSTRAINT = 'categories_two_levels';
  END IF;
  IF NEW.parent_id IS NOT NULL AND EXISTS (SELECT 1 FROM categories WHERE parent_id = NEW.id) THEN
    RAISE EXCEPTION 'a category with subcategories cannot become a subcategory' USING ERRCODE = 'check_violation',
      CONSTRAINT = 'categories_two_levels';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER categories_two_levels BEFORE INSERT OR UPDATE OF parent_id ON categories FOR EACH ROW EXECUTE FUNCTION sakhi_category_depth();

-- ---- Regional classification and crafts ------------------------------------------------------------------------------
ALTER TABLE regions
  ADD COLUMN region_type  text NOT NULL DEFAULT 'STATE' CHECK (region_type IN ('STATE','UNION_TERRITORY','ZONE')),
  ADD COLUMN sort_order   integer NOT NULL DEFAULT 0;
ALTER TABLE crafts ADD COLUMN sort_order integer NOT NULL DEFAULT 0;

-- ---- Provenance claims ----------------------------------------------------------------------------------------------
-- A seller states a claim (GI, ODOP, SHG, Handmade) and attaches evidence; only a platform reviewer may verify it. The
-- storefront shows a badge for VERIFIED claims only.
ALTER TABLE product_provenance
  ADD COLUMN review_note   text,
  ADD COLUMN reviewed_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN reviewed_at   timestamptz,
  ADD COLUMN submitted_at  timestamptz;
ALTER TABLE product_provenance ADD CONSTRAINT product_provenance_rejected_has_reason
  CHECK (verification_status <> 'REJECTED' OR (review_note IS NOT NULL AND length(btrim(review_note)) > 0));
CREATE INDEX product_provenance_verified_by_idx ON product_provenance (verified_by) WHERE verified_by IS NOT NULL;
CREATE INDEX product_provenance_reviewed_by_idx ON product_provenance (reviewed_by) WHERE reviewed_by IS NOT NULL;
CREATE INDEX product_provenance_verified_idx ON product_provenance (provenance_type, product_id) WHERE verification_status = 'VERIFIED';
CREATE INDEX product_provenance_queue_idx ON product_provenance (submitted_at) WHERE verification_status = 'PENDING';

-- Evidence files for a claim (certificate, registration, photographs of the making). Stored privately like seller documents.
CREATE TABLE provenance_evidence (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provenance_id      uuid NOT NULL REFERENCES product_provenance(id) ON DELETE CASCADE,
  seller_id          uuid NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
  object_key         text NOT NULL UNIQUE,
  original_filename  text NOT NULL,
  mime_type          text NOT NULL,
  detected_type      text NOT NULL CHECK (detected_type IN ('pdf','jpg','png')),
  size_bytes         integer NOT NULL CHECK (size_bytes > 0),
  checksum_sha256    text CHECK (checksum_sha256 IS NULL OR checksum_sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by        uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  deleted_at         timestamptz
);
CREATE INDEX provenance_evidence_claim_idx ON provenance_evidence (provenance_id) WHERE deleted_at IS NULL;
CREATE INDEX provenance_evidence_provenance_idx ON provenance_evidence (provenance_id);
CREATE INDEX provenance_evidence_seller_idx ON provenance_evidence (seller_id);
CREATE INDEX provenance_evidence_uploaded_by_idx ON provenance_evidence (uploaded_by) WHERE uploaded_by IS NOT NULL;

-- The verification guard. Whatever the application does, a claim becomes VERIFIED only when a named person who is NOT a
-- member of the selling business verifies it, and only when evidence exists: an evidence file, or an approved onboarding
-- document (e.g. the SHG certificate) linked through evidence_document_id.
CREATE FUNCTION sakhi_provenance_guard() RETURNS trigger AS $$
DECLARE
  owner_seller uuid;
BEGIN
  IF NEW.verification_status = 'VERIFIED'
     AND (TG_OP = 'INSERT' OR OLD.verification_status <> 'VERIFIED' OR OLD.verified_by IS DISTINCT FROM NEW.verified_by) THEN
    IF NEW.verified_by IS NULL THEN
      RAISE EXCEPTION 'a verified claim must name the person who verified it' USING ERRCODE = 'check_violation',
        CONSTRAINT = 'product_provenance_verifier_independent';
    END IF;
    SELECT seller_id INTO owner_seller FROM products WHERE id = NEW.product_id;
    IF EXISTS (SELECT 1 FROM seller_users WHERE seller_id = owner_seller AND user_id = NEW.verified_by) THEN
      RAISE EXCEPTION 'a seller cannot verify its own claims' USING ERRCODE = 'check_violation',
        CONSTRAINT = 'product_provenance_verifier_independent';
    END IF;
    IF NEW.evidence_document_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM provenance_evidence WHERE provenance_id = NEW.id AND deleted_at IS NULL) THEN
      RAISE EXCEPTION 'a claim cannot be verified without evidence' USING ERRCODE = 'check_violation',
        CONSTRAINT = 'product_provenance_verified_has_evidence';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER product_provenance_guard BEFORE INSERT OR UPDATE ON product_provenance FOR EACH ROW EXECUTE FUNCTION sakhi_provenance_guard();

-- ---- Moderation history ------------------------------------------------------------------------------------------------
-- Status changes, claim decisions and reviewers' notes. Append-only while the product exists; removed with a product that
-- is deleted outright (only possible for a product that was never ordered and never held stock).
CREATE TABLE product_status_history (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id         uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  kind               text NOT NULL DEFAULT 'STATUS' CHECK (kind IN ('STATUS','CLAIM','NOTE')),
  from_status        text,
  to_status          text,
  provenance_type    text CHECK (provenance_type IS NULL OR provenance_type IN ('ODOP','GI','SHG','HANDMADE')),
  note               text,
  visible_to_seller  boolean NOT NULL DEFAULT true,
  actor_user_id      uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_status_history_kind_fields CHECK
    ((kind = 'STATUS' AND to_status IS NOT NULL) OR (kind = 'CLAIM' AND provenance_type IS NOT NULL AND to_status IS NOT NULL) OR kind = 'NOTE')
);
CREATE INDEX product_status_history_product_idx ON product_status_history (product_id, created_at DESC);
CREATE INDEX product_status_history_actor_idx ON product_status_history (actor_user_id) WHERE actor_user_id IS NOT NULL;

CREATE FUNCTION sakhi_product_history_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' OR EXISTS (SELECT 1 FROM products WHERE id = OLD.product_id) THEN
    RAISE EXCEPTION 'product_status_history is append-only; % is not allowed', TG_OP USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER product_status_history_append_only BEFORE UPDATE OR DELETE ON product_status_history
  FOR EACH ROW EXECUTE FUNCTION sakhi_product_history_guard();

-- ---- Merchandising ---------------------------------------------------------------------------------------------------
ALTER TABLE collections
  ADD COLUMN show_on_homepage  boolean NOT NULL DEFAULT false,
  ADD COLUMN homepage_rank     integer NOT NULL DEFAULT 0;
CREATE INDEX collections_homepage_idx ON collections (homepage_rank) WHERE show_on_homepage AND is_active;

-- ---- Stock reservations ----------------------------------------------------------------------------------------------
-- A reservation holds stock for a cart during checkout, or for an order until it is paid. Exactly one active hold per cart
-- and variant; expired holds are released by the reservation sweeper.
ALTER TABLE stock_reservations
  ALTER COLUMN order_id DROP NOT NULL,
  ADD COLUMN cart_id     uuid REFERENCES carts(id) ON DELETE RESTRICT,
  ADD COLUMN created_by  uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE stock_reservations ADD CONSTRAINT stock_reservations_has_owner CHECK (order_id IS NOT NULL OR cart_id IS NOT NULL);
ALTER TABLE stock_reservations ADD CONSTRAINT stock_reservations_settled_time CHECK ((status = 'ACTIVE') = (settled_at IS NULL));
CREATE INDEX stock_reservations_cart_idx ON stock_reservations (cart_id) WHERE cart_id IS NOT NULL;
CREATE INDEX stock_reservations_created_by_idx ON stock_reservations (created_by) WHERE created_by IS NOT NULL;
CREATE UNIQUE INDEX stock_reservations_one_active_per_cart ON stock_reservations (cart_id, variant_id) WHERE status = 'ACTIVE' AND cart_id IS NOT NULL;
CREATE UNIQUE INDEX stock_reservations_one_active_per_order ON stock_reservations (order_id, variant_id) WHERE status = 'ACTIVE' AND order_id IS NOT NULL;

-- migrate:down

DROP INDEX stock_reservations_one_active_per_order;
DROP INDEX stock_reservations_one_active_per_cart;
DROP INDEX stock_reservations_created_by_idx;
DROP INDEX stock_reservations_cart_idx;
ALTER TABLE stock_reservations DROP CONSTRAINT stock_reservations_settled_time;
ALTER TABLE stock_reservations DROP CONSTRAINT stock_reservations_has_owner;
DELETE FROM stock_reservations WHERE order_id IS NULL;
ALTER TABLE stock_reservations DROP COLUMN created_by, DROP COLUMN cart_id, ALTER COLUMN order_id SET NOT NULL;

DROP INDEX collections_homepage_idx;
ALTER TABLE collections DROP COLUMN homepage_rank, DROP COLUMN show_on_homepage;

DROP TRIGGER product_status_history_append_only ON product_status_history;
DROP FUNCTION sakhi_product_history_guard();
DROP TABLE product_status_history;

DROP TRIGGER product_provenance_guard ON product_provenance;
DROP FUNCTION sakhi_provenance_guard();
DROP TABLE provenance_evidence;
DROP INDEX product_provenance_queue_idx;
DROP INDEX product_provenance_verified_idx;
DROP INDEX product_provenance_reviewed_by_idx;
DROP INDEX product_provenance_verified_by_idx;
ALTER TABLE product_provenance DROP CONSTRAINT product_provenance_rejected_has_reason;
ALTER TABLE product_provenance DROP COLUMN submitted_at, DROP COLUMN reviewed_at, DROP COLUMN reviewed_by, DROP COLUMN review_note;

ALTER TABLE crafts DROP COLUMN sort_order;
ALTER TABLE regions DROP COLUMN sort_order, DROP COLUMN region_type;

DROP TRIGGER categories_two_levels ON categories;
DROP FUNCTION sakhi_category_depth();

DROP INDEX products_public_featured_idx;
DROP INDEX products_public_price_idx;
DROP INDEX products_public_published_idx;
CREATE INDEX products_published_idx ON products (published_at DESC) WHERE status = 'ACTIVE';
CREATE INDEX products_price_idx ON products (base_price_minor) WHERE status = 'ACTIVE';
DROP INDEX products_materials_idx;
DROP INDEX products_search_text_trgm_idx;
DROP INDEX products_search_idx;
DROP TRIGGER sellers_refresh_search ON sellers;
DROP TRIGGER regions_refresh_search ON regions;
DROP TRIGGER categories_refresh_search ON categories;
DROP TRIGGER crafts_refresh_search ON crafts;
DROP FUNCTION sakhi_refresh_product_search();
DROP TRIGGER products_search_fields ON products;
DROP FUNCTION sakhi_product_search_fields();
ALTER TABLE products DROP COLUMN search_vector;
ALTER TABLE products ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (
  to_tsvector('simple',
    coalesce(title, '') || ' ' || coalesce(short_description, '') || ' ' ||
    coalesce(colour, '') || ' ' || coalesce(origin_state, ''))
) STORED;
CREATE INDEX products_search_idx ON products USING gin (search_vector);

DROP INDEX inventory_items_low_stock_idx;
CREATE INDEX inventory_items_low_stock_idx ON inventory_items (on_hand) WHERE on_hand <= low_stock_threshold;
DROP TRIGGER inventory_items_changed ON inventory_items;
DROP FUNCTION sakhi_inventory_changed();
DROP TRIGGER product_variants_rollup ON product_variants;
DROP FUNCTION sakhi_variant_changed();
DROP TRIGGER products_rollups ON products;
DROP FUNCTION sakhi_product_rollups();

DROP INDEX product_media_uploaded_by_idx;
ALTER TABLE product_media DROP COLUMN uploaded_by, DROP COLUMN checksum_sha256, DROP COLUMN small_key;
ALTER TABLE product_variants DROP CONSTRAINT product_variants_sku_format;

DROP INDEX products_moderation_queue_idx;
DROP INDEX products_created_by_idx;
DROP INDEX products_reviewed_by_idx;
ALTER TABLE products DROP CONSTRAINT products_featured_has_time;
ALTER TABLE products DROP CONSTRAINT products_archived_has_time;
ALTER TABLE products DROP CONSTRAINT products_made_to_order_lead_time;
ALTER TABLE products
  DROP COLUMN search_text, DROP COLUMN archived_at, DROP COLUMN created_by, DROP COLUMN reviewed_at, DROP COLUMN reviewed_by,
  DROP COLUMN featured_at, DROP COLUMN featured_rank, DROP COLUMN is_featured, DROP COLUMN lead_time_days, DROP COLUMN made_to_order;

ALTER TABLE products DROP CONSTRAINT products_active_requires_approval;
ALTER TABLE products DROP CONSTRAINT products_status_check;
UPDATE products SET status = 'ACTIVE' WHERE status = 'OUT_OF_STOCK';
UPDATE products SET status = 'PENDING_REVIEW' WHERE status = 'APPROVED';
UPDATE products SET status = 'SUSPENDED' WHERE status = 'INACTIVE';
ALTER TABLE products ADD CONSTRAINT products_status_check
  CHECK (status IN ('DRAFT','PENDING_REVIEW','ACTIVE','REJECTED','SUSPENDED','ARCHIVED'));
ALTER TABLE products ADD CONSTRAINT products_active_requires_approval CHECK
  (status <> 'ACTIVE' OR (approved_at IS NOT NULL AND published_at IS NOT NULL));

DROP EXTENSION IF EXISTS pg_trgm;
