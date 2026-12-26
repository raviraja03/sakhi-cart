-- Client feedback, Phase 5: GI tag authenticity verification.
--
-- Builds on the provenance claims of 0003 / 0011 (product_provenance, provenance_evidence, the verification guard and
-- product_status_history) instead of adding a parallel flow. Additive: no existing row changes.
--
--   * GI details on a claim: the GI's registered name, the registered proprietor, the authorised user and their number,
--     the place of origin and its state. The GI registration or application number stays in reference_code.
--   * valid_until: the claim's evidence is valid until this date (a GI registration or authorised-user certificate is
--     renewed every ten years). A verified claim past this date no longer shows a badge; nothing has to run for that.
--   * Three more statuses, for the review workflow (the existing four keep their meaning):
--       UNVERIFIED            not submitted (a draft)              -> shown as "Not submitted"
--       PENDING               submitted, waiting for a reviewer
--       UNDER_REVIEW          a reviewer has picked it up           (new)
--       CORRECTION_REQUIRED   sent back to the seller with remarks  (new)
--       VERIFIED              approved by a platform reviewer       -> shown as "Approved"
--       REJECTED              not approved, with a reason
--       WITHDRAWN             withdrawn by the seller; kept with its history (new)
--   * Notification events for the seller (submitted, approved, rejected, corrections requested). Their wording is added
--     by the communication seeder and, in production, waits for approval in Settings > Notifications like every template.

-- migrate:up

ALTER TABLE product_provenance
  ADD COLUMN gi_name                    text CHECK (gi_name IS NULL OR length(btrim(gi_name)) BETWEEN 2 AND 200),
  ADD COLUMN gi_proprietor              text CHECK (gi_proprietor IS NULL OR length(btrim(gi_proprietor)) BETWEEN 2 AND 200),
  ADD COLUMN gi_authorised_user         text CHECK (gi_authorised_user IS NULL OR length(btrim(gi_authorised_user)) BETWEEN 2 AND 200),
  ADD COLUMN gi_authorised_user_number  text CHECK (gi_authorised_user_number IS NULL OR length(btrim(gi_authorised_user_number)) BETWEEN 1 AND 80),
  ADD COLUMN origin_place               text CHECK (origin_place IS NULL OR length(btrim(origin_place)) BETWEEN 2 AND 200),
  ADD COLUMN origin_region_id           uuid REFERENCES regions(id) ON DELETE SET NULL,
  ADD COLUMN valid_until                date;

-- GI fields belong to GI claims only.
ALTER TABLE product_provenance ADD CONSTRAINT product_provenance_gi_fields_only_on_gi CHECK (
  provenance_type = 'GI'
  OR (gi_name IS NULL AND gi_proprietor IS NULL AND gi_authorised_user IS NULL AND gi_authorised_user_number IS NULL)
);

ALTER TABLE product_provenance DROP CONSTRAINT product_provenance_verification_status_check;
ALTER TABLE product_provenance ADD CONSTRAINT product_provenance_verification_status_check CHECK (
  verification_status IN ('UNVERIFIED','PENDING','UNDER_REVIEW','CORRECTION_REQUIRED','VERIFIED','REJECTED','WITHDRAWN')
);

-- A rejection and a request for corrections both tell the seller why.
ALTER TABLE product_provenance DROP CONSTRAINT product_provenance_rejected_has_reason;
ALTER TABLE product_provenance ADD CONSTRAINT product_provenance_rejected_has_reason CHECK (
  verification_status NOT IN ('REJECTED','CORRECTION_REQUIRED') OR (review_note IS NOT NULL AND length(btrim(review_note)) > 0)
);

-- The reviewers' queue (GI verification page) and the origin state.
CREATE INDEX product_provenance_review_queue_idx ON product_provenance (provenance_type, verification_status, submitted_at)
  WHERE verification_status IN ('PENDING','UNDER_REVIEW','CORRECTION_REQUIRED');
CREATE INDEX product_provenance_origin_region_idx ON product_provenance (origin_region_id) WHERE origin_region_id IS NOT NULL;

INSERT INTO notification_events (code, name, description, audience, essential, allowed_channels, channels, is_enabled) VALUES
  ('gi_verification.submitted', 'GI verification submitted', 'When a seller submits a product for GI tag verification.', 'SELLER', false, ARRAY['EMAIL','IN_APP'], ARRAY['IN_APP'], true),
  ('gi_verification.approved', 'GI verification approved', 'When the catalogue team approves a GI tag verification. The badge then shows on the product.', 'SELLER', false, ARRAY['EMAIL','IN_APP'], ARRAY['EMAIL','IN_APP'], true),
  ('gi_verification.rejected', 'GI verification rejected', 'When the catalogue team rejects a GI tag verification, with the reason.', 'SELLER', false, ARRAY['EMAIL','IN_APP'], ARRAY['EMAIL','IN_APP'], true),
  ('gi_verification.correction_requested', 'GI verification needs corrections', 'When the catalogue team asks the seller to correct a GI tag verification, with remarks.', 'SELLER', false, ARRAY['EMAIL','IN_APP'], ARRAY['EMAIL','IN_APP'], true)
ON CONFLICT (code) DO NOTHING;

-- migrate:down

-- Approved wording is kept as history by its own guard, so only wording that was never approved is removed, and an event
-- only when no wording refers to it any more.
DELETE FROM notification_templates WHERE code LIKE 'gi\_verification.%' AND status IN ('DRAFT','PENDING_APPROVAL','REJECTED')
  AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.template_id = notification_templates.id);
DELETE FROM notification_events e WHERE e.code LIKE 'gi\_verification.%'
  AND NOT EXISTS (SELECT 1 FROM notification_templates t WHERE t.code = e.code);

DROP INDEX product_provenance_origin_region_idx;
DROP INDEX product_provenance_review_queue_idx;

-- Map the new statuses onto the old ones before the old rules come back.
UPDATE product_provenance SET verification_status = 'PENDING' WHERE verification_status = 'UNDER_REVIEW';
UPDATE product_provenance SET verification_status = 'REJECTED' WHERE verification_status = 'CORRECTION_REQUIRED';
UPDATE product_provenance SET verification_status = 'UNVERIFIED', review_note = NULL WHERE verification_status = 'WITHDRAWN';

ALTER TABLE product_provenance DROP CONSTRAINT product_provenance_rejected_has_reason;
ALTER TABLE product_provenance ADD CONSTRAINT product_provenance_rejected_has_reason
  CHECK (verification_status <> 'REJECTED' OR (review_note IS NOT NULL AND length(btrim(review_note)) > 0));
ALTER TABLE product_provenance DROP CONSTRAINT product_provenance_verification_status_check;
ALTER TABLE product_provenance ADD CONSTRAINT product_provenance_verification_status_check
  CHECK (verification_status IN ('UNVERIFIED','PENDING','VERIFIED','REJECTED'));
ALTER TABLE product_provenance DROP CONSTRAINT product_provenance_gi_fields_only_on_gi;
ALTER TABLE product_provenance
  DROP COLUMN valid_until,
  DROP COLUMN origin_region_id,
  DROP COLUMN origin_place,
  DROP COLUMN gi_authorised_user_number,
  DROP COLUMN gi_authorised_user,
  DROP COLUMN gi_proprietor,
  DROP COLUMN gi_name;
