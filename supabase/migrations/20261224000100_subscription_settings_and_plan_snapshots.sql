-- =============================================================================
-- Migration 20261224000100: Subscription Settings, Plan Benefit Policies,
--   Subscription Extensions & Immutable Plan Snapshots
-- Rollback:
--   DROP TABLE IF EXISTS public.subscription_plan_snapshots CASCADE;
--   (Reverse ALTER TABLE columns carefully if no dependent data exists.)
-- =============================================================================

BEGIN;

-- 1. Extend public.membership_settings with subscription/refund/approval flags
ALTER TABLE public.membership_settings
  ADD COLUMN IF NOT EXISTS refund_policy_mode text NOT NULL DEFAULT 'manual_override',
  ADD COLUMN IF NOT EXISTS require_entitlement_adjustment_approval boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS require_freeze_approval boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS require_cancellation_approval boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS low_entitlement_balance_threshold integer NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS guest_pass_code_prefix text NOT NULL DEFAULT 'GPS';

ALTER TABLE public.membership_settings
  DROP CONSTRAINT IF EXISTS ms_refund_policy_mode_chk,
  DROP CONSTRAINT IF EXISTS ms_low_balance_threshold_chk,
  DROP CONSTRAINT IF EXISTS ms_guest_pass_prefix_chk;

ALTER TABLE public.membership_settings
  ADD CONSTRAINT ms_refund_policy_mode_chk
    CHECK (refund_policy_mode IN ('manual_override', 'full', 'prorated_by_days', 'no_refund')),
  ADD CONSTRAINT ms_low_balance_threshold_chk
    CHECK (low_entitlement_balance_threshold BETWEEN 0 AND 100),
  ADD CONSTRAINT ms_guest_pass_prefix_chk
    CHECK (guest_pass_code_prefix ~ '^[A-Z0-9]{2,8}$');

COMMENT ON COLUMN public.membership_settings.refund_policy_mode IS 'Default cancellation refund mode: manual_override (approver enters amount), full, prorated_by_days (suggested), or no_refund.';
COMMENT ON COLUMN public.membership_settings.require_entitlement_adjustment_approval IS 'When true, manual entitlement balance adjustments route through approval_requests.';

-- 2. Extend public.membership_benefit_types with entitlement engine defaults ----
ALTER TABLE public.membership_benefit_types
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'service_access',
  ADD COLUMN IF NOT EXISTS default_limit_type text NOT NULL DEFAULT 'limited',
  ADD COLUMN IF NOT EXISTS default_reset_policy text NOT NULL DEFAULT 'never',
  ADD COLUMN IF NOT EXISTS default_reset_anchor text NOT NULL DEFAULT 'subscription',
  ADD COLUMN IF NOT EXISTS default_carry_forward_policy text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS default_carry_forward_limit integer,
  ADD COLUMN IF NOT EXISTS default_freeze_behavior text NOT NULL DEFAULT 'pause_validity';

ALTER TABLE public.membership_benefit_types
  DROP CONSTRAINT IF EXISTS mbt_category_chk,
  DROP CONSTRAINT IF EXISTS mbt_default_limit_type_chk,
  DROP CONSTRAINT IF EXISTS mbt_default_reset_policy_chk,
  DROP CONSTRAINT IF EXISTS mbt_default_reset_anchor_chk,
  DROP CONSTRAINT IF EXISTS mbt_default_carry_policy_chk,
  DROP CONSTRAINT IF EXISTS mbt_default_carry_limit_chk,
  DROP CONSTRAINT IF EXISTS mbt_default_freeze_behavior_chk;

ALTER TABLE public.membership_benefit_types
  ADD CONSTRAINT mbt_category_chk CHECK (category IN (
    'gym_access', 'class_access', 'personal_training', 'guest_pass',
    'freeze_days', 'facility_access', 'service_access'
  )),
  ADD CONSTRAINT mbt_default_limit_type_chk CHECK (default_limit_type IN ('unlimited', 'limited', 'boolean')),
  ADD CONSTRAINT mbt_default_reset_policy_chk CHECK (default_reset_policy IN ('never', 'daily', 'weekly', 'monthly')),
  ADD CONSTRAINT mbt_default_reset_anchor_chk CHECK (default_reset_anchor IN ('subscription', 'calendar')),
  ADD CONSTRAINT mbt_default_carry_policy_chk CHECK (default_carry_forward_policy IN ('none', 'allowed')),
  ADD CONSTRAINT mbt_default_carry_limit_chk CHECK (default_carry_forward_limit IS NULL OR default_carry_forward_limit >= 0),
  ADD CONSTRAINT mbt_default_freeze_behavior_chk CHECK (default_freeze_behavior IN ('pause_validity', 'preserve_balance', 'continue_validity'));

-- Backfill sensible defaults for the 9 system benefit types (per approved R2 A2)
UPDATE public.membership_benefit_types
SET category = 'gym_access', default_limit_type = 'boolean', default_reset_policy = 'never', default_freeze_behavior = 'pause_validity'
WHERE code = 'training_access' AND organization_id IS NULL;

UPDATE public.membership_benefit_types
SET category = 'gym_access', default_limit_type = 'limited', default_reset_policy = 'daily', default_reset_anchor = 'calendar', default_freeze_behavior = 'pause_validity'
WHERE code = 'daily_visit_limit' AND organization_id IS NULL;

UPDATE public.membership_benefit_types
SET category = 'gym_access', default_limit_type = 'boolean', default_reset_policy = 'never', default_freeze_behavior = 'pause_validity'
WHERE code = 'branch_access' AND organization_id IS NULL;

UPDATE public.membership_benefit_types
SET category = 'class_access', default_limit_type = 'boolean', default_reset_policy = 'never', default_freeze_behavior = 'pause_validity'
WHERE code = 'group_class_access' AND organization_id IS NULL;

UPDATE public.membership_benefit_types
SET category = 'personal_training', default_limit_type = 'boolean', default_reset_policy = 'never', default_freeze_behavior = 'pause_validity'
WHERE code = 'personal_training_access' AND organization_id IS NULL;

UPDATE public.membership_benefit_types
SET category = 'personal_training', default_limit_type = 'limited', default_reset_policy = 'never', default_freeze_behavior = 'preserve_balance'
WHERE code = 'personal_training_sessions' AND organization_id IS NULL;

UPDATE public.membership_benefit_types
SET category = 'guest_pass', default_limit_type = 'limited', default_reset_policy = 'never', default_freeze_behavior = 'preserve_balance'
WHERE code = 'guest_passes' AND organization_id IS NULL;

UPDATE public.membership_benefit_types
SET category = 'freeze_days', default_limit_type = 'limited', default_reset_policy = 'never', default_freeze_behavior = 'continue_validity'
WHERE code IN ('freeze_days', 'freeze_count') AND organization_id IS NULL;

-- 3. Extend public.membership_plan_benefits with per-plan entitlement policies -
ALTER TABLE public.membership_plan_benefits
  ADD COLUMN IF NOT EXISTS limit_type text,
  ADD COLUMN IF NOT EXISTS reset_policy text,
  ADD COLUMN IF NOT EXISTS reset_anchor text,
  ADD COLUMN IF NOT EXISTS carry_forward_policy text,
  ADD COLUMN IF NOT EXISTS carry_forward_limit integer,
  ADD COLUMN IF NOT EXISTS freeze_behavior text,
  ADD COLUMN IF NOT EXISTS rules_json jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.membership_plan_benefits
  DROP CONSTRAINT IF EXISTS mpb_limit_type_chk,
  DROP CONSTRAINT IF EXISTS mpb_reset_policy_chk,
  DROP CONSTRAINT IF EXISTS mpb_reset_anchor_chk,
  DROP CONSTRAINT IF EXISTS mpb_carry_policy_chk,
  DROP CONSTRAINT IF EXISTS mpb_carry_limit_chk,
  DROP CONSTRAINT IF EXISTS mpb_freeze_behavior_chk,
  DROP CONSTRAINT IF EXISTS mpb_rules_obj_chk;

ALTER TABLE public.membership_plan_benefits
  ADD CONSTRAINT mpb_limit_type_chk CHECK (limit_type IS NULL OR limit_type IN ('unlimited', 'limited', 'boolean')),
  ADD CONSTRAINT mpb_reset_policy_chk CHECK (reset_policy IS NULL OR reset_policy IN ('never', 'daily', 'weekly', 'monthly')),
  ADD CONSTRAINT mpb_reset_anchor_chk CHECK (reset_anchor IS NULL OR reset_anchor IN ('subscription', 'calendar')),
  ADD CONSTRAINT mpb_carry_policy_chk CHECK (carry_forward_policy IS NULL OR carry_forward_policy IN ('none', 'allowed')),
  ADD CONSTRAINT mpb_carry_limit_chk CHECK (carry_forward_limit IS NULL OR carry_forward_limit >= 0),
  ADD CONSTRAINT mpb_freeze_behavior_chk CHECK (freeze_behavior IS NULL OR freeze_behavior IN ('pause_validity', 'preserve_balance', 'continue_validity')),
  ADD CONSTRAINT mpb_rules_obj_chk CHECK (jsonb_typeof(rules_json) = 'object');

-- 4. Extend public.membership_subscriptions -----------------------------------
ALTER TABLE public.membership_subscriptions
  ADD COLUMN IF NOT EXISTS subscription_type text NOT NULL DEFAULT 'new',
  ADD COLUMN IF NOT EXISTS end_date_exclusive date GENERATED ALWAYS AS (end_date + 1) STORED,
  ADD COLUMN IF NOT EXISTS scheduled_start_date date,
  ADD COLUMN IF NOT EXISTS actual_start_date date,
  ADD COLUMN IF NOT EXISTS expired_at timestamptz;

-- Backfill scheduled_start_date for existing rows
UPDATE public.membership_subscriptions
SET scheduled_start_date = start_date
WHERE scheduled_start_date IS NULL;

UPDATE public.membership_subscriptions
SET actual_start_date = start_date
WHERE actual_start_date IS NULL AND activated_at IS NOT NULL;

ALTER TABLE public.membership_subscriptions
  DROP CONSTRAINT IF EXISTS ms_type_chk,
  DROP CONSTRAINT IF EXISTS ms_status_chk,
  DROP CONSTRAINT IF EXISTS ms_predecessor_required_chk;

ALTER TABLE public.membership_subscriptions
  ADD CONSTRAINT ms_type_chk
    CHECK (subscription_type IN ('new', 'renewal', 'upgrade', 'downgrade', 'replacement')),
  ADD CONSTRAINT ms_status_chk
    CHECK (status IN (
      'draft', 'pending_approval', 'pending_payment', 'scheduled',
      'active', 'frozen', 'suspended', 'expired', 'cancelled'
    )),
  ADD CONSTRAINT ms_predecessor_required_chk
    CHECK (subscription_type = 'new' OR renewed_from_subscription_id IS NOT NULL);

COMMENT ON COLUMN public.membership_subscriptions.end_date_exclusive IS 'Derived half-open upper bound (end_date + 1) for interoperability with new entitlement tables.';
COMMENT ON COLUMN public.membership_subscriptions.subscription_type IS 'Commercial relation type: new, renewal, upgrade, downgrade, or replacement.';
COMMENT ON COLUMN public.membership_subscriptions.renewed_from_subscription_id IS 'Predecessor subscription link for renewal, upgrade, downgrade, or replacement (same org & member).';

-- Ensure predecessor belongs to the same organization AND same member
CREATE OR REPLACE FUNCTION app_security.guard_subscription_predecessor()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_prev_member_id uuid;
BEGIN
  IF NEW.renewed_from_subscription_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.renewed_from_subscription_id = NEW.id THEN
    RAISE EXCEPTION 'Subscription cannot reference itself as predecessor'
      USING ERRCODE = '23514';
  END IF;

  SELECT s.member_id INTO v_prev_member_id
  FROM public.membership_subscriptions s
  WHERE s.organization_id = NEW.organization_id
    AND s.id = NEW.renewed_from_subscription_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Predecessor subscription not found in organization'
      USING ERRCODE = '23503';
  END IF;

  IF v_prev_member_id <> NEW.member_id THEN
    RAISE EXCEPTION 'Predecessor subscription must belong to the same member'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_subscription_predecessor() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_subs_validate_predecessor ON public.membership_subscriptions;
CREATE TRIGGER trg_subs_validate_predecessor
  BEFORE INSERT OR UPDATE OF renewed_from_subscription_id, member_id, organization_id
  ON public.membership_subscriptions
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_subscription_predecessor();

-- Widen subscription_status_history source CHECK
ALTER TABLE public.subscription_status_history
  DROP CONSTRAINT IF EXISTS ssh_source_chk;

ALTER TABLE public.subscription_status_history
  ADD CONSTRAINT ssh_source_chk CHECK (source IN (
    'user', 'system_job', 'payment', 'freeze', 'refund',
    'approval', 'cancellation', 'branch_access', 'entitlement'
  ));

-- 5. Immutable 1:1 Subscription Plan Snapshots --------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_plan_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  subscription_id uuid NOT NULL,
  plan_id uuid NOT NULL,
  plan_name text NOT NULL,
  plan_code text NOT NULL,
  plan_version_number integer NOT NULL DEFAULT 1,
  duration_value integer NOT NULL,
  duration_unit text NOT NULL,
  currency_code char(3) NOT NULL,
  base_price numeric(12, 2) NOT NULL,
  discount_amount numeric(12, 2) NOT NULL DEFAULT 0,
  tax_amount numeric(12, 2) NOT NULL DEFAULT 0,
  tax_rate_percent numeric(5, 2) NOT NULL DEFAULT 0,
  final_amount numeric(12, 2) NOT NULL,
  entitlements_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  restrictions_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  freeze_policy_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  branch_policy_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT sps_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT sps_sub_unique UNIQUE (subscription_id),
  CONSTRAINT sps_sub_fk
    FOREIGN KEY (organization_id, subscription_id)
    REFERENCES public.membership_subscriptions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT sps_plan_fk
    FOREIGN KEY (organization_id, plan_id)
    REFERENCES public.membership_plans(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT sps_version_chk CHECK (plan_version_number >= 1),
  CONSTRAINT sps_duration_val_chk CHECK (duration_value > 0),
  CONSTRAINT sps_duration_unit_chk CHECK (duration_unit IN ('days', 'weeks', 'months', 'years')),
  CONSTRAINT sps_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT sps_base_price_chk CHECK (base_price >= 0),
  CONSTRAINT sps_discount_chk CHECK (discount_amount >= 0 AND discount_amount <= base_price),
  CONSTRAINT sps_tax_chk CHECK (tax_amount >= 0),
  CONSTRAINT sps_tax_rate_chk CHECK (tax_rate_percent BETWEEN 0 AND 100),
  CONSTRAINT sps_final_amt_chk CHECK (final_amount >= 0 AND final_amount = base_price - discount_amount + tax_amount),
  CONSTRAINT sps_entitlements_arr_chk CHECK (jsonb_typeof(entitlements_snapshot) = 'array'),
  CONSTRAINT sps_restrictions_obj_chk CHECK (jsonb_typeof(restrictions_snapshot) = 'object'),
  CONSTRAINT sps_freeze_obj_chk CHECK (jsonb_typeof(freeze_policy_snapshot) = 'object'),
  CONSTRAINT sps_branch_obj_chk CHECK (jsonb_typeof(branch_policy_snapshot) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_sps_org_sub
  ON public.subscription_plan_snapshots (organization_id, subscription_id);

DROP TRIGGER IF EXISTS trg_sps_immutable ON public.subscription_plan_snapshots;
CREATE TRIGGER trg_sps_immutable
  BEFORE UPDATE OR DELETE ON public.subscription_plan_snapshots
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

COMMENT ON TABLE public.subscription_plan_snapshots IS 'Immutable 1:1 commercial & policy snapshot captured when a subscription is created.';

-- Idempotent backfill for any pre-existing subscriptions
INSERT INTO public.subscription_plan_snapshots (
  organization_id, subscription_id, plan_id, plan_name, plan_code, plan_version_number,
  duration_value, duration_unit, currency_code, base_price, discount_amount,
  tax_amount, tax_rate_percent, final_amount, entitlements_snapshot,
  restrictions_snapshot, freeze_policy_snapshot, branch_policy_snapshot, created_at
)
SELECT
  s.organization_id,
  s.id,
  s.plan_id,
  COALESCE(s.plan_snapshot->>'name', p.name),
  COALESCE(s.plan_snapshot->>'planCode', p.plan_code),
  1,
  COALESCE((s.duration_snapshot->>'value')::integer, p.duration_value),
  COALESCE(s.duration_snapshot->>'unit', p.duration_unit),
  s.currency_code,
  s.original_price,
  s.discount_amount,
  s.tax_amount,
  p.tax_rate_percent,
  s.final_price,
  COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'benefitCode', b.benefit_code,
      'benefitName', b.benefit_name,
      'valueType', b.value_type,
      'isEnabled', b.is_enabled,
      'configValue', b.config_value
    ) ORDER BY b.benefit_code)
    FROM public.subscription_benefit_snapshots b
    WHERE b.subscription_id = s.id
  ), '[]'::jsonb),
  '{}'::jsonb,
  '{}'::jsonb,
  jsonb_build_object(
    'branchAvailabilityMode', COALESCE(s.plan_snapshot->>'branchAvailabilityMode', p.branch_availability_mode),
    'allowedBranchIds', COALESCE(s.plan_snapshot->'allowedBranchIds', '[]'::jsonb)
  ),
  s.created_at
FROM public.membership_subscriptions s
JOIN public.membership_plans p
  ON p.organization_id = s.organization_id AND p.id = s.plan_id
WHERE NOT EXISTS (
  SELECT 1 FROM public.subscription_plan_snapshots x WHERE x.subscription_id = s.id
);

COMMIT;
