-- =============================================================================
-- Migration: 20261225000100_plan_builder_catalogs.sql
-- Purpose:
--   1. Add shared `currencies` reference catalog.
--   2. Add hybrid `customer_types` catalog (system + org-specific).
--   3. Add hybrid `membership_entitlement_categories` catalog and link existing
--      `membership_benefit_types` via nullable `category_id` FK.
--   4. Add `branches.is_main_branch` (unique active main branch per org).
--   5. Add `membership_settings.require_membership_plan_approval` (default false).
-- Dependencies: organizations, branches, membership_settings, membership_benefit_types,
--               app_security.set_updated_at()
-- =============================================================================

BEGIN;

-- 1. Currencies catalog (shared reference data)
CREATE TABLE IF NOT EXISTS public.currencies (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code           char(3) NOT NULL,
  name           text NOT NULL,
  symbol         text NOT NULL,
  decimal_places integer NOT NULL DEFAULT 2,
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT currencies_code_key UNIQUE (code),
  CONSTRAINT currencies_code_iso_chk CHECK (code ~ '^[A-Z]{3}$'),
  CONSTRAINT currencies_name_len_chk CHECK (char_length(btrim(name)) BETWEEN 2 AND 80),
  CONSTRAINT currencies_symbol_len_chk CHECK (char_length(btrim(symbol)) BETWEEN 1 AND 12),
  CONSTRAINT currencies_decimal_places_chk CHECK (decimal_places BETWEEN 0 AND 4)
);

DROP TRIGGER IF EXISTS trg_currencies_updated_at ON public.currencies;
CREATE TRIGGER trg_currencies_updated_at
  BEFORE UPDATE ON public.currencies
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- 2. Customer types catalog (hybrid: NULL organization_id = system catalog)
CREATE TABLE IF NOT EXISTS public.customer_types (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  code            text NOT NULL,
  name            text NOT NULL,
  description     text NULL,
  is_system       boolean NOT NULL DEFAULT false,
  is_active       boolean NOT NULL DEFAULT true,
  sort_order      integer NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_types_code_fmt_chk CHECK (code ~ '^[a-z][a-z0-9_]{1,49}$'),
  CONSTRAINT customer_types_name_len_chk CHECK (char_length(btrim(name)) BETWEEN 2 AND 100),
  CONSTRAINT customer_types_system_org_chk CHECK (
    (is_system = true AND organization_id IS NULL) OR
    (is_system = false AND organization_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_types_scope_code
  ON public.customer_types (COALESCE(organization_id, '00000000-0000-0000-0000-000000000000'::uuid), code);

DROP TRIGGER IF EXISTS trg_customer_types_updated_at ON public.customer_types;
CREATE TRIGGER trg_customer_types_updated_at
  BEFORE UPDATE ON public.customer_types
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- 3. Membership entitlement categories (hybrid: NULL organization_id = system catalog)
CREATE TABLE IF NOT EXISTS public.membership_entitlement_categories (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  code            text NOT NULL,
  name            text NOT NULL,
  description     text NULL,
  sort_order      integer NOT NULL DEFAULT 0,
  is_system       boolean NOT NULL DEFAULT false,
  is_active       boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mec_code_fmt_chk CHECK (code ~ '^[a-z][a-z0-9_]{1,49}$'),
  CONSTRAINT mec_name_len_chk CHECK (char_length(btrim(name)) BETWEEN 2 AND 100),
  CONSTRAINT mec_system_org_chk CHECK (
    (is_system = true AND organization_id IS NULL) OR
    (is_system = false AND organization_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_mec_scope_code
  ON public.membership_entitlement_categories (COALESCE(organization_id, '00000000-0000-0000-0000-000000000000'::uuid), code);

DROP TRIGGER IF EXISTS trg_mec_updated_at ON public.membership_entitlement_categories;
CREATE TRIGGER trg_mec_updated_at
  BEFORE UPDATE ON public.membership_entitlement_categories
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- Link existing membership_benefit_types to normalized categories without removing existing category text column
ALTER TABLE public.membership_benefit_types
  ADD COLUMN IF NOT EXISTS category_id uuid NULL REFERENCES public.membership_entitlement_categories(id) ON DELETE SET NULL;

-- 4. Branches: optional main branch flag with partial unique index (at most 1 active main branch per org)
ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS is_main_branch boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS uq_branches_one_main_per_org
  ON public.branches (organization_id)
  WHERE is_main_branch = true AND archived_at IS NULL;

-- 5. Membership settings: configurable membership plan approval workflow (default false)
ALTER TABLE public.membership_settings
  ADD COLUMN IF NOT EXISTS require_membership_plan_approval boolean NOT NULL DEFAULT false;

COMMIT;
