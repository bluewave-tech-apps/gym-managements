-- =============================================================================
-- Migration: 20261225000200_membership_plan_versions_core.sql
-- Purpose:
--   Hard cutover from flat mutable membership_plans to immutable versioned plans:
--   1. Safety guard verifying 0 rows in legacy flat plan tables before dropping columns.
--   2. Create public.membership_plan_versions with immutability trigger.
--   3. Evolve public.membership_plans (add plan_type, current_published_version_id,
--      archived_at; drop flat mutable price/duration/branch columns).
--   4. Drop empty legacy flat tables membership_plan_benefits & membership_plan_branches
--      (re-linking subscription_entitlements.se_plan_ent_fk in 20261225000300).
--   5. Create public.membership_plan_prices with btree_gist non-overlapping active
--      price range exclusion constraint.
--   6. Add plan_version_id composite FKs on membership_subscriptions and
--      subscription_plan_snapshots.
-- Dependencies: 20261225000100_plan_builder_catalogs.sql, btree_gist
-- =============================================================================

BEGIN;

-- Safety guard: refuse destructive cutover if legacy plan tables contain data
DO $$
DECLARE
  v_plans bigint;
  v_benefits bigint;
  v_branches bigint;
BEGIN
  SELECT count(*) INTO v_plans FROM public.membership_plans;
  IF to_regclass('public.membership_plan_benefits') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.membership_plan_benefits' INTO v_benefits;
  ELSE
    v_benefits := 0;
  END IF;
  IF to_regclass('public.membership_plan_branches') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.membership_plan_branches' INTO v_branches;
  ELSE
    v_branches := 0;
  END IF;

  IF v_plans > 0 OR v_benefits > 0 OR v_branches > 0 THEN
    RAISE EXCEPTION
      'Hard cutover aborted: non-empty legacy plan tables detected (plans=%, benefits=%, branches=%). Backfill required before dropping flat columns.',
      v_plans, v_benefits, v_branches
      USING ERRCODE = '55000';
  END IF;
END;
$$;

-- 1. Evolve membership_plans identity table (add new columns first)
ALTER TABLE public.membership_plans
  ADD COLUMN IF NOT EXISTS plan_type text NOT NULL DEFAULT 'standard',
  ADD COLUMN IF NOT EXISTS current_published_version_id uuid NULL,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz NULL;

ALTER TABLE public.membership_plans
  DROP CONSTRAINT IF EXISTS mp_plan_type_chk;
ALTER TABLE public.membership_plans
  ADD CONSTRAINT mp_plan_type_chk CHECK (
    plan_type = ANY (ARRAY[
      'standard'::text,
      'trial'::text,
      'student'::text,
      'corporate'::text,
      'family'::text,
      'pt_package'::text,
      'class_pack'::text,
      'day_pass'::text
    ])
  );

-- Drop flat mutable commercial columns (0 rows verified above)
ALTER TABLE public.membership_plans
  DROP COLUMN IF EXISTS base_price,
  DROP COLUMN IF EXISTS min_allowed_price,
  DROP COLUMN IF EXISTS default_discount_amount,
  DROP COLUMN IF EXISTS currency_code,
  DROP COLUMN IF EXISTS tax_rate_percent,
  DROP COLUMN IF EXISTS duration_value,
  DROP COLUMN IF EXISTS duration_unit,
  DROP COLUMN IF EXISTS start_date_policy,
  DROP COLUMN IF EXISTS allow_custom_duration,
  DROP COLUMN IF EXISTS branch_availability_mode;

-- Default new plans to 'draft' until a version is published
ALTER TABLE public.membership_plans
  ALTER COLUMN status SET DEFAULT 'draft'::text;

-- 2. Drop FK from subscription_entitlements to legacy membership_plan_benefits (will re-bind in 000300)
ALTER TABLE public.subscription_entitlements
  DROP CONSTRAINT IF EXISTS se_plan_ent_fk;

-- Drop empty legacy flat child tables
DROP TABLE IF EXISTS public.membership_plan_benefits;
DROP TABLE IF EXISTS public.membership_plan_branches;

-- 3. Immutable versioned plan snapshots
CREATE TABLE public.membership_plan_versions (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id          uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  membership_plan_id       uuid NOT NULL,
  version_number           integer NOT NULL,
  status                   text NOT NULL DEFAULT 'draft',
  name_snapshot            text NOT NULL,
  description_snapshot     text NULL,
  duration_value           integer NOT NULL,
  duration_unit            text NOT NULL,
  start_date_policy        text NOT NULL DEFAULT 'selected_date',
  allow_custom_duration    boolean NOT NULL DEFAULT false,
  branch_availability_mode text NOT NULL DEFAULT 'all_branches',
  customer_eligibility_mode text NOT NULL DEFAULT 'all',
  class_consumption_mode   text NOT NULL DEFAULT 'attendance_based',
  effective_from           timestamptz NULL,
  effective_until          timestamptz NULL,
  change_summary           text NULL,
  created_by               uuid NULL REFERENCES public.app_users(id) ON DELETE SET NULL,
  approved_by              uuid NULL REFERENCES public.app_users(id) ON DELETE SET NULL,
  approved_at              timestamptz NULL,
  published_by             uuid NULL REFERENCES public.app_users(id) ON DELETE SET NULL,
  published_at             timestamptz NULL,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mpv_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mpv_plan_version_key UNIQUE (membership_plan_id, version_number),
  CONSTRAINT mpv_plan_fk FOREIGN KEY (organization_id, membership_plan_id)
    REFERENCES public.membership_plans(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mpv_version_num_chk CHECK (version_number > 0),
  CONSTRAINT mpv_status_chk CHECK (
    status = ANY (ARRAY[
      'draft'::text,
      'pending_approval'::text,
      'approved'::text,
      'rejected'::text,
      'published'::text,
      'superseded'::text,
      'archived'::text
    ])
  ),
  CONSTRAINT mpv_name_len_chk CHECK (char_length(btrim(name_snapshot)) BETWEEN 2 AND 150),
  CONSTRAINT mpv_duration_val_chk CHECK (duration_value > 0),
  CONSTRAINT mpv_duration_unit_chk CHECK (
    duration_unit = ANY (ARRAY['days'::text, 'weeks'::text, 'months'::text, 'years'::text])
  ),
  CONSTRAINT mpv_start_policy_chk CHECK (
    start_date_policy = ANY (ARRAY['purchase_date'::text, 'selected_date'::text, 'next_billing_cycle'::text, 'after_previous'::text])
  ),
  CONSTRAINT mpv_branch_mode_chk CHECK (
    branch_availability_mode = ANY (ARRAY['all_branches'::text, 'selected_branches'::text, 'home_branch_only'::text])
  ),
  CONSTRAINT mpv_customer_eligibility_chk CHECK (
    customer_eligibility_mode = ANY (ARRAY['all'::text, 'selected'::text])
  ),
  CONSTRAINT mpv_class_consumption_chk CHECK (
    class_consumption_mode = ANY (ARRAY['booking_based'::text, 'attendance_based'::text, 'both'::text])
  ),
  CONSTRAINT mpv_effective_window_chk CHECK (
    effective_until IS NULL OR effective_from IS NULL OR effective_until > effective_from
  )
);

-- At most one active published version per membership plan
CREATE UNIQUE INDEX uq_mpv_one_published_per_plan
  ON public.membership_plan_versions (membership_plan_id)
  WHERE status = 'published';

-- Circular composite FK from membership_plans.current_published_version_id -> membership_plan_versions
ALTER TABLE public.membership_plans
  ADD CONSTRAINT mp_current_published_version_fk
  FOREIGN KEY (organization_id, current_published_version_id)
  REFERENCES public.membership_plan_versions(organization_id, id)
  ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

DROP TRIGGER IF EXISTS trg_mpv_updated_at ON public.membership_plan_versions;
CREATE TRIGGER trg_mpv_updated_at
  BEFORE UPDATE ON public.membership_plan_versions
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- Immutability guard: published, superseded, and archived versions cannot be modified in place or deleted
CREATE OR REPLACE FUNCTION app_security.guard_plan_version_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('published', 'superseded', 'archived') THEN
      RAISE EXCEPTION 'Cannot delete plan version with status "%". Historical versions are immutable.', OLD.status
        USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  -- Prevent changing immutable identity fields once created
  IF NEW.organization_id <> OLD.organization_id
     OR NEW.membership_plan_id <> OLD.membership_plan_id
     OR NEW.version_number <> OLD.version_number THEN
    RAISE EXCEPTION 'Cannot change organization_id, membership_plan_id, or version_number on a plan version.'
      USING ERRCODE = '42501';
  END IF;

  -- Once published/superseded/archived, no commercial/snapshot terms can ever change
  IF OLD.status IN ('published', 'superseded', 'archived') THEN
    IF NEW.name_snapshot IS DISTINCT FROM OLD.name_snapshot
       OR NEW.description_snapshot IS DISTINCT FROM OLD.description_snapshot
       OR NEW.duration_value IS DISTINCT FROM OLD.duration_value
       OR NEW.duration_unit IS DISTINCT FROM OLD.duration_unit
       OR NEW.start_date_policy IS DISTINCT FROM OLD.start_date_policy
       OR NEW.allow_custom_duration IS DISTINCT FROM OLD.allow_custom_duration
       OR NEW.branch_availability_mode IS DISTINCT FROM OLD.branch_availability_mode
       OR NEW.customer_eligibility_mode IS DISTINCT FROM OLD.customer_eligibility_mode
       OR NEW.class_consumption_mode IS DISTINCT FROM OLD.class_consumption_mode
       OR NEW.effective_from IS DISTINCT FROM OLD.effective_from
       OR NEW.effective_until IS DISTINCT FROM OLD.effective_until
       OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
       OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
       OR NEW.published_by IS DISTINCT FROM OLD.published_by
       OR NEW.published_at IS DISTINCT FROM OLD.published_at THEN
      RAISE EXCEPTION 'Published/historical plan versions are immutable. Create a new draft version to make changes.'
        USING ERRCODE = '42501';
    END IF;

    -- Allowed forward-only terminal transitions
    IF OLD.status = 'published' AND NEW.status NOT IN ('published', 'superseded', 'archived') THEN
      RAISE EXCEPTION 'Invalid status transition from published to %.', NEW.status
        USING ERRCODE = '22023';
    END IF;
    IF OLD.status = 'superseded' AND NEW.status NOT IN ('superseded', 'archived') THEN
      RAISE EXCEPTION 'Invalid status transition from superseded to %.', NEW.status
        USING ERRCODE = '22023';
    END IF;
    IF OLD.status = 'archived' AND NEW.status <> 'archived' THEN
      RAISE EXCEPTION 'Archived plan versions cannot change status.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Block commercial edits while pending_approval (only status transition allowed)
  IF OLD.status = 'pending_approval' AND NEW.status = 'pending_approval' THEN
    IF NEW.name_snapshot IS DISTINCT FROM OLD.name_snapshot
       OR NEW.description_snapshot IS DISTINCT FROM OLD.description_snapshot
       OR NEW.duration_value IS DISTINCT FROM OLD.duration_value
       OR NEW.duration_unit IS DISTINCT FROM OLD.duration_unit
       OR NEW.start_date_policy IS DISTINCT FROM OLD.start_date_policy
       OR NEW.allow_custom_duration IS DISTINCT FROM OLD.allow_custom_duration
       OR NEW.branch_availability_mode IS DISTINCT FROM OLD.branch_availability_mode
       OR NEW.customer_eligibility_mode IS DISTINCT FROM OLD.customer_eligibility_mode
       OR NEW.class_consumption_mode IS DISTINCT FROM OLD.class_consumption_mode THEN
      RAISE EXCEPTION 'Cannot edit a plan version while it is pending approval.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_plan_version_immutable() FROM PUBLIC;

CREATE TRIGGER trg_mpv_immutable
  BEFORE UPDATE OR DELETE ON public.membership_plan_versions
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_plan_version_immutable();

-- 4. Version-specific pricing with btree_gist non-overlapping active window constraint
CREATE TABLE public.membership_plan_prices (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id         uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  plan_version_id         uuid NOT NULL,
  currency_id             uuid NOT NULL REFERENCES public.currencies(id) ON DELETE RESTRICT,
  amount                  numeric(12,2) NOT NULL,
  original_amount         numeric(12,2) NULL,
  min_allowed_price       numeric(12,2) NOT NULL DEFAULT 0,
  default_discount_amount numeric(12,2) NOT NULL DEFAULT 0,
  tax_rate_percent        numeric(5,2) NOT NULL DEFAULT 0,
  tax_inclusive           boolean NOT NULL DEFAULT false,
  is_active               boolean NOT NULL DEFAULT true,
  valid_from              timestamptz NOT NULL DEFAULT now(),
  valid_until             timestamptz NULL,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mpp_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mpp_version_fk FOREIGN KEY (organization_id, plan_version_id)
    REFERENCES public.membership_plan_versions(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT mpp_amount_chk CHECK (amount >= 0),
  CONSTRAINT mpp_original_amount_chk CHECK (original_amount IS NULL OR original_amount >= 0),
  CONSTRAINT mpp_min_price_chk CHECK (min_allowed_price >= 0 AND min_allowed_price <= amount),
  CONSTRAINT mpp_default_discount_chk CHECK (default_discount_amount >= 0 AND default_discount_amount <= amount),
  CONSTRAINT mpp_tax_rate_chk CHECK (tax_rate_percent >= 0 AND tax_rate_percent <= 100),
  CONSTRAINT mpp_valid_window_chk CHECK (valid_until IS NULL OR valid_until > valid_from),
  CONSTRAINT mpp_no_overlapping_active_prices EXCLUDE USING gist (
    plan_version_id WITH =,
    currency_id WITH =,
    tstzrange(valid_from, COALESCE(valid_until, 'infinity'::timestamptz), '[)') WITH &&
  ) WHERE (is_active = true)
);

DROP TRIGGER IF EXISTS trg_mpp_updated_at ON public.membership_plan_prices;
CREATE TRIGGER trg_mpp_updated_at
  BEFORE UPDATE ON public.membership_plan_prices
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- 5. Link subscriptions and subscription snapshots directly to immutable plan_version_id
ALTER TABLE public.membership_subscriptions
  ADD COLUMN IF NOT EXISTS plan_version_id uuid NULL;

ALTER TABLE public.membership_subscriptions
  ADD CONSTRAINT ms_plan_version_fk
  FOREIGN KEY (organization_id, plan_version_id)
  REFERENCES public.membership_plan_versions(organization_id, id)
  ON DELETE RESTRICT;

ALTER TABLE public.subscription_plan_snapshots
  ADD COLUMN IF NOT EXISTS plan_version_id uuid NULL;

ALTER TABLE public.subscription_plan_snapshots
  ADD CONSTRAINT sps_plan_version_fk
  FOREIGN KEY (organization_id, plan_version_id)
  REFERENCES public.membership_plan_versions(organization_id, id)
  ON DELETE RESTRICT;

COMMIT;
