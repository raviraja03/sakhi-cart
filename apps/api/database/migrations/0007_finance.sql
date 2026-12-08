-- Migration 0007: commission rules, commission ledger, settlements, payouts
-- Commission basis, earning event, hold period and payout schedule are UNAPPROVED business decisions (TRD 18).
-- The schema therefore stores the rule and a snapshot on every entry, and hard-codes no rate.

-- migrate:up

CREATE TABLE commission_rules (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name             text NOT NULL,
  scope            text NOT NULL CHECK (scope IN ('GLOBAL','CATEGORY','SELLER')),
  category_id      uuid REFERENCES categories(id) ON DELETE RESTRICT,
  seller_id        uuid REFERENCES sellers(id) ON DELETE RESTRICT,
  rate_bps         integer NOT NULL CHECK (rate_bps BETWEEN 0 AND 10000),      -- 1000 = 10.00%
  fixed_fee_minor  integer NOT NULL DEFAULT 0 CHECK (fixed_fee_minor >= 0),
  basis            text NOT NULL DEFAULT 'ITEM_PRICE_AFTER_DISCOUNT'
                     CHECK (basis IN ('ITEM_PRICE','ITEM_PRICE_AFTER_DISCOUNT')),
  priority         integer NOT NULL DEFAULT 0,                                  -- higher wins among matching rules
  effective_from   timestamptz NOT NULL,
  effective_to     timestamptz,
  is_active        boolean NOT NULL DEFAULT true,
  created_by       uuid REFERENCES users(id) ON DELETE RESTRICT,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT commission_rules_window CHECK (effective_to IS NULL OR effective_to > effective_from),
  CONSTRAINT commission_rules_scope_target CHECK (
    (scope = 'GLOBAL' AND category_id IS NULL AND seller_id IS NULL) OR
    (scope = 'CATEGORY' AND category_id IS NOT NULL AND seller_id IS NULL) OR
    (scope = 'SELLER' AND seller_id IS NOT NULL AND category_id IS NULL))
);
CREATE INDEX commission_rules_lookup_idx ON commission_rules (scope, is_active, effective_from);
CREATE INDEX commission_rules_seller_idx ON commission_rules (seller_id) WHERE seller_id IS NOT NULL;
CREATE INDEX commission_rules_category_idx ON commission_rules (category_id) WHERE category_id IS NOT NULL;

-- Commission ledger. Corrections are ADJUSTMENT / REVERSAL rows, not edits to amounts.
CREATE TABLE commission_entries (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_item_id     uuid NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
  seller_id         uuid NOT NULL REFERENCES sellers(id) ON DELETE RESTRICT,
  entry_type        text NOT NULL DEFAULT 'EARNING' CHECK (entry_type IN ('EARNING','ADJUSTMENT','REVERSAL')),
  commission_rule_id uuid REFERENCES commission_rules(id) ON DELETE RESTRICT,
  rule_snapshot     jsonb NOT NULL,                    -- rate, basis and fee applied at the time
  gross_minor       integer NOT NULL,                  -- eligible base; negative for reversals
  commission_minor  integer NOT NULL,
  adjustment_minor  integer NOT NULL DEFAULT 0,
  net_minor         integer NOT NULL,                  -- amount owed to the seller
  status            text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ELIGIBLE','SETTLED','VOID')),
  note              text,
  earned_at         timestamptz NOT NULL DEFAULT now(),
  eligible_at       timestamptz,
  created_by        uuid REFERENCES users(id) ON DELETE RESTRICT,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT commission_entries_net_consistent CHECK (net_minor = gross_minor - commission_minor + adjustment_minor),
  CONSTRAINT commission_entries_sign CHECK (
    (entry_type = 'EARNING' AND gross_minor >= 0 AND commission_minor >= 0) OR entry_type <> 'EARNING')
);
CREATE INDEX commission_entries_item_idx ON commission_entries (order_item_id);
CREATE INDEX commission_entries_rule_idx ON commission_entries (commission_rule_id) WHERE commission_rule_id IS NOT NULL;
CREATE INDEX commission_entries_seller_status_idx ON commission_entries (seller_id, status);
-- Only one EARNING entry per order item; later changes are adjustments.
CREATE UNIQUE INDEX commission_entries_one_earning ON commission_entries (order_item_id) WHERE entry_type = 'EARNING';

CREATE TABLE seller_settlements (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_number text NOT NULL UNIQUE,
  seller_id         uuid NOT NULL REFERENCES sellers(id) ON DELETE RESTRICT,
  period_start      date NOT NULL,
  period_end        date NOT NULL,
  gross_minor       bigint NOT NULL DEFAULT 0,
  commission_minor  bigint NOT NULL DEFAULT 0,
  adjustment_minor  bigint NOT NULL DEFAULT 0,
  net_minor         bigint NOT NULL DEFAULT 0,
  status            text NOT NULL DEFAULT 'DRAFT' CHECK (status IN
                      ('DRAFT','PENDING_APPROVAL','APPROVED','PAID','FAILED','CANCELLED')),
  approved_by       uuid REFERENCES users(id) ON DELETE RESTRICT,
  approved_at       timestamptz,
  paid_at           timestamptz,
  payout_reference  text,
  note              text,
  created_by        uuid REFERENCES users(id) ON DELETE RESTRICT,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT seller_settlements_period CHECK (period_end >= period_start),
  CONSTRAINT seller_settlements_net_consistent CHECK (net_minor = gross_minor - commission_minor + adjustment_minor),
  -- Mark-paid requires a recorded approval and payout reference (TRD 9.5, 15.1).
  CONSTRAINT seller_settlements_paid_is_approved CHECK
    (status <> 'PAID' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL AND paid_at IS NOT NULL AND payout_reference IS NOT NULL))
);
CREATE INDEX seller_settlements_seller_idx ON seller_settlements (seller_id, period_end DESC);
CREATE INDEX seller_settlements_status_idx ON seller_settlements (status);
CREATE UNIQUE INDEX seller_settlements_one_per_period ON seller_settlements (seller_id, period_start, period_end)
  WHERE status <> 'CANCELLED';

CREATE TABLE settlement_items (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_id        uuid NOT NULL REFERENCES seller_settlements(id) ON DELETE RESTRICT,
  commission_entry_id  uuid NOT NULL UNIQUE REFERENCES commission_entries(id) ON DELETE RESTRICT,  -- settled at most once
  amount_minor         integer NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX settlement_items_settlement_idx ON settlement_items (settlement_id);

CREATE TABLE payout_transactions (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_id           uuid NOT NULL REFERENCES seller_settlements(id) ON DELETE RESTRICT,
  seller_bank_account_id  uuid NOT NULL REFERENCES seller_bank_accounts(id) ON DELETE RESTRICT,
  amount_minor            bigint NOT NULL CHECK (amount_minor > 0),
  status                  text NOT NULL DEFAULT 'INITIATED' CHECK (status IN
                            ('INITIATED','PROCESSING','COMPLETED','FAILED','REVERSED')),
  provider                text,
  provider_reference      text,
  utr                     text,                  -- bank transfer reference
  failure_reason          text,
  initiated_by            uuid REFERENCES users(id) ON DELETE RESTRICT,
  initiated_at            timestamptz NOT NULL DEFAULT now(),
  completed_at            timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payout_completed_has_timestamp CHECK (status <> 'COMPLETED' OR completed_at IS NOT NULL)
);
CREATE INDEX payout_transactions_settlement_idx ON payout_transactions (settlement_id);
CREATE INDEX payout_transactions_bank_account_idx ON payout_transactions (seller_bank_account_id);
CREATE INDEX payout_transactions_status_idx ON payout_transactions (status);

SELECT sakhi_add_updated_at_trigger('commission_rules');
SELECT sakhi_add_updated_at_trigger('commission_entries');
SELECT sakhi_add_updated_at_trigger('seller_settlements');
SELECT sakhi_add_updated_at_trigger('payout_transactions');

-- migrate:down

DROP TABLE IF EXISTS payout_transactions, settlement_items, seller_settlements, commission_entries,
  commission_rules CASCADE;
