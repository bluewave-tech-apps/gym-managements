-- =============================================================================
-- Migration 0026: QR Code Attendance & Access Validation Schema Extensions
-- Strictly additive & idempotent against live supabase-gym-db schema.
-- Never modifies already-applied migrations.
-- Rollback notes: Drop qr_token_redemptions, unschedule cron jobs, remove added
-- columns/indexes if needed (data-destructive rollback not recommended in prod).
-- =============================================================================

BEGIN;

-- 1. Extend public.member_credentials for hybrid Static + Dynamic QR -----------
ALTER TABLE public.member_credentials
  ADD COLUMN IF NOT EXISTS credential_mode text NOT NULL DEFAULT 'static',
  ADD COLUMN IF NOT EXISTS token_version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS last_used_at timestamptz;

ALTER TABLE public.member_credentials
  DROP CONSTRAINT IF EXISTS mc_mode_chk,
  ADD CONSTRAINT mc_mode_chk CHECK (credential_mode IN ('static', 'dynamic'));

ALTER TABLE public.member_credentials
  DROP CONSTRAINT IF EXISTS mc_token_version_chk,
  ADD CONSTRAINT mc_token_version_chk CHECK (token_version >= 1);

-- Allow a member to hold BOTH 1 active static QR card AND 1 active dynamic anchor
DROP INDEX IF EXISTS public.uq_member_credentials_active_type;

CREATE UNIQUE INDEX IF NOT EXISTS uq_member_credentials_active_static
  ON public.member_credentials (member_id, credential_type)
  WHERE status = 'active' AND credential_mode = 'static';

CREATE UNIQUE INDEX IF NOT EXISTS uq_member_credentials_active_dynamic
  ON public.member_credentials (member_id, credential_type)
  WHERE status = 'active' AND credential_mode = 'dynamic';

CREATE INDEX IF NOT EXISTS idx_mc_expires_active
  ON public.member_credentials (organization_id, expires_at)
  WHERE status = 'active' AND expires_at IS NOT NULL;

COMMENT ON COLUMN public.member_credentials.credential_mode IS 'static (physical/card bearer token) or dynamic (HMAC-signed short-lived credential anchor).';
COMMENT ON COLUMN public.member_credentials.token_version IS 'Monotonic version incremented on regeneration to invalidate previously signed dynamic tokens.';
COMMENT ON COLUMN public.member_credentials.last_used_at IS 'UTC timestamp of last successful validation/check-in using this credential.';

-- 2. Single new table: public.qr_token_redemptions (dynamic QR replay guard) --
CREATE TABLE IF NOT EXISTS public.qr_token_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  credential_id uuid NOT NULL,
  member_id uuid NOT NULL,
  jti text NOT NULL,
  branch_id uuid,
  redeemed_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,

  CONSTRAINT qtr_org_jti_key UNIQUE (organization_id, jti),
  CONSTRAINT qtr_jti_len_chk CHECK (char_length(jti) BETWEEN 16 AND 128),
  CONSTRAINT qtr_cred_fk
    FOREIGN KEY (organization_id, credential_id)
    REFERENCES public.member_credentials(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT qtr_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT qtr_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_qtr_expires_at
  ON public.qr_token_redemptions (expires_at);

CREATE INDEX IF NOT EXISTS idx_qtr_org_member_redeemed
  ON public.qr_token_redemptions (organization_id, member_id, redeemed_at DESC);

ALTER TABLE public.qr_token_redemptions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.qr_token_redemptions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.qr_token_redemptions TO authenticated;
GRANT ALL ON TABLE public.qr_token_redemptions TO service_role, postgres;

DROP POLICY IF EXISTS qtr_select ON public.qr_token_redemptions;
CREATE POLICY qtr_select ON public.qr_token_redemptions
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'audit.view', NULL)
    OR app_security.has_permission_any_scope(organization_id, 'membership_access.view_logs')
    OR app_security.has_permission_any_scope(organization_id, 'attendance.view_scan_attempts')
  );

COMMENT ON TABLE public.qr_token_redemptions IS 'Tracks redeemed dynamic QR token JTIs until expiry to guarantee atomic single-use replay prevention.';

-- 3. Extend public.access_policies (central attendance/QR/scanner policy) -----
ALTER TABLE public.access_policies
  ALTER COLUMN duplicate_window_minutes SET DEFAULT 5;

ALTER TABLE public.access_policies
  ADD COLUMN IF NOT EXISTS attendance_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS qr_checkin_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS allow_static_qr boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS allow_dynamic_qr boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS dynamic_qr_ttl_seconds integer NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS require_active_subscription boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS block_frozen_subscriptions boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS block_expired_subscriptions boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS manual_checkin_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS manual_checkout_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS require_checkout boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS auto_checkout_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS auto_checkout_after_hours integer NOT NULL DEFAULT 12,
  ADD COLUMN IF NOT EXISTS enforce_device_auth boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS allow_multiple_open_sessions boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS stale_session_warning_hours integer NOT NULL DEFAULT 6,
  ADD COLUMN IF NOT EXISTS attendance_timezone text;

ALTER TABLE public.access_policies
  DROP CONSTRAINT IF EXISTS acp_dyn_ttl_chk,
  ADD CONSTRAINT acp_dyn_ttl_chk CHECK (dynamic_qr_ttl_seconds BETWEEN 15 AND 600);

ALTER TABLE public.access_policies
  DROP CONSTRAINT IF EXISTS acp_auto_co_hrs_chk,
  ADD CONSTRAINT acp_auto_co_hrs_chk CHECK (auto_checkout_after_hours BETWEEN 1 AND 48);

ALTER TABLE public.access_policies
  DROP CONSTRAINT IF EXISTS acp_stale_hrs_chk,
  ADD CONSTRAINT acp_stale_hrs_chk CHECK (stale_session_warning_hours BETWEEN 1 AND 48);

-- 4. Extend public.attendance_records -----------------------------------------
ALTER TABLE public.attendance_records
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'open',
  ADD COLUMN IF NOT EXISTS check_out_method text,
  ADD COLUMN IF NOT EXISTS attendance_date date,
  ADD COLUMN IF NOT EXISTS access_device_id uuid,
  ADD COLUMN IF NOT EXISTS access_point_id uuid,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cancellation_reason text,
  ADD COLUMN IF NOT EXISTS auto_closed_reason text;

-- Allow headless authenticated scanner device records when no staff user is logged in
ALTER TABLE public.attendance_records
  ALTER COLUMN recorded_by DROP NOT NULL;

-- Backfill attendance_date in branch timezone and status for existing rows
UPDATE public.attendance_records ar
SET
  attendance_date = COALESCE(
    ar.attendance_date,
    (ar.check_in_at AT TIME ZONE COALESCE(NULLIF(b.timezone, ''), 'UTC'))::date
  ),
  status = CASE
    WHEN ar.status = 'open' AND ar.check_out_at IS NOT NULL THEN 'completed'
    ELSE ar.status
  END
FROM public.branches b
WHERE b.organization_id = ar.organization_id
  AND b.id = ar.branch_id
  AND (ar.attendance_date IS NULL OR (ar.status = 'open' AND ar.check_out_at IS NOT NULL));

ALTER TABLE public.attendance_records
  ALTER COLUMN attendance_date SET DEFAULT CURRENT_DATE,
  ALTER COLUMN attendance_date SET NOT NULL;

-- Add foreign keys to access_devices & access_points if absent
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.attendance_records'::regclass AND conname = 'ar_device_fk'
  ) THEN
    ALTER TABLE public.attendance_records
      ADD CONSTRAINT ar_device_fk
      FOREIGN KEY (organization_id, access_device_id)
      REFERENCES public.access_devices(organization_id, id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.attendance_records'::regclass AND conname = 'ar_point_fk'
  ) THEN
    ALTER TABLE public.attendance_records
      ADD CONSTRAINT ar_point_fk
      FOREIGN KEY (organization_id, access_point_id)
      REFERENCES public.access_points(organization_id, id) ON DELETE SET NULL;
  END IF;
END $$;

ALTER TABLE public.attendance_records
  DROP CONSTRAINT IF EXISTS ar_status_chk,
  ADD CONSTRAINT ar_status_chk CHECK (status IN ('open', 'completed', 'cancelled', 'auto_closed'));

ALTER TABLE public.attendance_records
  DROP CONSTRAINT IF EXISTS ar_checkout_method_chk,
  ADD CONSTRAINT ar_checkout_method_chk CHECK (
    check_out_method IS NULL OR check_out_method IN ('qr', 'manual', 'auto_close', 'correction')
  );

ALTER TABLE public.attendance_records
  DROP CONSTRAINT IF EXISTS ar_method_chk,
  ADD CONSTRAINT ar_method_chk CHECK (
    entry_method IN ('qr', 'barcode', 'rfid', 'nfc', 'manual_search', 'override', 'turnstile')
  );

ALTER TABLE public.attendance_records
  DROP CONSTRAINT IF EXISTS ar_cancel_chk,
  ADD CONSTRAINT ar_cancel_chk CHECK (
    status <> 'cancelled' OR (
      cancelled_at IS NOT NULL AND char_length(btrim(COALESCE(cancellation_reason, ''))) >= 5
    )
  );

ALTER TABLE public.attendance_records
  DROP CONSTRAINT IF EXISTS ar_actor_required_chk,
  ADD CONSTRAINT ar_actor_required_chk CHECK (recorded_by IS NOT NULL OR access_device_id IS NOT NULL);

-- Relax subscription hard-NOT-NULL CHECK so access_policies.require_active_subscription=false works cleanly.
-- The Access Eligibility Engine strictly requires active paid subscription by default (true).
ALTER TABLE public.attendance_records
  DROP CONSTRAINT IF EXISTS ar_sub_required_chk;

-- Replace partial open-session unique index so soft-cancelled rows do not block new check-ins
DROP INDEX IF EXISTS public.uq_attendance_open_session;
CREATE UNIQUE INDEX IF NOT EXISTS uq_attendance_open_session
  ON public.attendance_records (organization_id, member_id)
  WHERE check_out_at IS NULL AND status = 'open';

CREATE INDEX IF NOT EXISTS idx_att_org_branch_attdate
  ON public.attendance_records (organization_id, branch_id, attendance_date DESC, status);

CREATE INDEX IF NOT EXISTS idx_att_org_status_open
  ON public.attendance_records (organization_id, status, check_in_at)
  WHERE status = 'open';

-- 5. Extend public.membership_access_attempts ---------------------------------
ALTER TABLE public.membership_access_attempts
  ADD COLUMN IF NOT EXISTS request_id text,
  ADD COLUMN IF NOT EXISTS decision text,
  ADD COLUMN IF NOT EXISTS denial_reason_message_ar text,
  ADD COLUMN IF NOT EXISTS idempotency_key text;

ALTER TABLE public.membership_access_attempts
  ALTER COLUMN recorded_by DROP NOT NULL;

ALTER TABLE public.membership_access_attempts
  DROP CONSTRAINT IF EXISTS maa_decision_chk,
  ADD CONSTRAINT maa_decision_chk CHECK (
    decision IS NULL OR decision IN ('ALLOWED', 'DENIED', 'ALREADY_CHECKED_IN', 'MANUAL_REVIEW_REQUIRED')
  );

ALTER TABLE public.membership_access_attempts
  DROP CONSTRAINT IF EXISTS maa_actor_required_chk,
  ADD CONSTRAINT maa_actor_required_chk CHECK (recorded_by IS NOT NULL OR access_device_id IS NOT NULL);

CREATE UNIQUE INDEX IF NOT EXISTS uq_maa_idempotency
  ON public.membership_access_attempts (organization_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_maa_org_branch_result_time
  ON public.membership_access_attempts (organization_id, branch_id, access_result, evaluated_at DESC);

-- 6. Widen security_events event_type CHECK (preserve all existing 44 types) --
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
    'attendance_auto_closed'
  ));

-- 7. Database helper: auto-checkout tick (strictly opt-in via access_policies)
CREATE OR REPLACE FUNCTION app_security.run_attendance_auto_checkout()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rec RECORD;
  v_closed integer := 0;
  v_reason text;
BEGIN
  FOR v_rec IN
    SELECT
      ar.id,
      ar.organization_id,
      ar.branch_id,
      ar.member_id,
      COALESCE(bp.auto_checkout_after_hours, op.auto_checkout_after_hours, 12) AS max_hours
    FROM public.attendance_records ar
    LEFT JOIN public.access_policies bp
      ON bp.organization_id = ar.organization_id AND bp.branch_id = ar.branch_id
    LEFT JOIN public.access_policies op
      ON op.organization_id = ar.organization_id AND op.branch_id IS NULL
    WHERE ar.status = 'open'
      AND ar.check_out_at IS NULL
      AND COALESCE(bp.auto_checkout_enabled, op.auto_checkout_enabled, false) = true
      AND ar.check_in_at <= now() - make_interval(hours => COALESCE(bp.auto_checkout_after_hours, op.auto_checkout_after_hours, 12))
    FOR UPDATE OF ar SKIP LOCKED
  LOOP
    v_reason := format('Auto-closed after %s hours open per access_policies', v_rec.max_hours);

    UPDATE public.attendance_records
    SET
      check_out_at = now(),
      check_out_method = 'auto_close',
      status = 'auto_closed',
      auto_closed_reason = v_reason,
      updated_at = now()
    WHERE id = v_rec.id;

    INSERT INTO public.audit_logs (
      organization_id, branch_id, actor_user_id, action, entity_type, entity_id, source
    ) VALUES (
      v_rec.organization_id, v_rec.branch_id, NULL, 'attendance.auto_closed', 'attendance_record', v_rec.id, 'system_job'
    );

    INSERT INTO public.security_events (
      organization_id, branch_id, actor_user_id, event_type, severity, metadata
    ) VALUES (
      v_rec.organization_id, v_rec.branch_id, NULL, 'attendance_auto_closed', 'info',
      jsonb_build_object('attendance_record_id', v_rec.id, 'member_id', v_rec.member_id, 'max_hours', v_rec.max_hours)
    );

    v_closed := v_closed + 1;
  END LOOP;

  RETURN v_closed;
END;
$$;

REVOKE ALL ON FUNCTION app_security.run_attendance_auto_checkout() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_security.run_attendance_auto_checkout() TO service_role, postgres;

-- 8. Cleanup helper for expired dynamic QR redemptions ------------------------
CREATE OR REPLACE FUNCTION app_security.cleanup_expired_qr_redemptions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_deleted integer := 0;
BEGIN
  DELETE FROM public.qr_token_redemptions
  WHERE expires_at < now() - interval '5 minutes';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION app_security.cleanup_expired_qr_redemptions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_security.cleanup_expired_qr_redemptions() TO service_role, postgres;

-- 9. Schedule pg_cron jobs idempotently ---------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'qr-redemptions-cleanup-tick') THEN
      PERFORM cron.schedule('qr-redemptions-cleanup-tick', '*/15 * * * *', 'SELECT app_security.cleanup_expired_qr_redemptions();');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'attendance-auto-checkout-tick') THEN
      PERFORM cron.schedule('attendance-auto-checkout-tick', '*/15 * * * *', 'SELECT app_security.run_attendance_auto_checkout();');
    END IF;
  END IF;
END $$;

COMMIT;
