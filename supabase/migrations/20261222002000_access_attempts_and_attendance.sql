-- =============================================================================
-- Migration 0020: Access Attempts (Append-Only) & Attendance Records
-- Rollback: DROP TABLE IF EXISTS public.attendance_records,
--   public.membership_access_attempts CASCADE;
-- =============================================================================

BEGIN;

-- 1. Immutable log of every access evaluation (allowed or denied) -------------
CREATE TABLE public.membership_access_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  member_id uuid,
  subscription_id uuid,
  credential_id uuid,
  entry_method text NOT NULL,
  access_result text NOT NULL,
  denial_reason_code text,
  denial_reason_message text,
  device_id text,
  override_reason text,
  approval_request_id uuid REFERENCES public.approval_requests(id) ON DELETE SET NULL,
  recorded_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  evaluated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT maa_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT maa_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT maa_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT maa_sub_fk
    FOREIGN KEY (organization_id, subscription_id)
    REFERENCES public.membership_subscriptions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT maa_cred_fk
    FOREIGN KEY (organization_id, credential_id)
    REFERENCES public.member_credentials(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT maa_method_chk CHECK (entry_method IN ('qr', 'manual_search', 'override')),
  CONSTRAINT maa_result_chk CHECK (access_result IN ('allowed', 'denied')),
  CONSTRAINT maa_override_reason_chk CHECK (
    entry_method <> 'override' OR (override_reason IS NOT NULL AND char_length(btrim(override_reason)) >= 5)
  )
);

CREATE INDEX idx_maa_org_branch_time
  ON public.membership_access_attempts (organization_id, branch_id, evaluated_at DESC);

CREATE INDEX idx_maa_org_member_time
  ON public.membership_access_attempts (organization_id, member_id, evaluated_at DESC)
  WHERE member_id IS NOT NULL;

CREATE TRIGGER trg_maa_immutable
  BEFORE UPDATE OR DELETE ON public.membership_access_attempts
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

COMMENT ON TABLE public.membership_access_attempts IS 'Append-only log of all membership access evaluations. member_id is NULL on forged/unknown QR tokens.';

-- 2. Attendance check-in / check-out records ----------------------------------
CREATE TABLE public.attendance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  member_id uuid NOT NULL,
  subscription_id uuid,
  access_attempt_id uuid NOT NULL,
  entry_method text NOT NULL,
  check_in_at timestamptz NOT NULL DEFAULT now(),
  check_out_at timestamptz,
  recorded_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  checked_out_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  device_id text,
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ar_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT ar_attempt_unique UNIQUE (access_attempt_id),
  CONSTRAINT ar_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT ar_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT ar_sub_fk
    FOREIGN KEY (organization_id, subscription_id)
    REFERENCES public.membership_subscriptions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT ar_attempt_fk
    FOREIGN KEY (organization_id, access_attempt_id)
    REFERENCES public.membership_access_attempts(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT ar_method_chk CHECK (entry_method IN ('qr', 'manual_search', 'override')),
  CONSTRAINT ar_checkout_chk CHECK (check_out_at IS NULL OR check_out_at >= check_in_at),
  CONSTRAINT ar_sub_required_chk CHECK (entry_method = 'override' OR subscription_id IS NOT NULL)
);

-- DB-level guarantee against duplicate open attendance sessions for same member
CREATE UNIQUE INDEX uq_attendance_open_session
  ON public.attendance_records (organization_id, member_id)
  WHERE check_out_at IS NULL;

CREATE UNIQUE INDEX uq_attendance_idempotency
  ON public.attendance_records (organization_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX idx_attendance_org_branch_day
  ON public.attendance_records (organization_id, branch_id, check_in_at DESC);

CREATE INDEX idx_attendance_member_day
  ON public.attendance_records (organization_id, member_id, check_in_at DESC);

CREATE TRIGGER trg_attendance_records_updated_at
  BEFORE UPDATE ON public.attendance_records
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- Prevent deleting attendance history
CREATE OR REPLACE FUNCTION app_security.prevent_attendance_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Attendance records are permanent and cannot be deleted'
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION app_security.prevent_attendance_delete() FROM PUBLIC;

CREATE TRIGGER trg_attendance_no_delete
  BEFORE DELETE ON public.attendance_records
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_attendance_delete();

COMMIT;
