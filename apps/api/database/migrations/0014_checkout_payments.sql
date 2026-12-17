-- Migration 0014: production checkout and payments.
--  - Prices are GST-INCLUSIVE (the client's decision). `tax_minor` on orders, seller orders and items stays the tax ADDED on
--    top (0 with inclusive pricing), so the existing total checks keep their meaning; the GST contained in the price is
--    recorded separately in `tax_included_minor`, with the rate used per item.
--  - GST rate per category (basis points, 1800 = 18%); a subcategory without its own rate uses its parent's, then the
--    tax.default_gst_rate_bp setting.
--  - Unpaid orders hold stock until `payment_due_at`; a sweeper cancels them afterwards (after asking the gateway).
--  - Payments record the attempt number and the provider's own status; refunds record who started them and the last
--    provider error, and can be retried.

-- migrate:up
ALTER TABLE categories ADD COLUMN gst_rate_bp integer CHECK (gst_rate_bp IS NULL OR gst_rate_bp BETWEEN 0 AND 2800);

ALTER TABLE orders
  ADD COLUMN tax_included_minor integer NOT NULL DEFAULT 0 CHECK (tax_included_minor >= 0),
  ADD COLUMN payment_due_at     timestamptz,
  ADD COLUMN pricing            jsonb;                  -- the server's price breakdown shown to the customer
ALTER TABLE seller_orders ADD COLUMN tax_included_minor integer NOT NULL DEFAULT 0 CHECK (tax_included_minor >= 0);
ALTER TABLE order_items
  ADD COLUMN tax_included_minor integer NOT NULL DEFAULT 0 CHECK (tax_included_minor >= 0),
  ADD COLUMN gst_rate_bp        integer CHECK (gst_rate_bp IS NULL OR gst_rate_bp BETWEEN 0 AND 2800);
CREATE INDEX orders_unpaid_due_idx ON orders (payment_due_at) WHERE status = 'PENDING_PAYMENT';

ALTER TABLE payments
  ADD COLUMN attempt          integer NOT NULL DEFAULT 1 CHECK (attempt >= 1),
  ADD COLUMN provider_status  text,
  ADD COLUMN last_checked_at  timestamptz;
CREATE INDEX payments_open_idx ON payments (created_at) WHERE status IN ('CREATED','PENDING','AUTHORIZED');

ALTER TABLE refunds
  ADD COLUMN initiated_by  text NOT NULL DEFAULT 'STAFF' CHECK (initiated_by IN ('STAFF','CUSTOMER','SYSTEM')),
  ADD COLUMN attempts      integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  ADD COLUMN last_error    text;
CREATE INDEX refunds_processing_idx ON refunds (updated_at) WHERE status IN ('APPROVED','PROCESSING');

-- A refund can never exceed what was captured on its payment (checked again in the service, under a lock).
CREATE FUNCTION sakhi_refund_within_payment() RETURNS trigger AS $$
DECLARE
  captured integer;
  committed integer;
BEGIN
  IF NEW.status IN ('REJECTED','FAILED') THEN RETURN NEW; END IF;
  SELECT CASE WHEN status = 'CAPTURED' THEN amount_minor ELSE 0 END INTO captured FROM payments WHERE id = NEW.payment_id;
  SELECT coalesce(sum(amount_minor), 0) INTO committed FROM refunds
   WHERE payment_id = NEW.payment_id AND id <> NEW.id AND status NOT IN ('REJECTED','FAILED');
  IF committed + NEW.amount_minor > coalesce(captured, 0) THEN
    RAISE EXCEPTION 'refunds would exceed the captured amount of payment %', NEW.payment_id USING ERRCODE = 'check_violation',
      CONSTRAINT = 'refunds_within_captured';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER refunds_within_payment BEFORE INSERT OR UPDATE OF amount_minor, status, payment_id ON refunds
  FOR EACH ROW EXECUTE FUNCTION sakhi_refund_within_payment();

-- migrate:down
DROP TRIGGER refunds_within_payment ON refunds;
DROP FUNCTION sakhi_refund_within_payment();
DROP INDEX refunds_processing_idx;
ALTER TABLE refunds DROP COLUMN last_error, DROP COLUMN attempts, DROP COLUMN initiated_by;
DROP INDEX payments_open_idx;
ALTER TABLE payments DROP COLUMN last_checked_at, DROP COLUMN provider_status, DROP COLUMN attempt;
DROP INDEX orders_unpaid_due_idx;
ALTER TABLE order_items DROP COLUMN gst_rate_bp, DROP COLUMN tax_included_minor;
ALTER TABLE seller_orders DROP COLUMN tax_included_minor;
ALTER TABLE orders DROP COLUMN pricing, DROP COLUMN payment_due_at, DROP COLUMN tax_included_minor;
ALTER TABLE categories DROP COLUMN gst_rate_bp;
