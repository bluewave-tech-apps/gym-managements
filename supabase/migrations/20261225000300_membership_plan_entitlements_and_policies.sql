-- =============================================================================
-- Migration: 20261225000300_membership_plan_entitlements_and_policies.sql
-- Purpose:
--   Version-scoped entitlements and policies with DB-level immutability guards:
--   1. Shared guard trigger app_security.guard_plan_version_child_immutable()
--   2. membership_plan_entitlements (+ re-bind subscription_entitlements.se_plan_ent_fk)
--   3. membership_plan_freeze_policies
--   4. membership_plan_guest_pass_policies
--   5. membership_plan_class_policies (decoupled from 002-gym-operations)
--   6. membership_plan_branch_access
--   7. membership_plan_customer_types (+ org consistency trigger)
--   8. membership_plan_restrictions
--   9. membership_plan_sales_channels
-- Dependencies: 20261225000200_membership_plan_versions_core.sql
-- =============================================================================

BEGIN;

-- Guard function preventing mutations to child rows when parent version is locked
CREATE OR REPLACE FUNCTION app_security.guard_plan_version_child_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_version_id uuid;
  v_status text;
BEGIN
  v_version_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.plan_version_id ELSE NEW.plan_version_id END;

  SELECT status INTO v_status
  FROM public.membership_plan_versions
  WHERE id = v_version_id;

  IF v_status IN ('published', 'superseded', 'archived', 'pending_approval') THEN
    RAISE EXCEPTION 'Cannot % % on a plan version with status "%". Create a new draft version instead.',
      TG_OP, TG_TABLE_NAME, v_status
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.plan_version_id IS DISTINCT FROM NEW.plan_version_id THEN
    SELECT status INTO v_status
    FROM public.membership_plan_versions
    WHERE id = OLD.plan_version_id;

    IF v_status IN ('published', 'superseded', 'archived', 'pending_approval') THEN
      RAISE EXCEPTION 'Cannot move % row out of a locked plan version (status "%").',
        TG_TABLE_NAME, v_status
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_plan_version_child_immutable() FROM PUBLIC;

-- Attach child immutability trigger to membership_plan_prices (created in 000200)
DROP TRIGGER IF EXISTS trg_mpp_version_immutable ON public.membership_plan_prices;
CREATE TRIGGER trg_mpp_version_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.membership_plan_prices
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_plan_version_child_immutable();

-- 1. Version-scoped entitlements (replaces legacy membership_plan_benefits)
CREATE TABLE public.membership_plan_entitlements (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id      uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  plan_version_id      uuid NOT NULL,
  benefit_type_id      uuid NOT NULL REFERENCES public.membership_benefit_types(id) ON DELETE RESTRICT,
  is_enabled           boolean NOT NULL DEFAULT true,
  is_optional          boolean NOT NULL DEFAULT false,
  is_unlimited         boolean NOT NULL DEFAULT false,
  quantity             integer NULL,
  limit_type           text NOT NULL DEFAULT 'limited',
  reset_policy         text NOT NULL DEFAULT 'never',
  reset_anchor         text NOT NULL DEFAULT 'subscription',
  carry_forward_policy text NOT NULL DEFAULT 'none',
  carry_forward_limit  integer NULL,
  freeze_behavior      text NOT NULL DEFAULT 'pause_validity',
  usage_rules          jsonb NOT NULL DEFAULT '{}'::jsonb,
  config_value         jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mpe_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mpe_version_benefit_key UNIQUE (plan_version_id, benefit_type_id),
  CONSTRAINT mpe_version_fk FOREIGN KEY (organization_id, plan_version_id)
    REFERENCES public.membership_plan_versions(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT mpe_limit_type_chk CHECK (
    limit_type = ANY (ARRAY['unlimited'::text, 'limited'::text, 'boolean'::text])
  ),
  CONSTRAINT mpe_qty_consistency_chk CHECK (
    (is_unlimited = true AND limit_type = 'unlimited' AND quantity IS NULL) OR
    (is_unlimited = false AND limit_type = 'boolean' AND quantity IS NULL) OR
    (is_unlimited = false AND limit_type = 'limited' AND quantity IS NOT NULL AND quantity >= 0)
  ),
  CONSTRAINT mpe_reset_policy_chk CHECK (
    reset_policy = ANY (ARRAY['never'::text, 'daily'::text, 'weekly'::text, 'monthly'::text, 'subscription_period'::text])
  ),
  CONSTRAINT mpe_reset_anchor_chk CHECK (
    reset_anchor = ANY (ARRAY['subscription'::text, 'calendar'::text])
  ),
  CONSTRAINT mpe_carry_policy_chk CHECK (
    carry_forward_policy = ANY (ARRAY['none'::text, 'allowed'::text])
  ),
  CONSTRAINT mpe_carry_limit_chk CHECK (
    carry_forward_limit IS NULL OR carry_forward_limit >= 0
  ),
  CONSTRAINT mpe_freeze_behavior_chk CHECK (
    freeze_behavior = ANY (ARRAY['pause_validity'::text, 'preserve_balance'::text, 'continue_validity'::text])
  ),
  CONSTRAINT mpe_usage_rules_obj_chk CHECK (jsonb_typeof(usage_rules) = 'object'),
  CONSTRAINT mpe_config_value_obj_chk CHECK (jsonb_typeof(config_value) = 'object')
);

-- Guard tenant consistency for non-system benefit types
CREATE OR REPLACE FUNCTION app_security.guard_plan_entitlement_org()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_bt_org uuid;
BEGIN
  SELECT organization_id INTO v_bt_org
  FROM public.membership_benefit_types
  WHERE id = NEW.benefit_type_id;

  IF v_bt_org IS NOT NULL AND v_bt_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'Benefit type belongs to a different organization.'
      USING ERRCODE = '23503';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_plan_entitlement_org() FROM PUBLIC;

CREATE TRIGGER trg_mpe_org_guard
  BEFORE INSERT OR UPDATE ON public.membership_plan_entitlements
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_plan_entitlement_org();

CREATE TRIGGER trg_mpe_updated_at
  BEFORE UPDATE ON public.membership_plan_entitlements
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

CREATE TRIGGER trg_mpe_version_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.membership_plan_entitlements
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_plan_version_child_immutable();

-- Re-bind subscription_entitlements.plan_entitlement_id FK to membership_plan_entitlements
ALTER TABLE public.subscription_entitlements
  ADD CONSTRAINT se_plan_ent_fk
  FOREIGN KEY (plan_entitlement_id)
  REFERENCES public.membership_plan_entitlements(id)
  ON DELETE SET NULL;

-- 2. Freeze policy (1:1 per version)
CREATE TABLE public.membership_plan_freeze_policies (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id        uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  plan_version_id        uuid NOT NULL,
  is_enabled             boolean NOT NULL DEFAULT false,
  max_freeze_count       integer NOT NULL DEFAULT 0,
  max_freeze_days        integer NOT NULL DEFAULT 0,
  min_freeze_days        integer NOT NULL DEFAULT 0,
  max_single_freeze_days integer NOT NULL DEFAULT 0,
  requires_approval      boolean NOT NULL DEFAULT true,
  freeze_fee_amount      numeric(12,2) NOT NULL DEFAULT 0,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mpfp_version_key UNIQUE (plan_version_id),
  CONSTRAINT mpfp_version_fk FOREIGN KEY (organization_id, plan_version_id)
    REFERENCES public.membership_plan_versions(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT mpfp_counts_chk CHECK (
    max_freeze_count >= 0
    AND max_freeze_days >= 0
    AND min_freeze_days >= 0
    AND max_single_freeze_days >= 0
    AND freeze_fee_amount >= 0
  ),
  CONSTRAINT mpfp_bounds_chk CHECK (
    (is_enabled = false) OR (
      max_freeze_count >= 1
      AND max_freeze_days >= 1
      AND min_freeze_days >= 1
      AND max_single_freeze_days >= min_freeze_days
      AND max_single_freeze_days <= max_freeze_days
    )
  )
);

CREATE TRIGGER trg_mpfp_updated_at
  BEFORE UPDATE ON public.membership_plan_freeze_policies
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

CREATE TRIGGER trg_mpfp_version_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.membership_plan_freeze_policies
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_plan_version_child_immutable();

-- 3. Guest pass policy (1:1 per version)
CREATE TABLE public.membership_plan_guest_pass_policies (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id         uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  plan_version_id         uuid NOT NULL,
  is_enabled              boolean NOT NULL DEFAULT false,
  is_unlimited            boolean NOT NULL DEFAULT false,
  quantity                integer NULL,
  reset_policy            text NOT NULL DEFAULT 'subscription_period',
  max_per_guest_per_month integer NULL,
  same_branch_only        boolean NOT NULL DEFAULT false,
  requires_approval       boolean NOT NULL DEFAULT false,
  guest_restrictions      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mpgpp_version_key UNIQUE (plan_version_id),
  CONSTRAINT mpgpp_version_fk FOREIGN KEY (organization_id, plan_version_id)
    REFERENCES public.membership_plan_versions(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT mpgpp_qty_chk CHECK (
    (is_enabled = false) OR
    (is_unlimited = true AND quantity IS NULL) OR
    (is_unlimited = false AND quantity IS NOT NULL AND quantity > 0)
  ),
  CONSTRAINT mpgpp_reset_chk CHECK (
    reset_policy = ANY (ARRAY['never'::text, 'daily'::text, 'weekly'::text, 'monthly'::text, 'subscription_period'::text])
  ),
  CONSTRAINT mpgpp_guest_month_chk CHECK (max_per_guest_per_month IS NULL OR max_per_guest_per_month > 0),
  CONSTRAINT mpgpp_restrictions_obj_chk CHECK (jsonb_typeof(guest_restrictions) = 'object')
);

CREATE TRIGGER trg_mpgpp_updated_at
  BEFORE UPDATE ON public.membership_plan_guest_pass_policies
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

CREATE TRIGGER trg_mpgpp_version_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.membership_plan_guest_pass_policies
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_plan_version_child_immutable();

-- 4. Group classes policy (1:1 per version, decoupled from 002-gym-operations)
CREATE TABLE public.membership_plan_class_policies (
  id                            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id               uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  plan_version_id               uuid NOT NULL,
  is_enabled                    boolean NOT NULL DEFAULT false,
  consumption_mode              text NOT NULL DEFAULT 'attendance_based',
  no_show_consumes              boolean NOT NULL DEFAULT false,
  late_cancel_consumes          boolean NOT NULL DEFAULT false,
  max_bookings_per_day          integer NULL,
  max_bookings_per_week         integer NULL,
  advance_booking_days          integer NULL,
  cancellation_deadline_minutes integer NULL,
  allow_waitlist                boolean NOT NULL DEFAULT true,
  notes                         text NULL,
  created_at                    timestamptz NOT NULL DEFAULT now(),
  updated_at                    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mpcp_version_key UNIQUE (plan_version_id),
  CONSTRAINT mpcp_version_fk FOREIGN KEY (organization_id, plan_version_id)
    REFERENCES public.membership_plan_versions(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT mpcp_mode_chk CHECK (
    consumption_mode = ANY (ARRAY['booking_based'::text, 'attendance_based'::text, 'both'::text])
  ),
  CONSTRAINT mpcp_limits_chk CHECK (
    (max_bookings_per_day IS NULL OR max_bookings_per_day > 0)
    AND (max_bookings_per_week IS NULL OR max_bookings_per_week > 0)
    AND (advance_booking_days IS NULL OR advance_booking_days >= 0)
    AND (cancellation_deadline_minutes IS NULL OR cancellation_deadline_minutes >= 0)
  )
);

CREATE TRIGGER trg_mpcp_updated_at
  BEFORE UPDATE ON public.membership_plan_class_policies
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

CREATE TRIGGER trg_mpcp_version_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.membership_plan_class_policies
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_plan_version_child_immutable();

-- 5. Branch access policy (replaces legacy membership_plan_branches)
CREATE TABLE public.membership_plan_branch_access (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  plan_version_id uuid NOT NULL,
  branch_id       uuid NOT NULL,
  access_rule     text NOT NULL DEFAULT 'allow',
  can_sell        boolean NOT NULL DEFAULT true,
  can_access      boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mpba_version_branch_key UNIQUE (plan_version_id, branch_id),
  CONSTRAINT mpba_version_fk FOREIGN KEY (organization_id, plan_version_id)
    REFERENCES public.membership_plan_versions(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT mpba_branch_fk FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mpba_rule_chk CHECK (access_rule = ANY (ARRAY['allow'::text, 'exclude'::text])),
  CONSTRAINT mpba_exclude_consistency_chk CHECK (
    (access_rule = 'allow') OR (can_access = false)
  )
);

CREATE TRIGGER trg_mpba_version_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.membership_plan_branch_access
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_plan_version_child_immutable();

-- 6. Customer eligibility link table
CREATE TABLE public.membership_plan_customer_types (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  plan_version_id  uuid NOT NULL,
  customer_type_id uuid NOT NULL REFERENCES public.customer_types(id) ON DELETE RESTRICT,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mpct_version_customer_key UNIQUE (plan_version_id, customer_type_id),
  CONSTRAINT mpct_version_fk FOREIGN KEY (organization_id, plan_version_id)
    REFERENCES public.membership_plan_versions(organization_id, id) ON DELETE CASCADE
);

-- Guard tenant consistency for non-system customer types
CREATE OR REPLACE FUNCTION app_security.guard_plan_customer_type_org()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ct_org uuid;
BEGIN
  SELECT organization_id INTO v_ct_org
  FROM public.customer_types
  WHERE id = NEW.customer_type_id;

  IF v_ct_org IS NOT NULL AND v_ct_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'Customer type belongs to a different organization.'
      USING ERRCODE = '23503';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_plan_customer_type_org() FROM PUBLIC;

CREATE TRIGGER trg_mpct_org_guard
  BEFORE INSERT OR UPDATE ON public.membership_plan_customer_types
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_plan_customer_type_org();

CREATE TRIGGER trg_mpct_version_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.membership_plan_customer_types
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_plan_version_child_immutable();

-- 7. Version-scoped restrictions (1:1 per version)
CREATE TABLE public.membership_plan_restrictions (
  id                                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id                    uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  plan_version_id                    uuid NOT NULL,
  min_age                            integer NULL,
  max_age                            integer NULL,
  gender_restriction                 text NOT NULL DEFAULT 'any',
  max_active_subscriptions_per_member integer NULL,
  max_total_sales                    integer NULL,
  new_members_only                   boolean NOT NULL DEFAULT false,
  allow_renewal                      boolean NOT NULL DEFAULT true,
  allow_upgrade                      boolean NOT NULL DEFAULT true,
  allow_downgrade                    boolean NOT NULL DEFAULT true,
  purchase_window_start              timestamptz NULL,
  purchase_window_end                timestamptz NULL,
  created_at                         timestamptz NOT NULL DEFAULT now(),
  updated_at                         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mpr_version_key UNIQUE (plan_version_id),
  CONSTRAINT mpr_version_fk FOREIGN KEY (organization_id, plan_version_id)
    REFERENCES public.membership_plan_versions(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT mpr_age_chk CHECK (
    (min_age IS NULL OR (min_age >= 0 AND min_age <= 120))
    AND (max_age IS NULL OR (max_age >= 0 AND max_age <= 120))
    AND (min_age IS NULL OR max_age IS NULL OR max_age >= min_age)
  ),
  CONSTRAINT mpr_gender_chk CHECK (
    gender_restriction = ANY (ARRAY['any'::text, 'male'::text, 'female'::text])
  ),
  CONSTRAINT mpr_max_active_chk CHECK (
    max_active_subscriptions_per_member IS NULL OR max_active_subscriptions_per_member > 0
  ),
  CONSTRAINT mpr_max_sales_chk CHECK (
    max_total_sales IS NULL OR max_total_sales > 0
  ),
  CONSTRAINT mpr_purchase_window_chk CHECK (
    purchase_window_end IS NULL OR purchase_window_start IS NULL OR purchase_window_end > purchase_window_start
  )
);

CREATE TRIGGER trg_mpr_updated_at
  BEFORE UPDATE ON public.membership_plan_restrictions
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

CREATE TRIGGER trg_mpr_version_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.membership_plan_restrictions
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_plan_version_child_immutable();

-- 8. Sales channels & channel availability windows
CREATE TABLE public.membership_plan_sales_channels (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  plan_version_id uuid NOT NULL,
  channel_code    text NOT NULL,
  is_enabled      boolean NOT NULL DEFAULT true,
  available_from  timestamptz NULL,
  available_until timestamptz NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mpsc_version_channel_key UNIQUE (plan_version_id, channel_code),
  CONSTRAINT mpsc_version_fk FOREIGN KEY (organization_id, plan_version_id)
    REFERENCES public.membership_plan_versions(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT mpsc_channel_chk CHECK (
    channel_code = ANY (ARRAY[
      'front_desk'::text,
      'online'::text,
      'mobile_app'::text,
      'corporate_portal'::text,
      'partner_api'::text
    ])
  ),
  CONSTRAINT mpsc_window_chk CHECK (
    available_until IS NULL OR available_from IS NULL OR available_until > available_from
  )
);

CREATE TRIGGER trg_mpsc_updated_at
  BEFORE UPDATE ON public.membership_plan_sales_channels
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

CREATE TRIGGER trg_mpsc_version_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.membership_plan_sales_channels
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_plan_version_child_immutable();

COMMIT;
