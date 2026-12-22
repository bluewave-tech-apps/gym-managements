-- =============================================================================
-- Migration 0018: Subscriptions, Immutable Snapshots, Freezes & Status History
-- Rollback: DROP TABLE IF EXISTS public.subscription_status_history,
--   public.membership_freezes, public.subscription_benefit_snapshots,
--   public.membership_subscriptions CASCADE;
-- =============================================================================

BEGIN;

SET LOCAL search_path = public, extensions;

-- 1. Membership Subscriptions -------------------------------------------------
CREATE TABLE public.membership_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  subscription_number text NOT NULL,
  member_id uuid NOT NULL,
  plan_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  renewed_from_subscription_id uuid,
  start_date date NOT NULL,
  original_end_date date NOT NULL,
  end_date date NOT NULL,
  duration_snapshot jsonb NOT NULL,
  plan_snapshot jsonb NOT NULL,
  original_price numeric(12, 2) NOT NULL,
  discount_amount numeric(12, 2) NOT NULL DEFAULT 0,
  tax_amount numeric(12, 2) NOT NULL DEFAULT 0,
  final_price numeric(12, 2) NOT NULL,
  currency_code char(3) NOT NULL DEFAULT 'EGP',
  payment_status text NOT NULL DEFAULT 'pending',
  status text NOT NULL DEFAULT 'pending_payment',
  status_reason text,
  activated_at timestamptz,
  cancelled_at timestamptz,
  suspended_at timestamptz,
  idempotency_key text,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ms_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT ms_org_number_key UNIQUE (organization_id, subscription_number),
  CONSTRAINT ms_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT ms_plan_fk
    FOREIGN KEY (organization_id, plan_id)
    REFERENCES public.membership_plans(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT ms_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT ms_renewed_from_fk
    FOREIGN KEY (organization_id, renewed_from_subscription_id)
    REFERENCES public.membership_subscriptions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT ms_orig_end_chk CHECK (original_end_date >= start_date),
  CONSTRAINT ms_end_chk CHECK (end_date >= start_date),
  CONSTRAINT ms_duration_obj_chk CHECK (jsonb_typeof(duration_snapshot) = 'object'),
  CONSTRAINT ms_plan_obj_chk CHECK (jsonb_typeof(plan_snapshot) = 'object'),
  CONSTRAINT ms_orig_price_chk CHECK (original_price >= 0),
  CONSTRAINT ms_discount_chk CHECK (discount_amount >= 0 AND discount_amount <= original_price),
  CONSTRAINT ms_tax_chk CHECK (tax_amount >= 0),
  CONSTRAINT ms_final_price_chk CHECK (final_price >= 0 AND final_price = original_price - discount_amount + tax_amount),
  CONSTRAINT ms_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT ms_payment_status_chk CHECK (payment_status IN ('pending', 'completed', 'failed', 'refunded', 'cancelled')),
  CONSTRAINT ms_status_chk CHECK (status IN ('pending_payment', 'scheduled', 'active', 'frozen', 'expired', 'cancelled', 'suspended')),
  CONSTRAINT ms_no_overlap_active_excl EXCLUDE USING gist (
    organization_id WITH =,
    member_id WITH =,
    daterange(start_date, end_date, '[]') WITH &&
  ) WHERE (status IN ('scheduled', 'active', 'frozen'))
);

CREATE UNIQUE INDEX uq_subs_org_idempotency
  ON public.membership_subscriptions (organization_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX idx_subs_org_member_status
  ON public.membership_subscriptions (organization_id, member_id, status, end_date DESC);

CREATE INDEX idx_subs_org_branch_status
  ON public.membership_subscriptions (organization_id, branch_id, status);

CREATE INDEX idx_subs_lifecycle_due
  ON public.membership_subscriptions (status, start_date, end_date)
  WHERE status IN ('scheduled', 'active', 'frozen');

CREATE INDEX idx_subs_renewed_from
  ON public.membership_subscriptions (renewed_from_subscription_id)
  WHERE renewed_from_subscription_id IS NOT NULL;

CREATE TRIGGER trg_membership_subscriptions_updated_at
  BEFORE UPDATE ON public.membership_subscriptions
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- Prevent active/scheduled/frozen state without completed payment
CREATE OR REPLACE FUNCTION app_security.guard_subscription_payment_gate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status IN ('scheduled', 'active', 'frozen') AND NEW.payment_status <> 'completed' THEN
    RAISE EXCEPTION 'Subscription cannot be % without completed full payment (current: %)',
      NEW.status, NEW.payment_status
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_subscription_payment_gate() FROM PUBLIC;

CREATE TRIGGER trg_subs_payment_gate
  BEFORE INSERT OR UPDATE OF status, payment_status ON public.membership_subscriptions
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_subscription_payment_gate();

COMMENT ON TABLE public.membership_subscriptions IS 'Member subscriptions with immutable plan/price snapshots, overlap exclusion, and payment-gated activation.';

-- 2. Immutable Subscription Benefit Snapshots ---------------------------------
CREATE TABLE public.subscription_benefit_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  subscription_id uuid NOT NULL,
  benefit_type_id uuid NOT NULL REFERENCES public.membership_benefit_types(id) ON DELETE RESTRICT,
  benefit_code text NOT NULL,
  benefit_name text NOT NULL,
  value_type text NOT NULL,
  is_enabled boolean NOT NULL,
  config_value jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT sbs_sub_code_key UNIQUE (subscription_id, benefit_code),
  CONSTRAINT sbs_sub_fk
    FOREIGN KEY (organization_id, subscription_id)
    REFERENCES public.membership_subscriptions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT sbs_config_obj_chk CHECK (jsonb_typeof(config_value) = 'object')
);

CREATE INDEX idx_sbs_org_sub
  ON public.subscription_benefit_snapshots (organization_id, subscription_id);

CREATE TRIGGER trg_sbs_immutable
  BEFORE UPDATE OR DELETE ON public.subscription_benefit_snapshots
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

-- 3. Membership Freezes -------------------------------------------------------
CREATE TABLE public.membership_freezes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  subscription_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  planned_days integer NOT NULL,
  actual_days integer,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  requested_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  approval_request_id uuid REFERENCES public.approval_requests(id) ON DELETE SET NULL,
  resumed_early_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mf_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mf_sub_fk
    FOREIGN KEY (organization_id, subscription_id)
    REFERENCES public.membership_subscriptions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mf_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mf_dates_chk CHECK (end_date >= start_date),
  CONSTRAINT mf_planned_days_chk CHECK (planned_days = (end_date - start_date) + 1),
  CONSTRAINT mf_actual_days_chk CHECK (actual_days IS NULL OR actual_days >= 0),
  CONSTRAINT mf_reason_chk CHECK (char_length(btrim(reason)) >= 3),
  CONSTRAINT mf_status_chk CHECK (status IN ('pending', 'active', 'completed', 'cancelled')),
  CONSTRAINT mf_no_overlap_excl EXCLUDE USING gist (
    subscription_id WITH =,
    daterange(start_date, end_date, '[]') WITH &&
  ) WHERE (status IN ('pending', 'active', 'completed'))
);

CREATE INDEX idx_mf_org_sub_status
  ON public.membership_freezes (organization_id, subscription_id, status);

CREATE INDEX idx_mf_active_due
  ON public.membership_freezes (status, end_date)
  WHERE status = 'active';

CREATE TRIGGER trg_membership_freezes_updated_at
  BEFORE UPDATE ON public.membership_freezes
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- 4. Append-only Subscription Status History ----------------------------------
CREATE TABLE public.subscription_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  subscription_id uuid NOT NULL,
  from_status text,
  to_status text NOT NULL,
  reason text,
  source text NOT NULL DEFAULT 'user',
  actor_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ssh_sub_fk
    FOREIGN KEY (organization_id, subscription_id)
    REFERENCES public.membership_subscriptions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT ssh_source_chk CHECK (source IN ('user', 'system_job', 'payment', 'freeze', 'refund')),
  CONSTRAINT ssh_meta_obj_chk CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX idx_ssh_org_sub_created
  ON public.subscription_status_history (organization_id, subscription_id, created_at DESC);

CREATE TRIGGER trg_ssh_immutable
  BEFORE UPDATE OR DELETE ON public.subscription_status_history
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

COMMIT;
