-- =============================================================================
-- Migration 20261224000200: Membership Entitlements Engine Schema
--   - public.subscription_entitlements (NEW)
--   - public.subscription_entitlement_balances (NEW, period-based half-open)
--   - public.entitlement_usage_ledger (drift-safe baseline + additive evolution)
-- Rollback:
--   DROP TABLE IF EXISTS public.subscription_entitlement_balances,
--     public.subscription_entitlements CASCADE;
-- =============================================================================

BEGIN;

-- 1. Operational Subscription Entitlements ------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  subscription_id uuid NOT NULL,
  plan_entitlement_id uuid,
  entitlement_definition_id uuid NOT NULL REFERENCES public.membership_benefit_types(id) ON DELETE RESTRICT,
  entitlement_code_snapshot text NOT NULL,
  entitlement_name_snapshot text NOT NULL,
  value_type_snapshot text NOT NULL,
  limit_type text NOT NULL,
  total_quantity integer,
  valid_from date NOT NULL,
  valid_until_exclusive date NOT NULL,
  reset_policy text NOT NULL DEFAULT 'never',
  reset_anchor text NOT NULL DEFAULT 'subscription',
  carry_forward_policy text NOT NULL DEFAULT 'none',
  carry_forward_limit integer,
  freeze_behavior text NOT NULL DEFAULT 'pause_validity',
  rules_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT se_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT se_sub_code_key UNIQUE (subscription_id, entitlement_code_snapshot),
  CONSTRAINT se_sub_fk
    FOREIGN KEY (organization_id, subscription_id)
    REFERENCES public.membership_subscriptions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT se_plan_ent_fk
    FOREIGN KEY (plan_entitlement_id)
    REFERENCES public.membership_plan_benefits(id) ON DELETE SET NULL,
  CONSTRAINT se_limit_type_chk CHECK (limit_type IN ('unlimited', 'limited', 'boolean')),
  CONSTRAINT se_qty_limit_chk CHECK (
    (limit_type = 'limited' AND total_quantity IS NOT NULL AND total_quantity >= 0)
    OR (limit_type IN ('unlimited', 'boolean') AND total_quantity IS NULL)
  ),
  CONSTRAINT se_dates_chk CHECK (valid_until_exclusive > valid_from),
  CONSTRAINT se_reset_policy_chk CHECK (reset_policy IN ('never', 'daily', 'weekly', 'monthly')),
  CONSTRAINT se_reset_anchor_chk CHECK (reset_anchor IN ('subscription', 'calendar')),
  CONSTRAINT se_carry_policy_chk CHECK (carry_forward_policy IN ('none', 'allowed')),
  CONSTRAINT se_carry_limit_chk CHECK (carry_forward_limit IS NULL OR carry_forward_limit >= 0),
  CONSTRAINT se_freeze_behavior_chk CHECK (freeze_behavior IN ('pause_validity', 'preserve_balance', 'continue_validity')),
  CONSTRAINT se_rules_obj_chk CHECK (jsonb_typeof(rules_snapshot) = 'object'),
  CONSTRAINT se_status_chk CHECK (status IN ('pending', 'active', 'frozen', 'expired', 'cancelled'))
);

CREATE INDEX IF NOT EXISTS idx_se_org_sub_status
  ON public.subscription_entitlements (organization_id, subscription_id, status);

CREATE INDEX IF NOT EXISTS idx_se_org_def_status
  ON public.subscription_entitlements (organization_id, entitlement_definition_id, status);

DROP TRIGGER IF EXISTS trg_subscription_entitlements_updated_at ON public.subscription_entitlements;
CREATE TRIGGER trg_subscription_entitlements_updated_at
  BEFORE UPDATE ON public.subscription_entitlements
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.subscription_entitlements IS 'Operational per-subscription entitlements materialized from immutable snapshots using half-open [valid_from, valid_until_exclusive).';

-- 2. Period-Based Entitlement Balance Projections -----------------------------
CREATE TABLE IF NOT EXISTS public.subscription_entitlement_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  entitlement_id uuid NOT NULL,
  period_start date NOT NULL,
  period_end_exclusive date NOT NULL,
  granted_quantity integer NOT NULL DEFAULT 0,
  reserved_quantity integer NOT NULL DEFAULT 0,
  consumed_quantity integer NOT NULL DEFAULT 0,
  adjusted_quantity integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT seb_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT seb_entitlement_period_key UNIQUE (entitlement_id, period_start),
  CONSTRAINT seb_entitlement_fk
    FOREIGN KEY (organization_id, entitlement_id)
    REFERENCES public.subscription_entitlements(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT seb_period_chk CHECK (period_end_exclusive > period_start),
  CONSTRAINT seb_non_neg_chk CHECK (
    granted_quantity >= 0 AND reserved_quantity >= 0 AND consumed_quantity >= 0
  ),
  CONSTRAINT seb_no_overdraft_chk CHECK (
    (granted_quantity + adjusted_quantity) >= (reserved_quantity + consumed_quantity)
  )
);

CREATE INDEX IF NOT EXISTS idx_seb_org_ent_period
  ON public.subscription_entitlement_balances (organization_id, entitlement_id, period_start DESC);

CREATE INDEX IF NOT EXISTS idx_seb_period_end
  ON public.subscription_entitlement_balances (period_end_exclusive);

DROP TRIGGER IF EXISTS trg_subscription_entitlement_balances_updated_at ON public.subscription_entitlement_balances;
CREATE TRIGGER trg_subscription_entitlement_balances_updated_at
  BEFORE UPDATE ON public.subscription_entitlement_balances
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.subscription_entitlement_balances IS 'Concurrency-safe period balance projections: available = granted + adjusted - reserved - consumed over [period_start, period_end_exclusive).';

-- 3. Drift-safe baseline + additive evolution of existing entitlement_usage_ledger
CREATE TABLE IF NOT EXISTS public.entitlement_usage_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  subscription_id uuid NOT NULL,
  member_id uuid NOT NULL,
  benefit_type_id uuid NOT NULL REFERENCES public.membership_benefit_types(id) ON DELETE RESTRICT,
  benefit_code text NOT NULL,
  delta integer NOT NULL,
  source_type text NOT NULL,
  source_id uuid NOT NULL,
  idempotency_key text NOT NULL,
  reason text,
  actor_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT eul_org_idem_key UNIQUE (organization_id, idempotency_key),
  CONSTRAINT eul_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT eul_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT eul_sub_fk
    FOREIGN KEY (organization_id, subscription_id)
    REFERENCES public.membership_subscriptions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT eul_delta_nonzero_chk CHECK (delta <> 0)
);

ALTER TABLE public.entitlement_usage_ledger
  ADD COLUMN IF NOT EXISTS entitlement_id uuid,
  ADD COLUMN IF NOT EXISTS operation_type text,
  ADD COLUMN IF NOT EXISTS quantity integer,
  ADD COLUMN IF NOT EXISTS reference_type text,
  ADD COLUMN IF NOT EXISTS reference_id uuid,
  ADD COLUMN IF NOT EXISTS period_start date,
  ADD COLUMN IF NOT EXISTS period_end_exclusive date,
  ADD COLUMN IF NOT EXISTS performed_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS adjustment_reason text,
  ADD COLUMN IF NOT EXISTS adjustment_reference text,
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS reversed_entry_id uuid REFERENCES public.entitlement_usage_ledger(id) ON DELETE RESTRICT;

-- Backfill new columns for any pre-existing ledger rows
UPDATE public.entitlement_usage_ledger
SET
  operation_type = COALESCE(operation_type, CASE WHEN delta > 0 THEN 'grant' ELSE 'consume' END),
  quantity = COALESCE(quantity, abs(delta)),
  reference_type = COALESCE(reference_type, source_type),
  reference_id = COALESCE(reference_id, source_id),
  performed_by = COALESCE(performed_by, actor_user_id)
WHERE operation_type IS NULL OR quantity IS NULL;

ALTER TABLE public.entitlement_usage_ledger
  DROP CONSTRAINT IF EXISTS eul_entitlement_fk,
  DROP CONSTRAINT IF EXISTS eul_source_type_chk,
  DROP CONSTRAINT IF EXISTS eul_operation_type_chk,
  DROP CONSTRAINT IF EXISTS eul_quantity_chk,
  DROP CONSTRAINT IF EXISTS eul_period_chk,
  DROP CONSTRAINT IF EXISTS eul_adjustment_reason_chk;

ALTER TABLE public.entitlement_usage_ledger
  ADD CONSTRAINT eul_entitlement_fk
    FOREIGN KEY (organization_id, entitlement_id)
    REFERENCES public.subscription_entitlements(organization_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT eul_source_type_chk CHECK (source_type IN (
    'class_booking', 'class_cancellation', 'pt_session', 'guest_pass',
    'manual_adjustment', 'subscription_activation', 'period_reset',
    'period_expire', 'reversal', 'attendance', 'freeze'
  )),
  ADD CONSTRAINT eul_operation_type_chk CHECK (operation_type IS NULL OR operation_type IN (
    'grant', 'reserve', 'consume', 'release', 'adjustment', 'reversal', 'expire'
  )),
  ADD CONSTRAINT eul_quantity_chk CHECK (quantity IS NULL OR quantity > 0),
  ADD CONSTRAINT eul_period_chk CHECK (
    (period_start IS NULL AND period_end_exclusive IS NULL)
    OR (period_start IS NOT NULL AND period_end_exclusive IS NOT NULL AND period_end_exclusive > period_start)
  ),
  ADD CONSTRAINT eul_adjustment_reason_chk CHECK (
    operation_type IS DISTINCT FROM 'adjustment'
    OR (adjustment_reason IS NOT NULL AND char_length(btrim(adjustment_reason)) >= 3)
  );

CREATE INDEX IF NOT EXISTS idx_eul_org_ent_created
  ON public.entitlement_usage_ledger (organization_id, entitlement_id, created_at DESC)
  WHERE entitlement_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_eul_org_member_created
  ON public.entitlement_usage_ledger (organization_id, member_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_eul_reversed_entry
  ON public.entitlement_usage_ledger (reversed_entry_id)
  WHERE reversed_entry_id IS NOT NULL;

-- Ensure immutability trigger exists (safe if already installed on live DB)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_entitlement_usage_ledger_immutable'
      AND tgrelid = 'public.entitlement_usage_ledger'::regclass
  ) THEN
    CREATE TRIGGER trg_entitlement_usage_ledger_immutable
      BEFORE UPDATE OR DELETE ON public.entitlement_usage_ledger
      FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();
  END IF;
END;
$$;

COMMENT ON TABLE public.entitlement_usage_ledger IS 'Append-only entitlement ledger shared by subscriptions, classes, PT, guest passes, and adjustments.';

COMMIT;
