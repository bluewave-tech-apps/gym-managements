-- =============================================================================
-- Migration 20261223000100: Geography Lookups, Membership Settings Ext, Member Code Sequence
-- Rollback:
--   DROP FUNCTION IF EXISTS app_security.next_member_code(uuid);
--   DROP TABLE IF EXISTS public.organization_member_sequences, public.geo_cities, public.geo_governorates, public.geo_countries CASCADE;
-- =============================================================================

BEGIN;

-- 1. Geography lookup tables (Egypt + GCC/MENA starter set, EN/AR) -----------
CREATE TABLE IF NOT EXISTS public.geo_countries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  iso_code char(2) NOT NULL UNIQUE,
  name_en text NOT NULL,
  name_ar text NOT NULL,
  phone_dial_code text NOT NULL,
  national_id_pattern text,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT geo_countries_iso_chk CHECK (iso_code ~ '^[A-Z]{2}$'),
  CONSTRAINT geo_countries_dial_chk CHECK (phone_dial_code ~ '^\+[0-9]{1,4}$')
);

COMMENT ON TABLE public.geo_countries IS 'Reusable ISO-3166 alpha-2 country lookup (EN/AR names, dial codes, optional national ID regex).';
COMMENT ON COLUMN public.geo_countries.national_id_pattern IS 'Optional POSIX regex pattern for country-specific national ID validation.';

CREATE TRIGGER trg_geo_countries_updated_at
  BEFORE UPDATE ON public.geo_countries
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

CREATE TABLE IF NOT EXISTS public.geo_governorates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  country_id uuid NOT NULL REFERENCES public.geo_countries(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name_en text NOT NULL,
  name_ar text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT geo_governorates_country_code_key UNIQUE (country_id, code)
);

CREATE INDEX IF NOT EXISTS idx_geo_governorates_country
  ON public.geo_governorates (country_id, sort_order);

COMMENT ON TABLE public.geo_governorates IS 'Governorates / provinces / emirates lookup scoped to geo_countries.';

CREATE TRIGGER trg_geo_governorates_updated_at
  BEFORE UPDATE ON public.geo_governorates
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

CREATE TABLE IF NOT EXISTS public.geo_cities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  governorate_id uuid NOT NULL REFERENCES public.geo_governorates(id) ON DELETE RESTRICT,
  name_en text NOT NULL,
  name_ar text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT geo_cities_gov_name_key UNIQUE (governorate_id, name_en)
);

CREATE INDEX IF NOT EXISTS idx_geo_cities_gov
  ON public.geo_cities (governorate_id, sort_order);

COMMENT ON TABLE public.geo_cities IS 'Cities / districts lookup scoped to geo_governorates.';

CREATE TRIGGER trg_geo_cities_updated_at
  BEFORE UPDATE ON public.geo_cities
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- Seed Egypt + GCC/MENA starter countries
INSERT INTO public.geo_countries (iso_code, name_en, name_ar, phone_dial_code, national_id_pattern, sort_order) VALUES
  ('EG', 'Egypt', 'مصر', '+20', '^[23][0-9]{13}$', 10),
  ('SA', 'Saudi Arabia', 'المملكة العربية السعودية', '+966', '^[12][0-9]{9}$', 20),
  ('AE', 'United Arab Emirates', 'الإمارات العربية المتحدة', '+971', '^784[0-9]{12}$', 30),
  ('KW', 'Kuwait', 'الكويت', '+965', '^[0-9]{12}$', 40),
  ('QA', 'Qatar', 'قطر', '+974', '^[0-9]{11}$', 50),
  ('BH', 'Bahrain', 'البحرين', '+973', '^[0-9]{9}$', 60),
  ('OM', 'Oman', 'عُمان', '+968', '^[0-9]{8,9}$', 70),
  ('JO', 'Jordan', 'الأردن', '+962', '^[0-9]{10}$', 80),
  ('MA', 'Morocco', 'المغرب', '+212', NULL, 90),
  ('TN', 'Tunisia', 'تونس', '+216', '^[0-9]{8}$', 100),
  ('LB', 'Lebanon', 'لبنان', '+961', NULL, 110),
  ('IQ', 'Iraq', 'العراق', '+964', NULL, 120)
ON CONFLICT (iso_code) DO NOTHING;

-- Seed all 27 Egyptian governorates
INSERT INTO public.geo_governorates (country_id, code, name_en, name_ar, sort_order)
SELECT c.id, v.code, v.name_en, v.name_ar, v.sort_order
FROM public.geo_countries c
CROSS JOIN (VALUES
  ('CAI', 'Cairo', 'القاهرة', 10),
  ('GIZ', 'Giza', 'الجيزة', 20),
  ('ALX', 'Alexandria', 'الإسكندرية', 30),
  ('DKH', 'Dakahlia', 'الدقهلية', 40),
  ('SHR', 'Sharqia', 'الشرقية', 50),
  ('QLY', 'Qalyubia', 'القليوبية', 60),
  ('GHR', 'Gharbia', 'الغربية', 70),
  ('MNF', 'Monufia', 'المنوفية', 80),
  ('BHR', 'Beheira', 'البحيرة', 90),
  ('KFS', 'Kafr El Sheikh', 'كفر الشيخ', 100),
  ('DMT', 'Damietta', 'دمياط', 110),
  ('PTS', 'Port Said', 'بورسعيد', 120),
  ('ISM', 'Ismailia', 'الإسماعيلية', 130),
  ('SUZ', 'Suez', 'السويس', 140),
  ('FYM', 'Fayoum', 'الفيوم', 150),
  ('BNS', 'Beni Suef', 'بني سويف', 160),
  ('MNY', 'Minya', 'المنيا', 170),
  ('ASY', 'Asyut', 'أسيوط', 180),
  ('SHG', 'Sohag', 'سوهاج', 190),
  ('QNA', 'Qena', 'قنا', 200),
  ('LXR', 'Luxor', 'الأقصر', 210),
  ('ASN', 'Aswan', 'أسوان', 220),
  ('RDS', 'Red Sea', 'البحر الأحمر', 230),
  ('MTR', 'Matrouh', 'مطروح', 240),
  ('NVL', 'New Valley', 'الوادي الجديد', 250),
  ('NSN', 'North Sinai', 'شمال سيناء', 260),
  ('SSN', 'South Sinai', 'جنوب سيناء', 270)
) AS v(code, name_en, name_ar, sort_order)
WHERE c.iso_code = 'EG'
ON CONFLICT (country_id, code) DO NOTHING;

-- Seed starter regions/emirates for GCC/MENA
INSERT INTO public.geo_governorates (country_id, code, name_en, name_ar, sort_order)
SELECT c.id, v.code, v.name_en, v.name_ar, v.sort_order
FROM (VALUES
  ('SA', 'RUH', 'Riyadh', 'الرياض', 10),
  ('SA', 'JED', 'Makkah', 'مكة المكرمة', 20),
  ('SA', 'EP', 'Eastern Province', 'المنطقة الشرقية', 30),
  ('SA', 'MED', 'Madinah', 'المدينة المنورة', 40),
  ('AE', 'DXB', 'Dubai', 'دبي', 10),
  ('AE', 'AUH', 'Abu Dhabi', 'أبوظبي', 20),
  ('AE', 'SHJ', 'Sharjah', 'الشارقة', 30),
  ('KW', 'KWI', 'Al Asimah', 'العاصمة', 10),
  ('KW', 'HAW', 'Hawalli', 'حولي', 20),
  ('QA', 'DOH', 'Doha', 'الدوحة', 10),
  ('BH', 'CAP', 'Capital', 'العاصمة', 10),
  ('OM', 'MCT', 'Muscat', 'مسقط', 10),
  ('JO', 'AMM', 'Amman', 'عمّان', 10),
  ('MA', 'CAS', 'Casablanca-Settat', 'الدار البيضاء - سطات', 10),
  ('TN', 'TUN', 'Tunis', 'تونس', 10),
  ('LB', 'BEY', 'Beirut', 'بيروت', 10),
  ('IQ', 'BGW', 'Baghdad', 'بغداد', 10)
) AS v(iso_code, code, name_en, name_ar, sort_order)
JOIN public.geo_countries c ON c.iso_code = v.iso_code
ON CONFLICT (country_id, code) DO NOTHING;

-- Seed major cities (Egypt + starter GCC/MENA)
INSERT INTO public.geo_cities (governorate_id, name_en, name_ar, sort_order)
SELECT g.id, v.name_en, v.name_ar, v.sort_order
FROM (VALUES
  ('EG', 'CAI', 'Nasr City', 'مدينة نصر', 10),
  ('EG', 'CAI', 'New Cairo', 'القاهرة الجديدة', 20),
  ('EG', 'CAI', 'Maadi', 'المعادي', 30),
  ('EG', 'CAI', 'Heliopolis', 'مصر الجديدة', 40),
  ('EG', 'CAI', 'Zamalek', 'الزمالك', 50),
  ('EG', 'CAI', 'Downtown Cairo', 'وسط البلد', 60),
  ('EG', 'CAI', 'Shoubra', 'شبرا', 70),
  ('EG', 'GIZ', 'Sheikh Zayed', 'الشيخ زايد', 10),
  ('EG', 'GIZ', '6th of October', 'السادس من أكتوبر', 20),
  ('EG', 'GIZ', 'Dokki', 'الدقي', 30),
  ('EG', 'GIZ', 'Mohandessin', 'المهندسين', 40),
  ('EG', 'GIZ', 'Haram', 'الهرم', 50),
  ('EG', 'ALX', 'Smouha', 'سموحة', 10),
  ('EG', 'ALX', 'Sidi Gaber', 'سيدي جابر', 20),
  ('EG', 'ALX', 'Miami', 'ميامي', 30),
  ('EG', 'ALX', 'Gleem', 'جليم', 40),
  ('EG', 'DKH', 'Mansoura', 'المنصورة', 10),
  ('EG', 'SHR', 'Zagazig', 'الزقازيق', 10),
  ('EG', 'SHR', '10th of Ramadan', 'العاشر من رمضان', 20),
  ('EG', 'QLY', 'Banha', 'بنها', 10),
  ('EG', 'GHR', 'Tanta', 'طنطا', 10),
  ('EG', 'PTS', 'Port Said', 'بورسعيد', 10),
  ('EG', 'ISM', 'Ismailia', 'الإسماعيلية', 10),
  ('EG', 'SUZ', 'Suez', 'السويس', 10),
  ('EG', 'RDS', 'Hurghada', 'الغردقة', 10),
  ('EG', 'SSN', 'Sharm El Sheikh', 'شرم الشيخ', 10),
  ('EG', 'LXR', 'Luxor', 'الأقصر', 10),
  ('EG', 'ASN', 'Aswan', 'أسوان', 10),
  ('SA', 'RUH', 'Riyadh', 'الرياض', 10),
  ('SA', 'JED', 'Jeddah', 'جدة', 10),
  ('SA', 'JED', 'Makkah', 'مكة المكرمة', 20),
  ('SA', 'EP', 'Dammam', 'الدمام', 10),
  ('SA', 'EP', 'Khobar', 'الخبر', 20),
  ('SA', 'MED', 'Madinah', 'المدينة المنورة', 10),
  ('AE', 'DXB', 'Dubai', 'دبي', 10),
  ('AE', 'AUH', 'Abu Dhabi', 'أبوظبي', 10),
  ('AE', 'SHJ', 'Sharjah', 'الشارقة', 10),
  ('KW', 'KWI', 'Kuwait City', 'مدينة الكويت', 10),
  ('KW', 'HAW', 'Salmiya', 'السالمية', 10),
  ('QA', 'DOH', 'Doha', 'الدوحة', 10),
  ('BH', 'CAP', 'Manama', 'المنامة', 10),
  ('OM', 'MCT', 'Muscat', 'مسقط', 10),
  ('JO', 'AMM', 'Amman', 'عمّان', 10),
  ('MA', 'CAS', 'Casablanca', 'الدار البيضاء', 10),
  ('TN', 'TUN', 'Tunis', 'تونس', 10),
  ('LB', 'BEY', 'Beirut', 'بيروت', 10),
  ('IQ', 'BGW', 'Baghdad', 'بغداد', 10)
) AS v(iso_code, gov_code, name_en, name_ar, sort_order)
JOIN public.geo_countries c ON c.iso_code = v.iso_code
JOIN public.geo_governorates g ON g.country_id = c.id AND g.code = v.gov_code
ON CONFLICT (governorate_id, name_en) DO NOTHING;

-- 2. Extend public.membership_settings with Members Management policies ---------
ALTER TABLE public.membership_settings
  ADD COLUMN IF NOT EXISTS auto_generate_member_code boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS member_code_format text NOT NULL DEFAULT '{PREFIX}-{SEQ:6}',
  ADD COLUMN IF NOT EXISTS require_date_of_birth boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS require_profile_photo boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS duplicate_detection_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS allow_shared_phones boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS guardian_required_for_minors boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS minor_age_threshold integer NOT NULL DEFAULT 18,
  ADD COLUMN IF NOT EXISTS medical_profile_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS member_agreement_required boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS privacy_consent_required boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS enable_member_tags boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS enable_member_notes boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS enable_import boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS enable_export boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS enable_member_merge boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS default_country_code char(2) NOT NULL DEFAULT 'EG';

ALTER TABLE public.membership_settings
  DROP CONSTRAINT IF EXISTS ms_member_code_format_chk,
  DROP CONSTRAINT IF EXISTS ms_minor_age_chk,
  DROP CONSTRAINT IF EXISTS ms_default_country_chk;

ALTER TABLE public.membership_settings
  ADD CONSTRAINT ms_member_code_format_chk
    CHECK (member_code_format ~ '^[A-Z0-9_\-\{\}:]{5,40}$' AND position('{SEQ' in member_code_format) > 0),
  ADD CONSTRAINT ms_minor_age_chk CHECK (minor_age_threshold BETWEEN 12 AND 25),
  ADD CONSTRAINT ms_default_country_chk CHECK (default_country_code ~ '^[A-Z]{2}$');

COMMENT ON COLUMN public.membership_settings.member_code_format IS 'Template supporting {PREFIX}, {YYYY}, {MM}, and {SEQ:n} (e.g. {PREFIX}-{SEQ:6}).';
COMMENT ON COLUMN public.membership_settings.allow_shared_phones IS 'When true, shared phone numbers trigger warnings instead of hard blocking registration.';
COMMENT ON COLUMN public.membership_settings.medical_profile_enabled IS 'Enables optional restricted medical profile section (still requires members.view_medical).';
COMMENT ON COLUMN public.membership_settings.minor_age_threshold IS 'Age below which guardian information & consent are required when guardian_required_for_minors is true.';

-- Update guard_member_duplicates() so allow_shared_phones & duplicate_detection_enabled are respected
CREATE OR REPLACE FUNCTION app_security.guard_member_duplicates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_phone_policy text := 'block';
  v_natid_policy text := 'block';
  v_req_natid boolean := false;
  v_dup_enabled boolean := true;
  v_allow_shared boolean := true;
BEGIN
  SELECT
    COALESCE(ms.duplicate_phone_policy, 'block'),
    COALESCE(ms.duplicate_national_id_policy, 'block'),
    COALESCE(ms.require_national_id, false),
    COALESCE(ms.duplicate_detection_enabled, true),
    COALESCE(ms.allow_shared_phones, true)
  INTO v_phone_policy, v_natid_policy, v_req_natid, v_dup_enabled, v_allow_shared
  FROM public.membership_settings ms
  WHERE ms.organization_id = NEW.organization_id;

  IF v_req_natid AND (NEW.national_id IS NULL OR btrim(NEW.national_id) = '') THEN
    RAISE EXCEPTION 'National ID is required by organization policy'
      USING ERRCODE = '23514';
  END IF;

  IF NOT v_dup_enabled THEN
    RETURN NEW;
  END IF;

  -- Skip duplicate enforcement on archived/merged records
  IF NEW.status = 'archived' THEN
    RETURN NEW;
  END IF;

  IF NOT v_allow_shared
     AND v_phone_policy = 'block'
     AND NEW.primary_phone IS NOT NULL
     AND btrim(NEW.primary_phone) <> '' THEN
    IF EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.organization_id = NEW.organization_id
        AND m.id IS DISTINCT FROM NEW.id
        AND m.status <> 'archived'
        AND m.primary_phone = NEW.primary_phone
    ) THEN
      RAISE EXCEPTION 'A member with this primary phone already exists'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  IF v_natid_policy = 'block'
     AND NEW.national_id IS NOT NULL
     AND btrim(NEW.national_id) <> '' THEN
    IF EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.organization_id = NEW.organization_id
        AND m.id IS DISTINCT FROM NEW.id
        AND m.status <> 'archived'
        AND m.national_id = NEW.national_id
    ) THEN
      RAISE EXCEPTION 'A member with this national ID already exists'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_member_duplicates() FROM PUBLIC;

-- 3. Concurrency-safe per-organization sequential member code counter ---------
CREATE TABLE IF NOT EXISTS public.organization_member_sequences (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE RESTRICT,
  last_value bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT oms_last_value_chk CHECK (last_value >= 0)
);

COMMENT ON TABLE public.organization_member_sequences IS 'Atomic per-organization counter used by app_security.next_member_code() for concurrency-safe sequential member numbers.';

CREATE OR REPLACE FUNCTION app_security.next_member_code(p_org_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_prefix text := 'MEM';
  v_format text := '{PREFIX}-{SEQ:6}';
  v_next bigint;
  v_pad integer := 6;
  v_pad_match text[];
  v_seq_token text;
  v_code text;
  v_attempts integer := 0;
BEGIN
  IF p_org_id IS NULL THEN
    RAISE EXCEPTION 'organization_id is required' USING ERRCODE = '22023';
  END IF;

  SELECT
    COALESCE(ms.member_code_prefix, 'MEM'),
    COALESCE(ms.member_code_format, '{PREFIX}-{SEQ:6}')
  INTO v_prefix, v_format
  FROM public.membership_settings ms
  WHERE ms.organization_id = p_org_id;

  LOOP
    v_attempts := v_attempts + 1;
    IF v_attempts > 100 THEN
      RAISE EXCEPTION 'Could not allocate unique member code after 100 attempts'
        USING ERRCODE = '55000';
    END IF;

    INSERT INTO public.organization_member_sequences (organization_id, last_value, updated_at)
    VALUES (p_org_id, 1, now())
    ON CONFLICT (organization_id)
    DO UPDATE SET
      last_value = public.organization_member_sequences.last_value + 1,
      updated_at = now()
    RETURNING last_value INTO v_next;

    v_pad_match := regexp_match(v_format, '\{SEQ:([0-9]+)\}');
    IF v_pad_match IS NOT NULL THEN
      v_pad := GREATEST(1, LEAST(12, v_pad_match[1]::integer));
      v_seq_token := '{SEQ:' || v_pad_match[1] || '}';
    ELSE
      v_pad := 6;
      v_seq_token := '{SEQ}';
    END IF;

    v_code := v_format;
    v_code := replace(v_code, '{PREFIX}', v_prefix);
    v_code := replace(v_code, '{YYYY}', to_char(now() AT TIME ZONE 'UTC', 'YYYY'));
    v_code := replace(v_code, '{MM}', to_char(now() AT TIME ZONE 'UTC', 'MM'));
    v_code := replace(v_code, v_seq_token, lpad(v_next::text, v_pad, '0'));
    v_code := left(v_code, 32);

    IF NOT EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.organization_id = p_org_id
        AND m.member_number = v_code
    ) THEN
      RETURN v_code;
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION app_security.next_member_code(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_security.next_member_code(uuid) TO service_role, postgres;

COMMIT;
