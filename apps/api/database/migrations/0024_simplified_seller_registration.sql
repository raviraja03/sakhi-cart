-- Client feedback, Phase 6: simplified seller registration.
--
-- Sign-up now asks only for the seller name, mobile number, state and district. Everything else (group or enterprise
-- name, seller type, e-mail, password, address, story, documents, bank) can be added later on the application page.
-- What a seller needs before SUBMITTING the application and before an administrator can APPROVE it is unchanged
-- (onboarding/rules.js completion(), review.service.js approveApplication()).
--
--   * sellers.seller_type may be empty while the application is a DRAFT. A check keeps it required for every other
--     verification status, so a submitted, approved or rejected application always has a type, as before.
--     (display_name stays NOT NULL: it starts as the seller name.)
--   * sellers.district_source gains 'SELLER': the seller chose the district from the district master (migration 0022)
--     at sign-up or on the application page. Like 'AUTO' it is not an administrator's decision, so the existing link
--     trigger treats it the same way (only 'ADMIN' is protected from automatic re-linking).
--
-- Existing data: no row changes. Every existing seller has a type, so the new check holds.
--
-- Down: a draft without a type gets 'OTHER' (the column becomes NOT NULL again) and 'SELLER' becomes 'AUTO'. Those are
-- the only writes; timestamps are left alone.

-- migrate:up

ALTER TABLE sellers ALTER COLUMN seller_type DROP NOT NULL;
ALTER TABLE sellers ADD CONSTRAINT sellers_type_required_after_draft
  CHECK (seller_type IS NOT NULL OR verification_status = 'DRAFT');

ALTER TABLE sellers DROP CONSTRAINT sellers_district_source_check;
ALTER TABLE sellers ADD CONSTRAINT sellers_district_source_check
  CHECK (district_source IN ('AUTO','ADMIN','SELLER'));

-- migrate:down

ALTER TABLE sellers DISABLE TRIGGER trg_sellers_updated_at;
UPDATE sellers SET district_source = 'AUTO' WHERE district_source = 'SELLER';
UPDATE sellers SET seller_type = 'OTHER' WHERE seller_type IS NULL;
ALTER TABLE sellers ENABLE TRIGGER trg_sellers_updated_at;

ALTER TABLE sellers DROP CONSTRAINT sellers_district_source_check;
ALTER TABLE sellers ADD CONSTRAINT sellers_district_source_check CHECK (district_source IN ('AUTO','ADMIN'));

ALTER TABLE sellers DROP CONSTRAINT sellers_type_required_after_draft;
ALTER TABLE sellers ALTER COLUMN seller_type SET NOT NULL;
