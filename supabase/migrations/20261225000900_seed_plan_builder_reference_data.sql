-- =============================================================================
-- Migration: 20261225000900_seed_plan_builder_reference_data.sql
-- Purpose:
--   Idempotent seed of shared reference catalogs only (NO fake gyms, users,
--   or membership plans):
--   1. Common ISO currencies (including EGP).
--   2. System customer types.
--   3. System membership entitlement categories + link existing 9
--      membership_benefit_types rows via category_id.
-- Dependencies: 20261225000100_plan_builder_catalogs.sql
-- =============================================================================

BEGIN;

-- 1. Common ISO 4217 currencies (including EGP)
INSERT INTO public.currencies (code, name, symbol, decimal_places, is_active)
VALUES
  ('EGP', 'Egyptian Pound',      'EGP', 2, true),
  ('USD', 'US Dollar',           '$',   2, true),
  ('EUR', 'Euro',                '€',   2, true),
  ('GBP', 'British Pound',       '£',   2, true),
  ('SAR', 'Saudi Riyal',         'SAR', 2, true),
  ('AED', 'UAE Dirham',          'AED', 2, true),
  ('KWD', 'Kuwaiti Dinar',       'KWD', 3, true),
  ('QAR', 'Qatari Riyal',        'QAR', 2, true),
  ('BHD', 'Bahraini Dinar',      'BHD', 3, true),
  ('OMR', 'Omani Rial',          'OMR', 3, true),
  ('JOD', 'Jordanian Dinar',     'JOD', 3, true)
ON CONFLICT (code) DO NOTHING;

-- 2. System customer types (organization_id IS NULL, is_system = true)
INSERT INTO public.customer_types (organization_id, code, name, description, is_system, is_active, sort_order)
SELECT NULL, v.code, v.name, v.description, true, true, v.sort_order
FROM (
  VALUES
    ('individual', 'Individual', 'Standard individual retail gym member',           10),
    ('student',    'Student',    'Verified student eligible for student plans',     20),
    ('corporate',  'Corporate',  'Corporate partner or company-sponsored member',   30),
    ('family',     'Family',     'Family household member under family plans',      40),
    ('employee',   'Employee',   'Internal staff or trainer membership',            50),
    ('vip',        'VIP',        'Priority or VIP tier member',                     60)
) AS v(code, name, description, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM public.customer_types ct
  WHERE ct.organization_id IS NULL AND ct.code = v.code
);

-- 3. System membership entitlement categories
INSERT INTO public.membership_entitlement_categories (organization_id, code, name, description, sort_order, is_system, is_active)
SELECT NULL, v.code, v.name, v.description, v.sort_order, true, true
FROM (
  VALUES
    ('gym_access',        'Access',            'Floor, visit, and branch access privileges',    10),
    ('class_access',      'Classes',           'Group fitness and studio class entitlements',   20),
    ('guest_pass',        'Guest Passes',      'Member guest invitation allowances',            30),
    ('personal_training', 'Personal Training', 'One-on-one or small-group PT entitlements',     40),
    ('freeze_days',       'Freeze Allowances', 'Subscription freeze count and day allowances',  50),
    ('facility_access',   'Facilities',        'Pool, sauna, steam, and specialty facilities',  60),
    ('service_access',    'Services',          'Add-on wellness, locker, or coaching services', 70)
) AS v(code, name, description, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM public.membership_entitlement_categories c
  WHERE c.organization_id IS NULL AND c.code = v.code
);

-- 4. Link existing membership_benefit_types rows to normalized categories (only where category_id IS NULL)
UPDATE public.membership_benefit_types bt
SET category_id = c.id
FROM public.membership_entitlement_categories c
WHERE bt.category_id IS NULL
  AND c.organization_id IS NULL
  AND c.code = bt.category;

COMMIT;
