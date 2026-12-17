-- Migration 0015: seller dashboard (fulfilment by the seller, seller-started refunds, store images).
--  - A seller order records when it was packed (ready to ship) and, when cancelled, when, why and by whom.
--  - A refund can be started by the SELLER (cancelling items it cannot supply); the amount follows from the items.
--  - Tracking links must be https (the seller types them; they are shown to the customer).
--  - sellers.logo_key / cover_key already exist (0002); store images now use them (media keys under sellers/<id>/).

-- migrate:up
ALTER TABLE seller_orders
  ADD COLUMN packed_at            timestamptz,
  ADD COLUMN cancelled_at         timestamptz,
  ADD COLUMN cancellation_reason  text,
  ADD COLUMN cancelled_by         text CHECK (cancelled_by IS NULL OR cancelled_by IN ('CUSTOMER','SELLER','STAFF','SYSTEM'));

ALTER TABLE refunds DROP CONSTRAINT refunds_initiated_by_check;
ALTER TABLE refunds ADD CONSTRAINT refunds_initiated_by_check CHECK (initiated_by IN ('STAFF','CUSTOMER','SYSTEM','SELLER'));

-- NOT VALID: enforced for every new or changed row without failing on older manual entries.
ALTER TABLE shipments ADD CONSTRAINT shipments_tracking_url_https CHECK (tracking_url IS NULL OR tracking_url ~ '^https://') NOT VALID;

-- Seller reports and the dashboard read a seller's items by product and by order.
CREATE INDEX order_items_seller_product_idx ON order_items (seller_id, product_id);
CREATE INDEX commission_entries_seller_earned_idx ON commission_entries (seller_id, earned_at DESC);

-- migrate:down
DROP INDEX commission_entries_seller_earned_idx;
DROP INDEX order_items_seller_product_idx;
ALTER TABLE shipments DROP CONSTRAINT shipments_tracking_url_https;
UPDATE refunds SET initiated_by = 'STAFF' WHERE initiated_by = 'SELLER';
ALTER TABLE refunds DROP CONSTRAINT refunds_initiated_by_check;
ALTER TABLE refunds ADD CONSTRAINT refunds_initiated_by_check CHECK (initiated_by IN ('STAFF','CUSTOMER','SYSTEM'));
ALTER TABLE seller_orders DROP COLUMN cancelled_by, DROP COLUMN cancellation_reason, DROP COLUMN cancelled_at, DROP COLUMN packed_at;
