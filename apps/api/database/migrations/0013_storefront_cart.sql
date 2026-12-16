-- Migration 0013: storefront cart. Guest carts are found by the hash of an HttpOnly cookie and expire after a period
-- of inactivity; this index lets the clean-up job find them. (One ACTIVE cart per customer is already enforced by
-- carts_one_active_per_user from 0004.)

-- migrate:up
CREATE INDEX carts_guest_expiry_idx ON carts (expires_at) WHERE user_id IS NULL AND status = 'ACTIVE';

-- migrate:down
DROP INDEX carts_guest_expiry_idx;
