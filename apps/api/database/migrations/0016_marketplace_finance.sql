-- Migration 0016: marketplace financial management (Milestone 2, Phase 8).
--
-- Commission rules are versioned and need a second person's approval. Once decided, a rule's terms never change: a new
-- version replaces it from a later date. Rates, basis, hold period, settlement cycle, minimum payout and who funds
-- platform coupons stay configuration (TRD 18): nothing here hard-codes a rate.
--
-- The seller ledger (commission_entries) becomes append-only. Amounts and references are fixed at insert; only the
-- lifecycle status moves forward (PENDING -> ELIGIBLE -> SETTLED). Corrections are new rows:
--   EARNING     a delivered item: gross (list price x qty), seller-funded discount, platform-funded discount, commission
--   SHIPPING    the delivery charge passed to the seller who shipped the parcel (when the setting says so)
--   REFUND      a refund on an earned item, as negative amounts in proportion to the refunded value (partial refunds)
--   ADJUSTMENT  a manual credit or debit by finance, with a reason and the person who made it
--   REVERSAL    cancels one adjustment, once
--   net = gross - discount - commission + adjustment; platform earning = commission - platform discount.
--
-- Settlements: PENDING_APPROVAL -> APPROVED (by someone other than the generator) -> PROCESSING (payout sent) -> PAID,
-- or FAILED (payout failed; can be sent again or cancelled), REJECTED (reason required) and CANCELLED. Rejected and
-- cancelled settlements keep their lines as history; the lines are released so the entries can be settled again.
-- Payouts: at most one open or completed payout per settlement, unique bank references (UTR), reconciliation references.

-- migrate:up

-- ---- Commission rules: versions and approval --------------------------------------------------------------------------
ALTER TABLE commission_rules
  ADD COLUMN status            text NOT NULL DEFAULT 'PENDING_APPROVAL'
                                 CHECK (status IN ('PENDING_APPROVAL','ACTIVE','REJECTED','RETIRED')),
  ADD COLUMN replaces_rule_id  uuid REFERENCES commission_rules(id) ON DELETE RESTRICT,
  ADD COLUMN approved_by       uuid REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN approved_at       timestamptz,
  ADD COLUMN decision_note     text,
  ADD COLUMN retired_by        uuid REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN retired_at        timestamptz;
-- Rules created before approvals existed were already in use: they count as approved when they were created.
UPDATE commission_rules SET status = CASE WHEN is_active THEN 'ACTIVE' ELSE 'RETIRED' END,
                            approved_at = created_at,
                            retired_at = CASE WHEN is_active THEN NULL ELSE updated_at END;
DROP INDEX commission_rules_lookup_idx;
ALTER TABLE commission_rules DROP COLUMN is_active;
CREATE INDEX commission_rules_lookup_idx ON commission_rules (scope, status, effective_from);
CREATE INDEX commission_rules_replaces_idx ON commission_rules (replaces_rule_id) WHERE replaces_rule_id IS NOT NULL;

ALTER TABLE commission_rules DROP CONSTRAINT commission_rules_basis_check;
ALTER TABLE commission_rules ADD CONSTRAINT commission_rules_basis_check
  CHECK (basis IN ('ITEM_PRICE','ITEM_PRICE_AFTER_DISCOUNT','ITEM_PRICE_EXCL_GST'));
ALTER TABLE commission_rules ADD CONSTRAINT commission_rules_decided CHECK (
  (status <> 'ACTIVE' OR approved_at IS NOT NULL) AND
  (status <> 'REJECTED' OR (decision_note IS NOT NULL AND length(btrim(decision_note)) > 0)) AND
  (approved_by IS NULL OR created_by IS NULL OR approved_by <> created_by));

-- A decided rule keeps its terms; it may only be ended (its end brought forward) or retired.
CREATE FUNCTION sakhi_commission_rule_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'PENDING_APPROVAL' THEN
      RAISE EXCEPTION 'commission rule % has been decided and is kept as history; it cannot be deleted', OLD.id
        USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status <> 'PENDING_APPROVAL' AND
     (NEW.name, NEW.scope, NEW.category_id, NEW.seller_id, NEW.rate_bps, NEW.fixed_fee_minor, NEW.basis, NEW.priority,
      NEW.effective_from, NEW.replaces_rule_id, NEW.created_by, NEW.created_at, NEW.approved_by, NEW.approved_at)
     IS DISTINCT FROM
     (OLD.name, OLD.scope, OLD.category_id, OLD.seller_id, OLD.rate_bps, OLD.fixed_fee_minor, OLD.basis, OLD.priority,
      OLD.effective_from, OLD.replaces_rule_id, OLD.created_by, OLD.created_at, OLD.approved_by, OLD.approved_at) THEN
    RAISE EXCEPTION 'commission rule terms are fixed once decided; propose a new version instead'
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.effective_to IS DISTINCT FROM OLD.effective_to AND OLD.status <> 'PENDING_APPROVAL' AND
     (OLD.status <> 'ACTIVE' OR NEW.effective_to IS NULL OR (OLD.effective_to IS NOT NULL AND NEW.effective_to > OLD.effective_to)) THEN
    RAISE EXCEPTION 'an approved commission rule can only be ended earlier, never extended or reopened'
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'PENDING_APPROVAL' AND NEW.status IN ('ACTIVE','REJECTED')) OR
       (OLD.status = 'ACTIVE' AND NEW.status = 'RETIRED')) THEN
    RAISE EXCEPTION 'a commission rule cannot go from % to %', OLD.status, NEW.status
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_commission_rules_guard BEFORE UPDATE OR DELETE ON commission_rules
  FOR EACH ROW EXECUTE FUNCTION sakhi_commission_rule_guard();

-- ---- Seller ledger ---------------------------------------------------------------------------------------------------
ALTER TABLE commission_entries ALTER COLUMN order_item_id DROP NOT NULL;
ALTER TABLE commission_entries
  ADD COLUMN order_id                uuid REFERENCES orders(id) ON DELETE RESTRICT,
  ADD COLUMN seller_order_id         uuid REFERENCES seller_orders(id) ON DELETE RESTRICT,
  ADD COLUMN refund_id               uuid REFERENCES refunds(id) ON DELETE RESTRICT,
  ADD COLUMN reverses_entry_id       uuid REFERENCES commission_entries(id) ON DELETE RESTRICT,
  ADD COLUMN discount_minor          integer NOT NULL DEFAULT 0,     -- discount the seller funds (lowers the seller's share)
  ADD COLUMN platform_discount_minor integer NOT NULL DEFAULT 0,     -- discount the platform funds (seller still paid on it)
  ADD COLUMN commission_base_minor   integer NOT NULL DEFAULT 0,     -- the amount the rate was applied to
  ADD COLUMN adjustment_kind         text CHECK (adjustment_kind IS NULL OR adjustment_kind IN
                                       ('CORRECTION','REFUND_RECOVERY','SHIPPING','PENALTY','GOODWILL','OTHER')),
  ADD COLUMN reason                  text;
UPDATE commission_entries e SET order_id = i.order_id, seller_order_id = i.seller_order_id, commission_base_minor = e.gross_minor
  FROM order_items i WHERE i.id = e.order_item_id;

ALTER TABLE commission_entries DROP CONSTRAINT commission_entries_entry_type_check;
ALTER TABLE commission_entries ADD CONSTRAINT commission_entries_entry_type_check
  CHECK (entry_type IN ('EARNING','SHIPPING','REFUND','ADJUSTMENT','REVERSAL'));
ALTER TABLE commission_entries DROP CONSTRAINT commission_entries_net_consistent;
ALTER TABLE commission_entries ADD CONSTRAINT commission_entries_net_consistent
  CHECK (net_minor = gross_minor - discount_minor - commission_minor + adjustment_minor);
ALTER TABLE commission_entries DROP CONSTRAINT commission_entries_sign;
-- NOT VALID: enforced for every new row; entries written before this migration are left as they were.
ALTER TABLE commission_entries ADD CONSTRAINT commission_entries_shape CHECK (
  (entry_type = 'EARNING' AND order_item_id IS NOT NULL AND seller_order_id IS NOT NULL AND gross_minor >= 0 AND discount_minor >= 0
     AND platform_discount_minor >= 0 AND commission_minor >= 0 AND adjustment_minor = 0 AND discount_minor + platform_discount_minor <= gross_minor)
  OR (entry_type = 'SHIPPING' AND order_item_id IS NULL AND seller_order_id IS NOT NULL AND gross_minor > 0 AND discount_minor = 0
     AND platform_discount_minor = 0 AND commission_minor >= 0 AND adjustment_minor = 0)
  OR (entry_type = 'REFUND' AND order_item_id IS NOT NULL AND refund_id IS NOT NULL AND gross_minor < 0 AND discount_minor <= 0
     AND platform_discount_minor <= 0 AND commission_minor <= 0 AND adjustment_minor = 0)
  OR (entry_type IN ('ADJUSTMENT','REVERSAL') AND gross_minor = 0 AND discount_minor = 0 AND platform_discount_minor = 0
     AND commission_minor = 0 AND adjustment_minor <> 0 AND created_by IS NOT NULL AND reason IS NOT NULL AND length(btrim(reason)) >= 5
     AND (entry_type = 'ADJUSTMENT' OR reverses_entry_id IS NOT NULL))
) NOT VALID;

CREATE INDEX commission_entries_order_idx ON commission_entries (order_id) WHERE order_id IS NOT NULL;
CREATE INDEX commission_entries_seller_order_idx ON commission_entries (seller_order_id) WHERE seller_order_id IS NOT NULL;
CREATE INDEX commission_entries_refund_idx ON commission_entries (refund_id) WHERE refund_id IS NOT NULL;
CREATE INDEX commission_entries_reverses_idx ON commission_entries (reverses_entry_id) WHERE reverses_entry_id IS NOT NULL;
CREATE INDEX commission_entries_type_created_idx ON commission_entries (entry_type, created_at DESC);
-- One shipping credit per seller order, one refund line per refund and item, one reversal per adjustment.
CREATE UNIQUE INDEX commission_entries_one_shipping ON commission_entries (seller_order_id) WHERE entry_type = 'SHIPPING';
CREATE UNIQUE INDEX commission_entries_one_refund_line ON commission_entries (refund_id, order_item_id) WHERE entry_type = 'REFUND';
CREATE UNIQUE INDEX commission_entries_one_reversal ON commission_entries (reverses_entry_id) WHERE entry_type = 'REVERSAL';

CREATE FUNCTION sakhi_ledger_entry_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'commission_entries is append-only; DELETE is not allowed' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF (NEW.order_item_id, NEW.order_id, NEW.seller_order_id, NEW.seller_id, NEW.entry_type, NEW.commission_rule_id, NEW.rule_snapshot,
      NEW.gross_minor, NEW.discount_minor, NEW.platform_discount_minor, NEW.commission_base_minor, NEW.commission_minor,
      NEW.adjustment_minor, NEW.net_minor, NEW.earned_at, NEW.eligible_at, NEW.refund_id, NEW.reverses_entry_id,
      NEW.adjustment_kind, NEW.reason, NEW.note, NEW.created_by, NEW.created_at)
     IS DISTINCT FROM
     (OLD.order_item_id, OLD.order_id, OLD.seller_order_id, OLD.seller_id, OLD.entry_type, OLD.commission_rule_id, OLD.rule_snapshot,
      OLD.gross_minor, OLD.discount_minor, OLD.platform_discount_minor, OLD.commission_base_minor, OLD.commission_minor,
      OLD.adjustment_minor, OLD.net_minor, OLD.earned_at, OLD.eligible_at, OLD.refund_id, OLD.reverses_entry_id,
      OLD.adjustment_kind, OLD.reason, OLD.note, OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'commission_entries is append-only: amounts and references cannot change; record an adjustment instead'
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'PENDING' AND NEW.status = 'ELIGIBLE') OR (OLD.status = 'ELIGIBLE' AND NEW.status = 'SETTLED')) THEN
    RAISE EXCEPTION 'a ledger entry cannot go from % to %', OLD.status, NEW.status USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_commission_entries_guard BEFORE UPDATE OR DELETE ON commission_entries
  FOR EACH ROW EXECUTE FUNCTION sakhi_ledger_entry_guard();

-- ---- Settlements -----------------------------------------------------------------------------------------------------
CREATE SEQUENCE settlement_number_seq START 100001;
ALTER TABLE seller_settlements DROP CONSTRAINT seller_settlements_status_check;
ALTER TABLE seller_settlements ADD CONSTRAINT seller_settlements_status_check CHECK (status IN
  ('DRAFT','PENDING_APPROVAL','APPROVED','REJECTED','PROCESSING','PAID','FAILED','CANCELLED'));
ALTER TABLE seller_settlements
  ADD COLUMN discount_minor           bigint NOT NULL DEFAULT 0,
  ADD COLUMN refund_minor             bigint NOT NULL DEFAULT 0,      -- refunded value deducted (positive)
  ADD COLUMN platform_discount_minor  bigint NOT NULL DEFAULT 0,
  ADD COLUMN platform_earning_minor   bigint NOT NULL DEFAULT 0,
  ADD COLUMN entry_count              integer NOT NULL DEFAULT 0,
  ADD COLUMN terms                    jsonb,                          -- the finance settings in force when generated
  ADD COLUMN rejected_by              uuid REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN rejected_at              timestamptz,
  ADD COLUMN rejection_reason         text,
  ADD COLUMN cancelled_by             uuid REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN cancelled_at             timestamptz;
UPDATE seller_settlements s SET entry_count = (SELECT count(*) FROM settlement_items si WHERE si.settlement_id = s.id);
ALTER TABLE seller_settlements DROP CONSTRAINT seller_settlements_net_consistent;
ALTER TABLE seller_settlements ADD CONSTRAINT seller_settlements_net_consistent
  CHECK (net_minor = gross_minor - discount_minor - commission_minor - refund_minor + adjustment_minor);
ALTER TABLE seller_settlements ADD CONSTRAINT seller_settlements_decisions CHECK (
  (status NOT IN ('APPROVED','PROCESSING','PAID','FAILED') OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)) AND
  (status <> 'REJECTED' OR (rejected_at IS NOT NULL AND rejection_reason IS NOT NULL AND length(btrim(rejection_reason)) > 0)) AND
  (approved_by IS NULL OR created_by IS NULL OR approved_by <> created_by));
DROP INDEX seller_settlements_one_per_period;
CREATE UNIQUE INDEX seller_settlements_one_per_period ON seller_settlements (seller_id, period_start, period_end)
  WHERE status NOT IN ('CANCELLED','REJECTED');

CREATE FUNCTION sakhi_settlement_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'seller_settlements is append-only; DELETE is not allowed' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF (NEW.settlement_number, NEW.seller_id, NEW.period_start, NEW.period_end, NEW.gross_minor, NEW.discount_minor, NEW.commission_minor,
      NEW.refund_minor, NEW.adjustment_minor, NEW.net_minor, NEW.platform_discount_minor, NEW.platform_earning_minor, NEW.entry_count,
      NEW.terms, NEW.created_by, NEW.created_at)
     IS DISTINCT FROM
     (OLD.settlement_number, OLD.seller_id, OLD.period_start, OLD.period_end, OLD.gross_minor, OLD.discount_minor, OLD.commission_minor,
      OLD.refund_minor, OLD.adjustment_minor, OLD.net_minor, OLD.platform_discount_minor, OLD.platform_earning_minor, OLD.entry_count,
      OLD.terms, OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'settlement amounts are fixed once generated; reject it and generate a new one'
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF (OLD.approved_by IS NOT NULL AND NEW.approved_by IS DISTINCT FROM OLD.approved_by) OR
     (OLD.paid_at IS NOT NULL AND NEW.paid_at IS DISTINCT FROM OLD.paid_at) OR
     (OLD.payout_reference IS NOT NULL AND NEW.payout_reference IS DISTINCT FROM OLD.payout_reference) THEN
    RAISE EXCEPTION 'a recorded approval or payment cannot be changed' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'DRAFT' AND NEW.status IN ('PENDING_APPROVAL','APPROVED','REJECTED','CANCELLED')) OR
       (OLD.status = 'PENDING_APPROVAL' AND NEW.status IN ('APPROVED','REJECTED','CANCELLED')) OR
       (OLD.status = 'APPROVED' AND NEW.status IN ('PROCESSING','CANCELLED')) OR
       (OLD.status = 'PROCESSING' AND NEW.status IN ('PAID','FAILED')) OR
       (OLD.status = 'FAILED' AND NEW.status IN ('PROCESSING','CANCELLED'))) THEN
    RAISE EXCEPTION 'a settlement cannot go from % to %', OLD.status, NEW.status USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_seller_settlements_guard BEFORE UPDATE OR DELETE ON seller_settlements
  FOR EACH ROW EXECUTE FUNCTION sakhi_settlement_guard();

-- Settlement lines stay as history; a rejected or cancelled settlement releases them (active = false).
ALTER TABLE settlement_items ADD COLUMN active boolean NOT NULL DEFAULT true;
ALTER TABLE settlement_items DROP CONSTRAINT settlement_items_commission_entry_id_key;
CREATE INDEX settlement_items_entry_idx ON settlement_items (commission_entry_id);
CREATE UNIQUE INDEX settlement_items_entry_once ON settlement_items (commission_entry_id) WHERE active;

CREATE FUNCTION sakhi_settlement_item_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'settlement_items is append-only; DELETE is not allowed' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF (NEW.settlement_id, NEW.commission_entry_id, NEW.amount_minor, NEW.created_at)
       IS DISTINCT FROM (OLD.settlement_id, OLD.commission_entry_id, OLD.amount_minor, OLD.created_at)
     OR (NEW.active AND NOT OLD.active) THEN
    RAISE EXCEPTION 'settlement_items is append-only: a line can only be released' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_settlement_items_guard BEFORE UPDATE OR DELETE ON settlement_items
  FOR EACH ROW EXECUTE FUNCTION sakhi_settlement_item_guard();

-- ---- Payouts ---------------------------------------------------------------------------------------------------------
ALTER TABLE payout_transactions
  ADD COLUMN attempt             integer NOT NULL DEFAULT 1 CHECK (attempt >= 1),
  ADD COLUMN idempotency_key     text,
  ADD COLUMN bank_snapshot       jsonb,              -- bank name, holder, last 4 digits and IFSC paid to
  ADD COLUMN completed_by        uuid REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN failed_at           timestamptz,
  ADD COLUMN reconciled_at       timestamptz,
  ADD COLUMN reconciled_by       uuid REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN reconciliation_ref  text;               -- bank statement line or batch the payout was matched to
CREATE UNIQUE INDEX payout_transactions_idempotency ON payout_transactions (idempotency_key) WHERE idempotency_key IS NOT NULL;
-- Never two live payouts for one settlement, and never one bank transfer recorded against two payouts.
CREATE UNIQUE INDEX payout_transactions_one_live ON payout_transactions (settlement_id) WHERE status IN ('INITIATED','PROCESSING','COMPLETED');
CREATE UNIQUE INDEX payout_transactions_utr_unique ON payout_transactions (utr) WHERE utr IS NOT NULL;
CREATE UNIQUE INDEX payout_transactions_provider_ref_unique ON payout_transactions (provider, provider_reference) WHERE provider_reference IS NOT NULL;
ALTER TABLE payout_transactions ADD CONSTRAINT payout_transactions_outcome CHECK (
  (status <> 'COMPLETED' OR utr IS NOT NULL) AND
  (status <> 'FAILED' OR (failure_reason IS NOT NULL AND length(btrim(failure_reason)) > 0 AND failed_at IS NOT NULL)) AND
  (reconciled_at IS NULL OR status = 'COMPLETED'));

CREATE FUNCTION sakhi_payout_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payout_transactions is append-only; DELETE is not allowed' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF (NEW.settlement_id, NEW.seller_bank_account_id, NEW.amount_minor, NEW.provider, NEW.attempt, NEW.idempotency_key, NEW.bank_snapshot,
      NEW.initiated_by, NEW.initiated_at, NEW.created_at)
     IS DISTINCT FROM
     (OLD.settlement_id, OLD.seller_bank_account_id, OLD.amount_minor, OLD.provider, OLD.attempt, OLD.idempotency_key, OLD.bank_snapshot,
      OLD.initiated_by, OLD.initiated_at, OLD.created_at)
     OR (OLD.utr IS NOT NULL AND NEW.utr IS DISTINCT FROM OLD.utr)
     OR (OLD.provider_reference IS NOT NULL AND NEW.provider_reference IS DISTINCT FROM OLD.provider_reference)
     OR (OLD.reconciled_at IS NOT NULL AND (NEW.reconciled_at, NEW.reconciled_by, NEW.reconciliation_ref)
                                            IS DISTINCT FROM (OLD.reconciled_at, OLD.reconciled_by, OLD.reconciliation_ref)) THEN
    RAISE EXCEPTION 'payout_transactions is append-only: a payout''s amount, account and references cannot change'
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'INITIATED' AND NEW.status IN ('PROCESSING','COMPLETED','FAILED')) OR
       (OLD.status = 'PROCESSING' AND NEW.status IN ('COMPLETED','FAILED')) OR
       (OLD.status = 'COMPLETED' AND NEW.status = 'REVERSED')) THEN
    RAISE EXCEPTION 'a payout cannot go from % to %', OLD.status, NEW.status USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_payout_transactions_guard BEFORE UPDATE OR DELETE ON payout_transactions
  FOR EACH ROW EXECUTE FUNCTION sakhi_payout_guard();

-- migrate:down

DROP TRIGGER trg_payout_transactions_guard ON payout_transactions;
DROP FUNCTION sakhi_payout_guard();
ALTER TABLE payout_transactions DROP CONSTRAINT payout_transactions_outcome;
DROP INDEX payout_transactions_provider_ref_unique;
DROP INDEX payout_transactions_utr_unique;
DROP INDEX payout_transactions_one_live;
DROP INDEX payout_transactions_idempotency;
ALTER TABLE payout_transactions DROP COLUMN reconciliation_ref, DROP COLUMN reconciled_by, DROP COLUMN reconciled_at, DROP COLUMN failed_at,
  DROP COLUMN completed_by, DROP COLUMN bank_snapshot, DROP COLUMN idempotency_key, DROP COLUMN attempt;

DROP TRIGGER trg_settlement_items_guard ON settlement_items;
DROP FUNCTION sakhi_settlement_item_guard();
DELETE FROM settlement_items WHERE NOT active;
DROP INDEX settlement_items_entry_once;
DROP INDEX settlement_items_entry_idx;
ALTER TABLE settlement_items ADD CONSTRAINT settlement_items_commission_entry_id_key UNIQUE (commission_entry_id);
ALTER TABLE settlement_items DROP COLUMN active;

DROP TRIGGER trg_seller_settlements_guard ON seller_settlements;
DROP FUNCTION sakhi_settlement_guard();
DROP INDEX seller_settlements_one_per_period;
CREATE UNIQUE INDEX seller_settlements_one_per_period ON seller_settlements (seller_id, period_start, period_end) WHERE status <> 'CANCELLED';
ALTER TABLE seller_settlements DROP CONSTRAINT seller_settlements_decisions;
ALTER TABLE seller_settlements DROP CONSTRAINT seller_settlements_net_consistent;
UPDATE seller_settlements SET status = CASE status WHEN 'REJECTED' THEN 'CANCELLED' WHEN 'PROCESSING' THEN 'APPROVED' ELSE status END,
  gross_minor = gross_minor - discount_minor - refund_minor;
ALTER TABLE seller_settlements ADD CONSTRAINT seller_settlements_net_consistent CHECK (net_minor = gross_minor - commission_minor + adjustment_minor);
ALTER TABLE seller_settlements DROP COLUMN cancelled_at, DROP COLUMN cancelled_by, DROP COLUMN rejection_reason, DROP COLUMN rejected_at,
  DROP COLUMN rejected_by, DROP COLUMN terms, DROP COLUMN entry_count, DROP COLUMN platform_earning_minor, DROP COLUMN platform_discount_minor,
  DROP COLUMN refund_minor, DROP COLUMN discount_minor;
ALTER TABLE seller_settlements DROP CONSTRAINT seller_settlements_status_check;
ALTER TABLE seller_settlements ADD CONSTRAINT seller_settlements_status_check CHECK (status IN
  ('DRAFT','PENDING_APPROVAL','APPROVED','PAID','FAILED','CANCELLED'));
DROP SEQUENCE settlement_number_seq;

DROP TRIGGER trg_commission_entries_guard ON commission_entries;
DROP FUNCTION sakhi_ledger_entry_guard();
DELETE FROM settlement_items WHERE commission_entry_id IN (SELECT id FROM commission_entries WHERE entry_type NOT IN ('EARNING','ADJUSTMENT','REVERSAL') OR order_item_id IS NULL);
DELETE FROM commission_entries WHERE entry_type = 'REVERSAL' OR entry_type NOT IN ('EARNING','ADJUSTMENT') OR order_item_id IS NULL;
DROP INDEX commission_entries_one_reversal;
DROP INDEX commission_entries_one_refund_line;
DROP INDEX commission_entries_one_shipping;
DROP INDEX commission_entries_type_created_idx;
DROP INDEX commission_entries_reverses_idx;
DROP INDEX commission_entries_refund_idx;
DROP INDEX commission_entries_seller_order_idx;
DROP INDEX commission_entries_order_idx;
ALTER TABLE commission_entries DROP CONSTRAINT commission_entries_shape;
ALTER TABLE commission_entries DROP CONSTRAINT commission_entries_net_consistent;
UPDATE commission_entries SET gross_minor = gross_minor - discount_minor;
ALTER TABLE commission_entries ADD CONSTRAINT commission_entries_net_consistent CHECK (net_minor = gross_minor - commission_minor + adjustment_minor);
ALTER TABLE commission_entries ADD CONSTRAINT commission_entries_sign CHECK (
  (entry_type = 'EARNING' AND gross_minor >= 0 AND commission_minor >= 0) OR entry_type <> 'EARNING');
ALTER TABLE commission_entries DROP CONSTRAINT commission_entries_entry_type_check;
ALTER TABLE commission_entries ADD CONSTRAINT commission_entries_entry_type_check CHECK (entry_type IN ('EARNING','ADJUSTMENT','REVERSAL'));
ALTER TABLE commission_entries DROP COLUMN reason, DROP COLUMN adjustment_kind, DROP COLUMN commission_base_minor, DROP COLUMN platform_discount_minor,
  DROP COLUMN discount_minor, DROP COLUMN reverses_entry_id, DROP COLUMN refund_id, DROP COLUMN seller_order_id, DROP COLUMN order_id;
ALTER TABLE commission_entries ALTER COLUMN order_item_id SET NOT NULL;

DROP TRIGGER trg_commission_rules_guard ON commission_rules;
DROP FUNCTION sakhi_commission_rule_guard();
ALTER TABLE commission_rules DROP CONSTRAINT commission_rules_decided;
DELETE FROM commission_rules r WHERE r.status IN ('PENDING_APPROVAL','REJECTED') AND NOT EXISTS (SELECT 1 FROM commission_entries e WHERE e.commission_rule_id = r.id)
  AND NOT EXISTS (SELECT 1 FROM commission_rules v WHERE v.replaces_rule_id = r.id);
ALTER TABLE commission_rules ADD COLUMN is_active boolean NOT NULL DEFAULT true;
UPDATE commission_rules SET is_active = (status = 'ACTIVE');
ALTER TABLE commission_rules DROP CONSTRAINT commission_rules_basis_check;
UPDATE commission_rules SET basis = 'ITEM_PRICE_AFTER_DISCOUNT' WHERE basis = 'ITEM_PRICE_EXCL_GST';
ALTER TABLE commission_rules ADD CONSTRAINT commission_rules_basis_check CHECK (basis IN ('ITEM_PRICE','ITEM_PRICE_AFTER_DISCOUNT'));
DROP INDEX commission_rules_replaces_idx;
DROP INDEX commission_rules_lookup_idx;
ALTER TABLE commission_rules DROP COLUMN retired_at, DROP COLUMN retired_by, DROP COLUMN decision_note, DROP COLUMN approved_at,
  DROP COLUMN approved_by, DROP COLUMN replaces_rule_id, DROP COLUMN status;
CREATE INDEX commission_rules_lookup_idx ON commission_rules (scope, is_active, effective_from);
