-- =============================================================================
-- Migration 0017: Membership Benefit Types, Plans, Plan Benefits & Plan Branches
-- Rollback: DROP TABLE IF EXISTS public.membership_plan_branches,
--   public.membership_plan_benefits, public.membership_plans,
--   public.membership_benefit_types CASCADE;
-- =============================================================================

BEGIN;

-- 1. Extensible benefit catalog (NULL org = global system type) ---------------
CREATE TABLE public.membership_benefit_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  description text,
  value_type text NOT NULL,
  unit_label text,
  is_system boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mbt_code_fmt_chk CHECK (code ~ '^[a-z][a-z0-9_]{1,63}$'),
  CONSTRAINT mbt_name_len_chk CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  CONSTRAINT mbt_value_type_chk CHECK (value_type IN ('boolean', 'integer', 'decimal', 'text', 'branch_list', 'json')),
  CONSTRAINT mbt_system_org_chk CHECK (
    (is_system = true AND organization_id IS NULL)
    OR (is_system = false AND organization_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX uq_benefit_types_system_code
  ON public.membership_benefit_types (code)
  WHERE organization_id IS NULL;

CREATE UNIQUE INDEX uq_benefit_types_org_code
  ON public.membership_benefit_types (organization_id, code)
  WHERE organization_id IS NOT NULL;

CREATE TRIGGER trg_membership_benefit_types_updated_at
  BEFORE UPDATE ON public.membership_benefit_types
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.membership_benefit_types IS 'Extensible catalog of configurable membership benefits (system + org-custom).';

-- 2. Membership Plans ---------------------------------------------------------
CREATE TABLE public.membership_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  plan_code text NOT NULL,
  name text NOT NULL,
  description text,
  base_price numeric(12, 2) NOT NULL,
  min_allowed_price numeric(12, 2) NOT NULL,
  default_discount_amount numeric(12, 2) NOT NULL DEFAULT 0,
  currency_code char(3) NOT NULL DEFAULT 'EGP',
  tax_rate_percent numeric(5, 2) NOT NULL DEFAULT 0,
  duration_value integer NOT NULL,
  duration_unit text NOT NULL,
  start_date_policy text NOT NULL DEFAULT 'selected_date',
  allow_custom_duration boolean NOT NULL DEFAULT false,
  branch_availability_mode text NOT NULL DEFAULT 'all_branches',
  status text NOT NULL DEFAULT 'active',
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mp_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mp_org_code_key UNIQUE (organization_id, plan_code),
  CONSTRAINT mp_code_fmt_chk CHECK (plan_code ~ '^[A-Z0-9_-]{2,32}$'),
  CONSTRAINT mp_name_len_chk CHECK (char_length(btrim(name)) BETWEEN 2 AND 150),
  CONSTRAINT mp_base_price_chk CHECK (base_price >= 0),
  CONSTRAINT mp_min_price_chk CHECK (min_allowed_price >= 0 AND min_allowed_price <= base_price),
  CONSTRAINT mp_default_discount_chk CHECK (default_discount_amount >= 0 AND default_discount_amount <= base_price),
  CONSTRAINT mp_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT mp_tax_rate_chk CHECK (tax_rate_percent BETWEEN 0 AND 100),
  CONSTRAINT mp_duration_val_chk CHECK (duration_value > 0),
  CONSTRAINT mp_duration_unit_chk CHECK (duration_unit IN ('days', 'weeks', 'months', 'years')),
  CONSTRAINT mp_start_policy_chk CHECK (start_date_policy IN ('purchase_date', 'selected_date', 'next_billing_cycle', 'after_previous')),
  CONSTRAINT mp_branch_mode_chk CHECK (branch_availability_mode IN ('all_branches', 'selected_branches', 'home_branch_only')),
  CONSTRAINT mp_status_chk CHECK (status IN ('draft', 'active', 'inactive', 'archived'))
);

CREATE INDEX idx_membership_plans_org_status
  ON public.membership_plans (organization_id, status);

CREATE TRIGGER trg_membership_plans_updated_at
  BEFORE UPDATE ON public.membership_plans
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.membership_plans IS 'Configurable membership plans. Updates never retroactively alter historical subscriptions or snapshots.';

-- 3. Dynamic plan benefit values ----------------------------------------------
CREATE TABLE public.membership_plan_benefits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  plan_id uuid NOT NULL,
  benefit_type_id uuid NOT NULL REFERENCES public.membership_benefit_types(id) ON DELETE RESTRICT,
  is_enabled boolean NOT NULL DEFAULT true,
  config_value jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mpb_plan_benefit_key UNIQUE (plan_id, benefit_type_id),
  CONSTRAINT mpb_plan_fk
    FOREIGN KEY (organization_id, plan_id)
    REFERENCES public.membership_plans(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT mpb_config_obj_chk CHECK (jsonb_typeof(config_value) = 'object')
);

CREATE INDEX idx_membership_plan_benefits_org_plan
  ON public.membership_plan_benefits (organization_id, plan_id);

CREATE TRIGGER trg_membership_plan_benefits_updated_at
  BEFORE UPDATE ON public.membership_plan_benefits
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- 4. Plan branch availability mapping -----------------------------------------
CREATE TABLE public.membership_plan_branches (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  plan_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  can_sell boolean NOT NULL DEFAULT true,
  can_access boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (plan_id, branch_id),
  CONSTRAINT mpbr_plan_fk
    FOREIGN KEY (organization_id, plan_id)
    REFERENCES public.membership_plans(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT mpbr_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_membership_plan_branches_org_branch
  ON public.membership_plan_branches (organization_id, branch_id);

COMMIT;
