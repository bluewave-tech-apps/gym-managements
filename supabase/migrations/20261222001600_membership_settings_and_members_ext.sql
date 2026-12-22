-- =============================================================================
-- Migration 0016: pg_cron, Membership Settings, Members Extensions, QR Credentials
-- Rollback: DROP TABLE IF EXISTS public.member_credentials, public.membership_settings CASCADE;
-- =============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_cron;

-- 1. Organization-level membership lifecycle settings (1:1 per org) -----------
CREATE TABLE public.membership_settings (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE RESTRICT,
  require_national_id boolean NOT NULL DEFAULT false,
  require_verified_account_for_active_member boolean NOT NULL DEFAULT false,
  duplicate_phone_policy text NOT NULL DEFAULT 'block',
  duplicate_national_id_policy text NOT NULL DEFAULT 'block',
  multi_branch_access_mode text NOT NULL DEFAULT 'all_branches',
  default_tax_rate_percent numeric(5, 2) NOT NULL DEFAULT 0,
  max_auto_discount_percent numeric(5, 2) NOT NULL DEFAULT 10,
  expiring_soon_days integer NOT NULL DEFAULT 7,
  qr_auto_issue_on_member_create boolean NOT NULL DEFAULT true,
  member_code_prefix text NOT NULL DEFAULT 'MEM',
  subscription_code_prefix text NOT NULL DEFAULT 'SUB',
  payment_code_prefix text NOT NULL DEFAULT 'PAY',
  refund_code_prefix text NOT NULL DEFAULT 'REF',
  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ms_dup_phone_policy_chk CHECK (duplicate_phone_policy IN ('allow', 'warn', 'block')),
  CONSTRAINT ms_dup_natid_policy_chk CHECK (duplicate_national_id_policy IN ('allow', 'warn', 'block')),
  CONSTRAINT ms_branch_mode_chk CHECK (multi_branch_access_mode IN ('all_branches', 'home_branch_only', 'selected_branches')),
  CONSTRAINT ms_tax_rate_chk CHECK (default_tax_rate_percent BETWEEN 0 AND 100),
  CONSTRAINT ms_max_discount_chk CHECK (max_auto_discount_percent BETWEEN 0 AND 100),
  CONSTRAINT ms_expiring_days_chk CHECK (expiring_soon_days BETWEEN 1 AND 60),
  CONSTRAINT ms_member_prefix_chk CHECK (member_code_prefix ~ '^[A-Z0-9]{2,8}$'),
  CONSTRAINT ms_sub_prefix_chk CHECK (subscription_code_prefix ~ '^[A-Z0-9]{2,8}$'),
  CONSTRAINT ms_pay_prefix_chk CHECK (payment_code_prefix ~ '^[A-Z0-9]{2,8}$'),
  CONSTRAINT ms_ref_prefix_chk CHECK (refund_code_prefix ~ '^[A-Z0-9]{2,8}$')
);

COMMENT ON TABLE public.membership_settings IS 'Per-organization membership lifecycle policies (duplicates, tax, discounts, QR, prefixes).';

CREATE TRIGGER trg_membership_settings_updated_at
  BEFORE UPDATE ON public.membership_settings
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- 2. Extend public.members (Q1: A — walk-ins allowed without Auth user) -------
UPDATE public.members SET status = 'active' WHERE status = 'frozen';

ALTER TABLE public.members
  DROP CONSTRAINT IF EXISTS members_active_requires_user_chk,
  DROP CONSTRAINT IF EXISTS members_status_chk;

ALTER TABLE public.members
  ADD CONSTRAINT members_status_chk
    CHECK (status IN ('pending', 'active', 'inactive', 'blocked', 'suspended', 'archived'));

ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS first_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS last_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS primary_phone text,
  ADD COLUMN IF NOT EXISTS alternative_phone text,
  ADD COLUMN IF NOT EXISTS email extensions.citext,
  ADD COLUMN IF NOT EXISTS national_id text,
  ADD COLUMN IF NOT EXISTS address text,
  ADD COLUMN IF NOT EXISTS profile_image_path text,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS registration_branch_id uuid,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL;

-- Backfill first/last name from linked app_users where available
UPDATE public.members m
SET
  first_name = COALESCE(NULLIF(split_part(btrim(u.full_name), ' ', 1), ''), m.member_number),
  last_name = CASE
    WHEN strpos(btrim(u.full_name), ' ') > 0
      THEN btrim(substr(btrim(u.full_name), strpos(btrim(u.full_name), ' ') + 1))
    ELSE ''
  END,
  email = COALESCE(m.email, u.email)
FROM public.app_users u
WHERE m.user_id = u.id
  AND btrim(m.first_name) = '';

ALTER TABLE public.members
  DROP CONSTRAINT IF EXISTS members_registration_branch_fk;

ALTER TABLE public.members
  ADD CONSTRAINT members_registration_branch_fk
    FOREIGN KEY (organization_id, registration_branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_members_org_branch_status
  ON public.members (organization_id, registration_branch_id, status);

CREATE INDEX IF NOT EXISTS idx_members_org_phone
  ON public.members (organization_id, primary_phone)
  WHERE primary_phone IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_members_org_national_id
  ON public.members (organization_id, national_id)
  WHERE national_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_members_name_trgm
  ON public.members USING gin ((first_name || ' ' || last_name) extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_members_email_trgm
  ON public.members USING gin ((email::text) extensions.gin_trgm_ops)
  WHERE email IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_members_phone_trgm
  ON public.members USING gin (primary_phone extensions.gin_trgm_ops)
  WHERE primary_phone IS NOT NULL;

-- Enforce duplicate block policy configured in membership_settings
CREATE OR REPLACE FUNCTION app_security.guard_member_duplicates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_phone_policy text := 'block';
  v_natid_policy text := 'block';
  v_req_natid boolean := false;
BEGIN
  SELECT
    COALESCE(ms.duplicate_phone_policy, 'block'),
    COALESCE(ms.duplicate_national_id_policy, 'block'),
    COALESCE(ms.require_national_id, false)
  INTO v_phone_policy, v_natid_policy, v_req_natid
  FROM public.membership_settings ms
  WHERE ms.organization_id = NEW.organization_id;

  IF v_req_natid AND (NEW.national_id IS NULL OR btrim(NEW.national_id) = '') THEN
    RAISE EXCEPTION 'National ID is required by organization policy'
      USING ERRCODE = '23514';
  END IF;

  IF v_phone_policy = 'block' AND NEW.primary_phone IS NOT NULL AND btrim(NEW.primary_phone) <> '' THEN
    IF EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.organization_id = NEW.organization_id
        AND m.id IS DISTINCT FROM NEW.id
        AND m.status <> 'archived'
        AND m.primary_phone = NEW.primary_phone
    ) THEN
      RAISE EXCEPTION 'A member with this primary phone already exists'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  IF v_natid_policy = 'block' AND NEW.national_id IS NOT NULL AND btrim(NEW.national_id) <> '' THEN
    IF EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.organization_id = NEW.organization_id
        AND m.id IS DISTINCT FROM NEW.id
        AND m.status <> 'archived'
        AND m.national_id = NEW.national_id
    ) THEN
      RAISE EXCEPTION 'A member with this national ID already exists'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_member_duplicates() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_members_guard_duplicates ON public.members;
CREATE TRIGGER trg_members_guard_duplicates
  BEFORE INSERT OR UPDATE OF primary_phone, national_id, status ON public.members
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_member_duplicates();

COMMENT ON TABLE public.members IS 'Gym member profiles. Supports walk-ins (optional user_id) per Q1:A; status is independent of subscriptions and auth.users.';

-- 3. Opaque QR / access credentials (zero PII, SHA-256 hash only) -------------
CREATE TABLE public.member_credentials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  member_id uuid NOT NULL,
  credential_type text NOT NULL DEFAULT 'qr',
  credential_prefix text NOT NULL,
  token_hash text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  issued_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  revoked_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  revocation_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mc_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mc_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mc_token_hash_key UNIQUE (token_hash),
  CONSTRAINT mc_type_chk CHECK (credential_type IN ('qr', 'rfid', 'nfc')),
  CONSTRAINT mc_status_chk CHECK (status IN ('active', 'revoked')),
  CONSTRAINT mc_hash_len_chk CHECK (char_length(token_hash) >= 64),
  CONSTRAINT mc_prefix_len_chk CHECK (char_length(credential_prefix) BETWEEN 4 AND 16)
);

CREATE UNIQUE INDEX uq_member_credentials_active_type
  ON public.member_credentials (member_id, credential_type)
  WHERE status = 'active';

CREATE INDEX idx_member_credentials_org_member
  ON public.member_credentials (organization_id, member_id, status);

CREATE TRIGGER trg_member_credentials_updated_at
  BEFORE UPDATE ON public.member_credentials
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.member_credentials IS 'Hashed opaque access credentials (QR/RFID/NFC). Raw token never stored; zero PII encoded.';

-- 4. Widen security_events event_type CHECK -----------------------------------
ALTER TABLE public.security_events
  DROP CONSTRAINT IF EXISTS security_events_type_chk;

ALTER TABLE public.security_events
  ADD CONSTRAINT security_events_type_chk CHECK (event_type IN (
    'login_failed',
    'login_succeeded',
    'suspicious_auth',
    'unauthorized_access',
    'permission_denied',
    'account_suspended',
    'account_reactivated',
    'org_suspended',
    'invitation_created',
    'invitation_revoked',
    'invitation_abuse',
    'role_assigned',
    'role_revoked',
    'role_modified',
    'override_changed',
    'privilege_escalation_attempt',
    'self_approval_attempt',
    'mfa_enrolled',
    'mfa_disabled',
    'mfa_challenge_failed',
    'password_changed',
    'password_reset',
    'admin_security_op',
    'qr_credential_revoked',
    'qr_credential_issued',
    'forged_qr_attempt',
    'access_override_used',
    'payment_tamper_attempt',
    'discount_threshold_exceeded'
  ));

COMMIT;
