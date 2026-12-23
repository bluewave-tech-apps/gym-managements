-- =============================================================================
-- Migration 20261227000300: Normalized Discounts & Applied Discounts History
-- Rollback:
--   DROP TABLE IF EXISTS public.applied_discounts, public.discount_branches,
--     public.discount_plans, public.discounts CASCADE;
-- =============================================================================

BEGIN;

CREATE TABLE public.discounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  code extensions.citext,
  name text NOT NULL,
  description text,
  discount_type text NOT NULL,
  value numeric(12, 2) NOT NULL,
  currency_code char(3),
  min_purchase_amount numeric(12, 2) NOT NULL DEFAULT 0.00,
  max_discount_amount numeric(12, 2),
  valid_from timestamptz,
  valid_until timestamptz,
  max_total_uses integer,
  max_uses_per_member integer,
  used_count integer NOT NULL DEFAULT 0,
  applies_to_all_plans boolean NOT NULL DEFAULT true,
  applies_to_all_branches boolean NOT NULL DEFAULT true,
  requires_override_permission boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  deactivated_at timestamptz,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT disc_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT disc_name_len_chk CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  CONSTRAINT disc_type_chk CHECK (discount_type IN ('fixed', 'percentage')),
  CONSTRAINT disc_value_chk CHECK (
    value > 0 AND (discount_type <> 'percentage' OR value <= 100)
  ),
  CONSTRAINT disc_currency_chk CHECK (
    (discount_type = 'fixed' AND currency_code IS NOT NULL AND currency_code ~ '^[A-Z]{3}$')
    OR (discount_type = 'percentage' AND (currency_code IS NULL OR currency_code ~ '^[A-Z]{3}$'))
  ),
  CONSTRAINT disc_min_purchase_chk CHECK (min_purchase_amount >= 0),
  CONSTRAINT disc_max_discount_chk CHECK (max_discount_amount IS NULL OR max_discount_amount > 0),
  CONSTRAINT disc_validity_chk CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until > valid_from),
  CONSTRAINT disc_max_uses_chk CHECK (max_total_uses IS NULL OR max_total_uses > 0),
  CONSTRAINT disc_max_member_uses_chk CHECK (max_uses_per_member IS NULL OR max_uses_per_member > 0),
  CONSTRAINT disc_used_count_chk CHECK (used_count >= 0 AND (max_total_uses IS NULL OR used_count <= max_total_uses))
);

CREATE UNIQUE INDEX uq_discounts_org_code
  ON public.discounts (organization_id, code)
  WHERE code IS NOT NULL;

CREATE INDEX idx_discounts_org_active
  ON public.discounts (organization_id, is_active, valid_from, valid_until);

CREATE TRIGGER trg_discounts_updated_at
  BEFORE UPDATE ON public.discounts
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.discounts IS 'Authorized fixed/percentage discounts with validity, usage caps, and normalized plan/branch targeting.';

-- Normalized plan targeting (no UUID arrays)
CREATE TABLE public.discount_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  discount_id uuid NOT NULL,
  plan_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT dp_unique UNIQUE (discount_id, plan_id),
  CONSTRAINT dp_discount_fk
    FOREIGN KEY (organization_id, discount_id)
    REFERENCES public.discounts(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT dp_plan_fk
    FOREIGN KEY (organization_id, plan_id)
    REFERENCES public.membership_plans(organization_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_discount_plans_plan ON public.discount_plans (organization_id, plan_id);

-- Normalized branch targeting (no UUID arrays)
CREATE TABLE public.discount_branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  discount_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT db_unique UNIQUE (discount_id, branch_id),
  CONSTRAINT db_discount_fk
    FOREIGN KEY (organization_id, discount_id)
    REFERENCES public.discounts(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT db_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_discount_branches_branch ON public.discount_branches (organization_id, branch_id);

-- Immutable applied discount snapshots
CREATE TABLE public.applied_discounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  discount_id uuid,
  subscription_id uuid NOT NULL,
  payment_id uuid,
  member_id uuid NOT NULL,
  code_snapshot text,
  name_snapshot text NOT NULL,
  discount_type_snapshot text NOT NULL,
  value_snapshot numeric(12, 2) NOT NULL,
  computed_amount numeric(12, 2) NOT NULL,
  currency_code char(3) NOT NULL,
  applied_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  override_approved_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  approval_request_id uuid REFERENCES public.approval_requests(id) ON DELETE SET NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT appd_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT appd_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT appd_discount_fk
    FOREIGN KEY (organization_id, discount_id)
    REFERENCES public.discounts(organization_id, id) ON DELETE SET NULL (discount_id),
  CONSTRAINT appd_sub_fk
    FOREIGN KEY (organization_id, subscription_id)
    REFERENCES public.membership_subscriptions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT appd_payment_fk
    FOREIGN KEY (organization_id, payment_id)
    REFERENCES public.payments(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT appd_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT appd_type_chk CHECK (discount_type_snapshot IN ('fixed', 'percentage', 'manual')),
  CONSTRAINT appd_computed_chk CHECK (computed_amount >= 0),
  CONSTRAINT appd_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$')
);

CREATE INDEX idx_applied_discounts_org_discount
  ON public.applied_discounts (organization_id, discount_id, created_at DESC);
CREATE INDEX idx_applied_discounts_org_member
  ON public.applied_discounts (organization_id, member_id, created_at DESC);
CREATE INDEX idx_applied_discounts_org_sub
  ON public.applied_discounts (organization_id, subscription_id);

CREATE TRIGGER trg_applied_discounts_immutable
  BEFORE UPDATE OR DELETE ON public.applied_discounts
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

COMMENT ON TABLE public.applied_discounts IS 'Immutable snapshot history of authorized discounts applied to subscriptions/payments.';

COMMIT;
