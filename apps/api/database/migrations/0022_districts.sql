-- Migration 0022: district master data and the seller-to-district link (client feedback, Phase 4: explore products
-- by district).
--
-- Why: there was no district master. sellers.district is free text typed during onboarding, so the storefront could not
-- list districts or filter products by one without inventing data. States already have a master (regions); districts
-- hang off it (districts.region_id), so no state is duplicated.
--
-- What it adds:
--  * districts: one row per district of a state, with its Hindi name and the other spellings people type (aliases).
--    Rajasthan's 41 current districts are inserted (after the December 2024 reorganisation; to be confirmed by the
--    client). Other states get their districts in a later migration. The Rajasthan region row is created only if it
--    does not exist yet (fresh databases run migrations before the reference seeder); it is never duplicated.
--  * sellers.district_id (nullable): the validated district of a seller. A product's district is its seller's district
--    (seller location). The free-text sellers.district column is kept unchanged as the seller typed it.
--  * sellers.district_source: who set district_id. 'AUTO' (matched from the seller's text) or 'ADMIN' (chosen by an
--    administrator, including an explicit "no district"). Automatic matching never replaces an ADMIN choice.
--  * sakhi_district_key() / sakhi_match_district(): link free text to a district of the seller's state. The text is
--    put in Unicode NFC; case, spaces, punctuation, the nukta and chandrabindu/anusvara differences are ignored, as are
--    the words district, dist., distt, zila and जिला/ज़िला. Hindi names and listed spellings are accepted; nothing is
--    linked when the match is ambiguous.
--  * A trigger that fills district_id when a seller is created or their district/state changes, unless an
--    administrator set the district.
--  * The 'districts' homepage section, HIDDEN: an administrator switches it on in Content > Homepage sections. Its
--    config names the highlighted state ({"state": "rajasthan"}), so another state can be highlighted later.
--
-- Existing data: no existing value is changed. The only write to existing rows fills the NEW district_id column for
-- sellers whose free-text district matches (the updated_at trigger is paused for that one statement, so their
-- timestamps stay as they are). Sellers that do not match stay unlinked until an administrator links them.
--
-- Down: removes the section row, the trigger, the functions, the column and the table. The Rajasthan region row is left
-- in place (it may have existed before, and the reference seeder owns it).

-- migrate:up

CREATE TABLE districts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  region_id   uuid NOT NULL REFERENCES regions(id) ON DELETE RESTRICT,
  slug        text NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name        text NOT NULL CHECK (length(btrim(name)) > 0),
  name_hi     text,
  aliases     text[] NOT NULL DEFAULT '{}',
  sort_order  integer NOT NULL DEFAULT 0,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT districts_region_slug_key UNIQUE (region_id, slug)
);
SELECT sakhi_add_updated_at_trigger('districts');

ALTER TABLE sellers
  ADD COLUMN district_id      uuid REFERENCES districts(id) ON DELETE SET NULL,
  ADD COLUMN district_source  text CHECK (district_source IN ('AUTO','ADMIN'));
CREATE INDEX sellers_district_idx ON sellers (district_id) WHERE district_id IS NOT NULL;

-- Comparable form of a district name: NFC, lower case, nukta dropped and chandrabindu read as anusvara (so ड़ typed
-- precomposed or decomposed, with or without the dot, and बाँसवाड़ा / बांसवाड़ा compare equal), without the words
-- district / dist / distt / zila / zilla / jila / जिला, keeping only letters (Latin and Devanagari).
CREATE FUNCTION sakhi_district_key(value text) RETURNS text AS $$
  SELECT nullif(
    regexp_replace(
      regexp_replace(
        replace(translate(lower(normalize(coalesce(value, ''), NFC)), U&'\0901\093C', U&'\0902'), U&'\091C\093F\0932\093E', ''),
        '\m(district|distt|dist|zila|zilla|jila)\M', '', 'g'),
      '[^a-z\u0900-\u097f]', '', 'g'),
    '')
$$ LANGUAGE sql IMMUTABLE PARALLEL SAFE;

-- The district of a state that free text names, or NULL (no text, no match, or more than one match).
-- The state is the seller's region when set, otherwise the state name they chose.
CREATE FUNCTION sakhi_match_district(p_region_id uuid, p_state text, p_district text) RETURNS uuid AS $$
  SELECT CASE WHEN count(*) = 1 THEN (array_agg(d.id))[1] END
    FROM districts d
    JOIN regions r ON r.id = d.region_id
   WHERE d.is_active
     AND sakhi_district_key(p_district) IS NOT NULL
     AND (r.id = p_region_id OR (p_region_id IS NULL AND lower(r.name) = lower(btrim(p_state))))
     AND (sakhi_district_key(p_district) = sakhi_district_key(d.name)
          OR sakhi_district_key(p_district) = sakhi_district_key(d.name_hi)
          OR EXISTS (SELECT 1 FROM unnest(d.aliases) AS a WHERE sakhi_district_key(a) = sakhi_district_key(p_district)))
$$ LANGUAGE sql STABLE;

-- Automatic linking. A write that sets the district itself (an administrator) wins, and so does an earlier ADMIN choice.
CREATE FUNCTION sakhi_seller_district() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.district_id IS NOT NULL THEN
      NEW.district_source := coalesce(NEW.district_source, 'ADMIN');
    ELSIF NEW.district_source IS DISTINCT FROM 'ADMIN' THEN
      NEW.district_id := sakhi_match_district(NEW.region_id, NEW.state, NEW.district);
      NEW.district_source := CASE WHEN NEW.district_id IS NULL THEN NULL ELSE 'AUTO' END;
    END IF;
  ELSIF NEW.district_id IS NOT DISTINCT FROM OLD.district_id
    AND NEW.district_source IS NOT DISTINCT FROM OLD.district_source
    AND OLD.district_source IS DISTINCT FROM 'ADMIN'
    AND (NEW.district IS DISTINCT FROM OLD.district OR NEW.state IS DISTINCT FROM OLD.state OR NEW.region_id IS DISTINCT FROM OLD.region_id) THEN
    NEW.district_id := sakhi_match_district(NEW.region_id, NEW.state, NEW.district);
    NEW.district_source := CASE WHEN NEW.district_id IS NULL THEN NULL ELSE 'AUTO' END;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER sellers_district_link BEFORE INSERT OR UPDATE OF district, state, region_id ON sellers
  FOR EACH ROW EXECUTE FUNCTION sakhi_seller_district();

-- ---- Reference data --------------------------------------------------------------------------------------------------

INSERT INTO regions (name, slug) VALUES ('Rajasthan', 'rajasthan') ON CONFLICT (slug) DO NOTHING;

INSERT INTO districts (region_id, slug, name, name_hi, aliases, sort_order)
SELECT r.id, v.slug, v.name, v.name_hi, v.aliases, v.sort_order
  FROM regions r
 CROSS JOIN (VALUES
  ('ajmer',            'Ajmer',            'अजमेर',            '{}'::text[],                                   10),
  ('alwar',            'Alwar',            'अलवर',             '{}'::text[],                                   20),
  ('balotra',          'Balotra',          'बालोतरा',          '{}'::text[],                                   30),
  ('banswara',         'Banswara',         'बांसवाड़ा',         '{Banswada}'::text[],                           40),
  ('baran',            'Baran',            'बारां',             '{}'::text[],                                   50),
  ('barmer',           'Barmer',           'बाड़मेर',           '{Badmer}'::text[],                             60),
  ('beawar',           'Beawar',           'ब्यावर',            '{Byawar}'::text[],                             70),
  ('bharatpur',        'Bharatpur',        'भरतपुर',           '{}'::text[],                                   80),
  ('bhilwara',         'Bhilwara',         'भीलवाड़ा',          '{Bhilwada}'::text[],                           90),
  ('bikaner',          'Bikaner',          'बीकानेर',          '{}'::text[],                                  100),
  ('bundi',            'Bundi',            'बूंदी',             '{}'::text[],                                  110),
  ('chittorgarh',      'Chittorgarh',      'चित्तौड़गढ़',        '{Chittaurgarh,Chittor,चितौड़गढ़,चित्तोड़गढ़}'::text[], 120),
  ('churu',            'Churu',            'चूरू',              '{चुरू}'::text[],                              130),
  ('dausa',            'Dausa',            'दौसा',              '{}'::text[],                                  140),
  ('deeg',             'Deeg',             'डीग',               '{Dig}'::text[],                               150),
  ('dholpur',          'Dholpur',          'धौलपुर',           '{Dhaulpur,धोलपुर}'::text[],                  160),
  ('didwana-kuchaman', 'Didwana-Kuchaman', 'डीडवाना-कुचामन',    '{Didwana,Kuchaman,"Kuchaman City"}'::text[],  170),
  ('dungarpur',        'Dungarpur',        'डूंगरपुर',          '{}'::text[],                                  180),
  ('hanumangarh',      'Hanumangarh',      'हनुमानगढ़',         '{}'::text[],                                  190),
  ('jaipur',           'Jaipur',           'जयपुर',            '{}'::text[],                                  200),
  ('jaisalmer',        'Jaisalmer',        'जैसलमेर',          '{}'::text[],                                  210),
  ('jalore',           'Jalore',           'जालोर',            '{Jalor}'::text[],                             220),
  ('jhalawar',         'Jhalawar',         'झालावाड़',          '{Jhalawad}'::text[],                          230),
  ('jhunjhunu',        'Jhunjhunu',        'झुंझुनूं',           '{Jhunjhunun,झुंझुनू}'::text[],                240),
  ('jodhpur',          'Jodhpur',          'जोधपुर',           '{}'::text[],                                  250),
  ('karauli',          'Karauli',          'करौली',            '{Karoli,करोली}'::text[],                      260),
  ('khairthal-tijara', 'Khairthal-Tijara', 'खैरथल-तिजारा',      '{Khairthal,Tijara}'::text[],                  270),
  ('kota',             'Kota',             'कोटा',              '{}'::text[],                                  280),
  ('kotputli-behror',  'Kotputli-Behror',  'कोटपूतली-बहरोड़',    '{Kotputli,Behror,कोटपुतली-बहरोड़}'::text[],     290),
  ('nagaur',           'Nagaur',           'नागौर',            '{Nagore}'::text[],                            300),
  ('pali',             'Pali',             'पाली',              '{}'::text[],                                  310),
  ('phalodi',          'Phalodi',          'फलोदी',            '{}'::text[],                                  320),
  ('pratapgarh',       'Pratapgarh',       'प्रतापगढ़',         '{}'::text[],                                  330),
  ('rajsamand',        'Rajsamand',        'राजसमंद',          '{Rajsamund}'::text[],                         340),
  ('salumbar',         'Salumbar',         'सलूंबर',           '{Salumber}'::text[],                          350),
  ('sawai-madhopur',   'Sawai Madhopur',   'सवाई माधोपुर',      '{}'::text[],                                  360),
  ('sikar',            'Sikar',            'सीकर',             '{}'::text[],                                  370),
  ('sirohi',           'Sirohi',           'सिरोही',            '{}'::text[],                                  380),
  ('sri-ganganagar',   'Sri Ganganagar',   'श्रीगंगानगर',        '{Ganganagar,"Shri Ganganagar",गंगानगर}'::text[], 390),
  ('tonk',             'Tonk',             'टोंक',              '{}'::text[],                                  400),
  ('udaipur',          'Udaipur',          'उदयपुर',           '{}'::text[],                                  410)
 ) AS v(slug, name, name_hi, aliases, sort_order)
 WHERE r.slug = 'rajasthan'
ON CONFLICT (region_id, slug) DO NOTHING;

-- Link existing sellers whose free-text district matches. Only the new columns are written; updated_at is left alone.
ALTER TABLE sellers DISABLE TRIGGER trg_sellers_updated_at;
UPDATE sellers SET district_id = sakhi_match_district(region_id, state, district), district_source = 'AUTO'
 WHERE district_id IS NULL AND district IS NOT NULL AND sakhi_match_district(region_id, state, district) IS NOT NULL;
ALTER TABLE sellers ENABLE TRIGGER trg_sellers_updated_at;

-- The storefront section, placed after "Crafts by region" when that section exists. Hidden until an administrator
-- shows it (Content > Homepage sections); the migration never switches it on. No other section is touched.
INSERT INTO homepage_sections (section_key, title, subtitle, is_visible, sort_order, config)
SELECT 'districts', 'Explore products by district', 'Rajasthan districts first', false,
       coalesce((SELECT sort_order + 5 FROM homepage_sections WHERE section_key = 'regional'), 55),
       '{"state": "rajasthan"}'::jsonb
ON CONFLICT (section_key) DO NOTHING;

-- migrate:down

DELETE FROM homepage_sections WHERE section_key = 'districts';
DROP TRIGGER sellers_district_link ON sellers;
DROP FUNCTION sakhi_seller_district();
DROP FUNCTION sakhi_match_district(uuid, text, text);
DROP FUNCTION sakhi_district_key(text);
DROP INDEX sellers_district_idx;
ALTER TABLE sellers DROP COLUMN district_source, DROP COLUMN district_id;
DROP TABLE districts;
