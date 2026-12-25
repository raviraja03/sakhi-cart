-- Migration 0021: Hindi and English banner text, and a call-to-action label (client feedback, Phase 3: homepage carousel).
--
-- The existing columns keep their meaning and data: title, subtitle and alt_text hold the English text (or whatever an
-- admin typed before this migration), so every existing banner shows exactly as before. The new *_hi columns hold the
-- Hindi text; cta_label / cta_label_hi hold the button wording (the storefront falls back to its own "Shop now" wording
-- when both are empty). The storefront shows the visitor's language and falls back to the other language when a field
-- is empty in that language.
--
-- title stops being required on its own so that a banner can be written in Hindi only; a banner still needs a heading
-- in at least one language (banners_has_title). Every existing row already has a title, so the check holds for them.
--
-- The phone image needs no change: banners.mobile_image_key has existed since migration 0008.
--
-- No data is changed on the way up. On the way down, a banner that has only a Hindi heading gets that heading copied
-- into title before title becomes required again, so no heading is lost; the Hindi and call-to-action columns are
-- then dropped.

-- migrate:up
ALTER TABLE banners
  ADD COLUMN title_hi      text,
  ADD COLUMN subtitle_hi   text,
  ADD COLUMN alt_text_hi   text,
  ADD COLUMN cta_label     text,
  ADD COLUMN cta_label_hi  text;

ALTER TABLE banners ALTER COLUMN title DROP NOT NULL;
ALTER TABLE banners ADD CONSTRAINT banners_has_title CHECK (title IS NOT NULL OR title_hi IS NOT NULL);

-- migrate:down
UPDATE banners SET title = title_hi WHERE title IS NULL;
ALTER TABLE banners DROP CONSTRAINT IF EXISTS banners_has_title;
ALTER TABLE banners ALTER COLUMN title SET NOT NULL;
ALTER TABLE banners
  DROP COLUMN IF EXISTS cta_label_hi,
  DROP COLUMN IF EXISTS cta_label,
  DROP COLUMN IF EXISTS alt_text_hi,
  DROP COLUMN IF EXISTS subtitle_hi,
  DROP COLUMN IF EXISTS title_hi;
