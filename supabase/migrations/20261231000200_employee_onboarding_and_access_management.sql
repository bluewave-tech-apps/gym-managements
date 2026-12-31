-- =============================================================================
-- Migration 20261231000200: Employee Onboarding, Mandatory MFA & Access Mgmt
--
-- Extends existing Phase 1 identity, employee, invitation, RBAC, and security
-- tables without duplicating entities:
--   1. app_users: password onboarding lifecycle (must_change_password,
--      temp_password_expires_at, password_changed_at, last_login_at) + guard
--   2. organization_settings: default require_mfa_for_all_staff = true & backfill
--   3. employees: approval_status/by/at/notes, activation_method,
--      created_by + no-self-approval trigger (reuses existing department_id/job_title_id)
--   4. user_invitations: invitee_full_name/phone, invitation_message,
--      intended_role_assignments (jsonb), intended_permission_overrides (jsonb),
--      resend tracking, email delivery tracking + column-level SELECT hardening
--   5. Org-scoped atomic employee number sequence (EMP-0001...)
--   6. New sensitive permissions: employees.reset_password, employees.manage_mfa
--      with least-privilege role grants
--   7. Widen security_events_type_chk preserving all 72 existing live values
--
-- Rollback Strategy:
--   Drop added triggers/functions/table, revert defaults/grants, and drop added
--   columns inside a transaction (data in new columns would be lost).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. app_users: Password onboarding lifecycle & self-update guard hardening
-- -----------------------------------------------------------------------------
ALTER TABLE public.app_users
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS temp_password_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS password_changed_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_login_at timestamptz;

COMMENT ON COLUMN public.app_users.must_change_password IS
  'When true, auth layer blocks _app access and protected server functions until password is changed.';
COMMENT ON COLUMN public.app_users.temp_password_expires_at IS
  'Expiration timestamp for admin-issued one-time temporary passwords.';
COMMENT ON COLUMN public.app_users.password_changed_at IS
  'Timestamp of last user-initiated password setup, change, or recovery reset.';
COMMENT ON COLUMN public.app_users.last_login_at IS
  'Timestamp of most recent successful password login.';

CREATE OR REPLACE FUNCTION app_security.guard_app_users_self_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_authenticated_caller boolean :=
    COALESCE(current_setting('role', true), '') = 'authenticated'
    OR COALESCE(
      NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
      ''
    ) = 'authenticated';
BEGIN
  IF v_is_authenticated_caller AND NOT app_security.is_platform_admin(auth.uid()) THEN
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW.email IS DISTINCT FROM OLD.email
      OR NEW.status IS DISTINCT FROM OLD.status
      OR NEW.status_reason IS DISTINCT FROM OLD.status_reason
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
      OR NEW.must_change_password IS DISTINCT FROM OLD.must_change_password
      OR NEW.temp_password_expires_at IS DISTINCT FROM OLD.temp_password_expires_at
      OR NEW.password_changed_at IS DISTINCT FROM OLD.password_changed_at
      OR NEW.last_login_at IS DISTINCT FROM OLD.last_login_at THEN
      RAISE EXCEPTION 'Forbidden: cannot modify protected identity or security lifecycle fields'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_app_users_self_update() FROM PUBLIC, anon, authenticated;

-- Re-affirm narrow column-level UPDATE grant for self-service profile fields only
REVOKE UPDATE ON public.app_users FROM authenticated;
GRANT UPDATE (full_name, display_name, phone, avatar_url, preferred_locale)
  ON public.app_users TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. organization_settings: Enforce mandatory MFA for ALL staff by default
-- -----------------------------------------------------------------------------
ALTER TABLE public.organization_settings
  ALTER COLUMN require_mfa_for_all_staff SET DEFAULT true;

UPDATE public.organization_settings
  SET require_mfa_for_all_staff = true
  WHERE require_mfa_for_all_staff = false;

-- -----------------------------------------------------------------------------
-- 3. employees: Separate approval lifecycle & activation metadata
--    (reuses existing department_id -> public.departments & job_title_id -> public.job_titles)
-- -----------------------------------------------------------------------------
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS approval_notes text,
  ADD COLUMN IF NOT EXISTS activation_method text NOT NULL DEFAULT 'invite',
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.employees.approval_status IS
  'Administrative approval lifecycle (pending|approved|rejected), separate from employees.status and account security status.';
COMMENT ON COLUMN public.employees.activation_method IS
  'Onboarding channel used to create this employee (invite|email_setup_link|temp_password|self_registration).';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'employees_approval_status_chk'
  ) THEN
    ALTER TABLE public.employees
      ADD CONSTRAINT employees_approval_status_chk
      CHECK (approval_status IN ('pending', 'approved', 'rejected'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'employees_activation_method_chk'
  ) THEN
    ALTER TABLE public.employees
      ADD CONSTRAINT employees_activation_method_chk
      CHECK (activation_method IN ('invite', 'email_setup_link', 'temp_password', 'self_registration'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_employees_org_approval
  ON public.employees (organization_id, approval_status);

-- Prevent employees from approving their own record or tampering with approval fields
CREATE OR REPLACE FUNCTION app_security.guard_employee_no_self_approval()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_authenticated_caller boolean :=
    COALESCE(current_setting('role', true), '') = 'authenticated'
    OR COALESCE(
      NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
      ''
    ) = 'authenticated';
BEGIN
  IF OLD.approval_status IS DISTINCT FROM NEW.approval_status
     AND NEW.approval_status = 'approved'
     AND NEW.user_id IS NOT NULL
     AND (
       (v_is_authenticated_caller AND v_uid IS NOT NULL AND v_uid = NEW.user_id)
       OR (NEW.approved_by IS NOT NULL AND NEW.approved_by = NEW.user_id)
     ) THEN
    RAISE EXCEPTION 'Forbidden: employees cannot approve their own registration'
      USING ERRCODE = '42501';
  END IF;

  IF v_is_authenticated_caller
     AND NOT app_security.is_platform_admin(v_uid)
     AND OLD.user_id = v_uid THEN
    IF NEW.approval_status IS DISTINCT FROM OLD.approval_status
      OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
      OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
      OR NEW.activation_method IS DISTINCT FROM OLD.activation_method
      OR NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'Forbidden: employees cannot modify their own approval or employment status'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_employee_no_self_approval() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_employees_guard_no_self_approval ON public.employees;
CREATE TRIGGER trg_employees_guard_no_self_approval
  BEFORE UPDATE ON public.employees
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_employee_no_self_approval();

-- -----------------------------------------------------------------------------
-- 4. user_invitations: Contact info, scoped role/override intents & email delivery
-- -----------------------------------------------------------------------------
ALTER TABLE public.user_invitations
  ADD COLUMN IF NOT EXISTS invitee_full_name text,
  ADD COLUMN IF NOT EXISTS invitee_phone text,
  ADD COLUMN IF NOT EXISTS invitation_message text,
  ADD COLUMN IF NOT EXISTS intended_role_assignments jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS intended_permission_overrides jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS last_resent_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_resent_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS email_delivery_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS email_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS email_last_error text,
  ADD COLUMN IF NOT EXISTS email_message_id text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'user_invitations_email_delivery_chk'
  ) THEN
    ALTER TABLE public.user_invitations
      ADD CONSTRAINT user_invitations_email_delivery_chk
      CHECK (email_delivery_status IN ('pending', 'sent', 'failed'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'user_invitations_role_assignments_arr_chk'
  ) THEN
    ALTER TABLE public.user_invitations
      ADD CONSTRAINT user_invitations_role_assignments_arr_chk
      CHECK (jsonb_typeof(intended_role_assignments) = 'array');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'user_invitations_perm_overrides_arr_chk'
  ) THEN
    ALTER TABLE public.user_invitations
      ADD CONSTRAINT user_invitations_perm_overrides_arr_chk
      CHECK (jsonb_typeof(intended_permission_overrides) = 'array');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'user_invitations_message_len_chk'
  ) THEN
    ALTER TABLE public.user_invitations
      ADD CONSTRAINT user_invitations_message_len_chk
      CHECK (invitation_message IS NULL OR char_length(invitation_message) <= 1000);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_invitations_org_email_status
  ON public.user_invitations (organization_id, email, status);
CREATE INDEX IF NOT EXISTS idx_invitations_employee
  ON public.user_invitations (organization_id, employee_id, created_at DESC)
  WHERE employee_id IS NOT NULL;

-- Re-affirm column-level SELECT excluding token_hash & intended_permission_overrides
REVOKE SELECT ON public.user_invitations FROM authenticated;
DO $$
DECLARE
  v_cols text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
  INTO v_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'user_invitations'
    AND column_name NOT IN ('token_hash', 'intended_permission_overrides');

  IF v_cols IS NOT NULL THEN
    EXECUTE format('GRANT SELECT (%s) ON public.user_invitations TO authenticated', v_cols);
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 5. Atomic org-scoped employee number sequence (EMP-0001, EMP-0002, ...)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employee_number_sequences (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  last_value integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT employee_number_sequences_nonneg_chk CHECK (last_value >= 0)
);

ALTER TABLE public.employee_number_sequences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.employee_number_sequences FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.employee_number_sequences TO service_role, postgres;

CREATE OR REPLACE FUNCTION app_security.next_employee_number(
  p_org_id uuid,
  p_peek boolean DEFAULT false
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing_max integer := 0;
  v_current integer := 0;
  v_next integer;
BEGIN
  SELECT COALESCE(
    MAX((substring(e.employee_number FROM '^EMP-([0-9]+)$'))::integer),
    0
  )
  INTO v_existing_max
  FROM public.employees e
  WHERE e.organization_id = p_org_id
    AND e.employee_number ~ '^EMP-[0-9]+$';

  IF p_peek THEN
    SELECT COALESCE(s.last_value, 0)
    INTO v_current
    FROM public.employee_number_sequences s
    WHERE s.organization_id = p_org_id;

    v_next := GREATEST(v_current, v_existing_max) + 1;
    RETURN 'EMP-' || lpad(v_next::text, 4, '0');
  END IF;

  INSERT INTO public.employee_number_sequences (organization_id, last_value, updated_at)
  VALUES (p_org_id, v_existing_max + 1, now())
  ON CONFLICT (organization_id) DO UPDATE
    SET last_value = GREATEST(public.employee_number_sequences.last_value, v_existing_max) + 1,
        updated_at = now()
  RETURNING last_value INTO v_next;

  RETURN 'EMP-' || lpad(v_next::text, 4, '0');
END;
$$;

REVOKE ALL ON FUNCTION app_security.next_employee_number(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_security.next_employee_number(uuid, boolean) TO service_role, postgres;

-- -----------------------------------------------------------------------------
-- 6. New sensitive permissions & least-privilege role grants
-- -----------------------------------------------------------------------------
INSERT INTO public.permissions (module_id, code, action, description, is_sensitive)
SELECT m.id, v.code, v.action, v.description, v.is_sensitive
FROM (VALUES
  ('employees', 'employees.reset_password', 'reset_password', 'Initiate forced password reset for employees', true),
  ('employees', 'employees.manage_mfa', 'manage_mfa', 'Reset or recover employee MFA enrollment', true)
) AS v(module_code, code, action, description, is_sensitive)
JOIN public.app_modules m ON m.code = v.module_code
ON CONFLICT (code) DO NOTHING;

-- Grant employees.reset_password to org_owner, org_admin, hr_manager
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code = 'employees.reset_password'
WHERE r.is_system = true
  AND r.organization_id IS NULL
  AND r.code IN ('org_owner', 'org_admin', 'hr_manager')
ON CONFLICT DO NOTHING;

-- Grant employees.manage_mfa ONLY to org_owner, org_admin (least privilege)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code = 'employees.manage_mfa'
WHERE r.is_system = true
  AND r.organization_id IS NULL
  AND r.code IN ('org_owner', 'org_admin')
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- 7. Widen security_events_type_chk (preserving ALL 72 existing live values)
-- -----------------------------------------------------------------------------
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
    'discount_threshold_exceeded',
    'medical_profile_viewed',
    'medical_profile_updated',
    'member_duplicate_overridden',
    'member_merged',
    'member_exported',
    'member_imported',
    'member_document_downloaded',
    'entitlement_adjusted',
    'entitlement_reversed',
    'guest_pass_invalid_attempt',
    'guest_pass_replay_attempt',
    'branch_access_overridden',
    'branch_access_recalculated',
    'cancellation_approved',
    'freeze_approved',
    'qr_replay_attempt',
    'qr_credential_regenerated',
    'unauthorized_device_attempt',
    'attendance_device_registered',
    'attendance_device_updated',
    'attendance_cancelled',
    'attendance_corrected',
    'attendance_auto_closed',
    'bank_transfer_sod_violation',
    'cash_shift_unauthorized_use',
    'cash_reconciliation_discrepancy',
    'cash_adjustment_created',
    'refund_policy_violation',
    'duplicate_transfer_reference',
    'invoice_voided',
    'financial_export',
    'scheduling_warning_overridden',
    'scheduling_capacity_overridden',
    'scheduling_late_cancel_approved',
    'scheduling_critical_change_approved',
    'scheduling_cross_branch_denied',
    'scheduling_conflict_resolved',
    'training_assessment_approved',
    'training_assessment_rejected',
    'training_program_assigned',
    'training_program_primary_trainer_changed',
    'training_workout_corrected',
    'training_cross_org_denied',
    -- Employee onboarding & access management events + existing TS runtime types
    'invitation_accepted',
    'invitation_resent',
    'invitation_expired',
    'employee_approved',
    'employee_password_reset_initiated',
    'temp_password_issued',
    'temp_password_expired',
    'mfa_reset_by_admin',
    'account_lockout',
    'rate_limit_exceeded',
    'rate_limit_backend_degraded',
    'csrf_violation',
    'critical_app_error'
  ));

COMMIT;
