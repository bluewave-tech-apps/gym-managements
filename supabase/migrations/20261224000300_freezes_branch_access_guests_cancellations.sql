-- =============================================================================
-- Migration 20261224000300: Freezes Extensions, Materialized Branch Access,
--   Guest Passes & Subscription Cancellation Requests
-- Rollback:
--   DROP TABLE IF EXISTS public.subscription_cancellation_requests,
--     public.subscription_guest_passes, public.subscription_branch_access CASCADE;
-- =============================================================================

BEGIN;

-- 1. Extend public.membership_freezes -----------------------------------------
ALTER TABLE public.membership_freezes
  ADD COLUMN IF NOT EXISTS member_id uuid,
  ADD COLUMN IF NOT EXISTS end_date_exclusive date GENERATED ALWAYS AS (end_date + 1) STORED,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS decided_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS rejected_reason text,
  ADD COLUMN IF NOT EXISTS idempotency_key text;

UPDATE public.membership_freezes f
SET member_id = s.member_id
FROM public.membership_subscriptions s
WHERE s.organization_id = f.organization_id
  AND s.id = f.subscription_id
  AND f.member_id IS NULL;

ALTER TABLE public.membership_freezes
  DROP CONSTRAINT IF EXISTS mf_member_fk,
  DROP CONSTRAINT IF EXISTS mf_status_chk;

ALTER TABLE public.membership_freezes
  ADD CONSTRAINT mf_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT mf_status_chk
    CHECK (status IN ('pending', 'approved', 'rejected', 'active', 'completed', 'cancelled'));

-- Ensure GiST non-overlap also considers 'approved' freezes
ALTER TABLE public.membership_freezes
  DROP CONSTRAINT IF EXISTS mf_no_overlap_excl;

ALTER TABLE public.membership_freezes
  ADD CONSTRAINT mf_no_overlap_excl EXCLUDE USING gist (
    subscription_id WITH =,
    daterange(start_date, end_date, '[]') WITH &&
  ) WHERE (status IN ('pending', 'approved', 'active', 'completed'));

CREATE UNIQUE INDEX IF NOT EXISTS uq_mf_org_idempotency
  ON public.membership_freezes (organization_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_mf_org_member
  ON public.membership_freezes (organization_id, member_id, created_at DESC)
  WHERE member_id IS NOT NULL;

-- 2. Materialized Subscription Branch Access (stores ALLOWED + DENIED rows) ---
CREATE TABLE IF NOT EXISTS public.subscription_branch_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  subscription_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  access_type text NOT NULL,
  source_type text NOT NULL,
  valid_from date NOT NULL,
  valid_until_exclusive date NOT NULL,
  reason text,
  override_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT sba_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT sba_sub_branch_key UNIQUE (subscription_id, branch_id),
  CONSTRAINT sba_sub_fk
    FOREIGN KEY (organization_id, subscription_id)
    REFERENCES public.membership_subscriptions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT sba_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT sba_access_type_chk CHECK (access_type IN ('allowed', 'denied')),
  CONSTRAINT sba_source_type_chk CHECK (source_type IN ('plan', 'gym_policy', 'override')),
  CONSTRAINT sba_dates_chk CHECK (valid_until_exclusive > valid_from)
);

CREATE INDEX IF NOT EXISTS idx_sba_lookup
  ON public.subscription_branch_access (organization_id, subscription_id, branch_id, access_type);

CREATE INDEX IF NOT EXISTS idx_sba_org_branch
  ON public.subscription_branch_access (organization_id, branch_id, access_type);

DROP TRIGGER IF EXISTS trg_subscription_branch_access_updated_at ON public.subscription_branch_access;
CREATE TRIGGER trg_subscription_branch_access_updated_at
  BEFORE UPDATE ON public.subscription_branch_access
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.subscription_branch_access IS 'Materialized effective branch access matrix (both allowed & denied rows) combining gym policy, plan rules, and overrides.';

-- 3. Guest Passes (hashed token only, half-open validity, reserve-on-issue) ----
CREATE TABLE IF NOT EXISTS public.subscription_guest_passes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  subscription_id uuid NOT NULL,
  entitlement_id uuid NOT NULL,
  guest_member_id uuid,
  guest_name text NOT NULL,
  guest_phone text,
  pass_code_prefix text NOT NULL,
  pass_code_hash text NOT NULL,
  valid_from date NOT NULL,
  valid_until_exclusive date NOT NULL,
  status text NOT NULL DEFAULT 'issued',
  used_at timestamptz,
  used_branch_id uuid,
  processed_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  issued_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  revoked_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  revoke_reason text,
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT sgp_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT sgp_pass_hash_key UNIQUE (pass_code_hash),
  CONSTRAINT sgp_sub_fk
    FOREIGN KEY (organization_id, subscription_id)
    REFERENCES public.membership_subscriptions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT sgp_ent_fk
    FOREIGN KEY (organization_id, entitlement_id)
    REFERENCES public.subscription_entitlements(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT sgp_guest_member_fk
    FOREIGN KEY (organization_id, guest_member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT sgp_used_branch_fk
    FOREIGN KEY (organization_id, used_branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT sgp_guest_name_chk CHECK (char_length(btrim(guest_name)) BETWEEN 2 AND 150),
  CONSTRAINT sgp_prefix_len_chk CHECK (char_length(pass_code_prefix) BETWEEN 4 AND 16),
  CONSTRAINT sgp_hash_len_chk CHECK (char_length(pass_code_hash) >= 64),
  CONSTRAINT sgp_dates_chk CHECK (valid_until_exclusive > valid_from),
  CONSTRAINT sgp_status_chk CHECK (status IN ('issued', 'used', 'expired', 'revoked')),
  CONSTRAINT sgp_used_fields_chk CHECK (
    status <> 'used' OR (used_at IS NOT NULL AND used_branch_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_sgp_org_idempotency
  ON public.subscription_guest_passes (organization_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sgp_org_sub_status
  ON public.subscription_guest_passes (organization_id, subscription_id, status);

CREATE INDEX IF NOT EXISTS idx_sgp_expiry_due
  ON public.subscription_guest_passes (status, valid_until_exclusive)
  WHERE status = 'issued';

DROP TRIGGER IF EXISTS trg_subscription_guest_passes_updated_at ON public.subscription_guest_passes;
CREATE TRIGGER trg_subscription_guest_passes_updated_at
  BEFORE UPDATE ON public.subscription_guest_passes
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.subscription_guest_passes IS 'Single-use guest passes backed by subscription_entitlements. Plaintext code is never stored (SHA-256 hash only).';

-- 4. Subscription Cancellation Requests (approval + refund workflow) ----------
CREATE TABLE IF NOT EXISTS public.subscription_cancellation_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  subscription_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  requested_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  cancellation_type text NOT NULL DEFAULT 'standard',
  cancellation_reason text NOT NULL,
  status text NOT NULL DEFAULT 'requested',
  approval_request_id uuid REFERENCES public.approval_requests(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  rejected_reason text,
  refund_required boolean NOT NULL DEFAULT false,
  refund_policy_used text NOT NULL DEFAULT 'manual_override',
  suggested_refund_amount numeric(12, 2),
  refund_amount numeric(12, 2),
  currency_code char(3) NOT NULL DEFAULT 'EGP',
  refund_id uuid,
  completed_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  completed_at timestamptz,
  idempotency_key text,
  requested_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT subcr_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT subcr_sub_fk
    FOREIGN KEY (organization_id, subscription_id)
    REFERENCES public.membership_subscriptions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT subcr_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT subcr_refund_fk
    FOREIGN KEY (organization_id, refund_id)
    REFERENCES public.payment_refunds(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT subcr_type_chk CHECK (cancellation_type IN (
    'standard', 'non_payment', 'medical', 'relocation', 'upgrade_replace', 'admin'
  )),
  CONSTRAINT subcr_status_chk CHECK (status IN (
    'requested', 'under_review', 'rejected', 'approved',
    'refund_pending', 'cancellation_pending', 'completed'
  )),
  CONSTRAINT subcr_policy_chk CHECK (refund_policy_used IN ('manual_override', 'full', 'prorated_by_days', 'no_refund')),
  CONSTRAINT subcr_reason_chk CHECK (char_length(btrim(cancellation_reason)) >= 3),
  CONSTRAINT subcr_refund_amt_chk CHECK (refund_amount IS NULL OR refund_amount >= 0),
  CONSTRAINT subcr_suggested_amt_chk CHECK (suggested_refund_amount IS NULL OR suggested_refund_amount >= 0),
  CONSTRAINT subcr_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$')
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_subcr_one_open_per_sub
  ON public.subscription_cancellation_requests (subscription_id)
  WHERE status IN ('requested', 'under_review', 'approved', 'refund_pending', 'cancellation_pending');

CREATE UNIQUE INDEX IF NOT EXISTS uq_subcr_org_idempotency
  ON public.subscription_cancellation_requests (organization_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_subcr_org_branch_status
  ON public.subscription_cancellation_requests (organization_id, branch_id, status, requested_at DESC);

DROP TRIGGER IF EXISTS trg_subscription_cancellation_requests_updated_at ON public.subscription_cancellation_requests;
CREATE TRIGGER trg_subscription_cancellation_requests_updated_at
  BEFORE UPDATE ON public.subscription_cancellation_requests
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.subscription_cancellation_requests IS 'Controlled subscription cancellation workflow integrated with approval_requests and payment_refunds.';

COMMIT;
