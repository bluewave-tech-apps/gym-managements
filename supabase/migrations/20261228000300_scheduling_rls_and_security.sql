-- =============================================================================
-- Migration 20261228000300: Class Scheduling RLS Policies & Security Events
-- - Enables RLS on all 6 new scheduling tables.
-- - Follows modern repo convention: GRANT SELECT to authenticated ONLY; zero
--   direct INSERT/UPDATE/DELETE grants to authenticated; all mutations run
--   through validated backend server functions (service_role).
-- - Adds trainer own-session SELECT support cleanly without RLS recursion.
-- - Widens security_events_type_chk preserving ALL 60 existing live values.
-- =============================================================================

BEGIN;

-- 1. Enable RLS + revoke untrusted access -------------------------------------
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'branch_closures',
    'class_schedule_exceptions',
    'class_schedule_generation_logs',
    'class_schedule_change_logs',
    'class_schedule_conflicts',
    'class_scheduling_settings'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon', v_tbl);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON TABLE public.%I FROM authenticated', v_tbl);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', v_tbl);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role, postgres', v_tbl);
  END LOOP;
END $$;

-- 2. Non-recursive trainer self-read helper -----------------------------------
CREATE OR REPLACE FUNCTION app_security.is_trainer_assigned_to_session(
  p_org_id uuid,
  p_session_id uuid,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.class_session_trainers cst
    JOIN public.trainers t
      ON t.organization_id = cst.organization_id
     AND t.id = cst.trainer_id
    JOIN public.employees e
      ON e.organization_id = t.organization_id
     AND e.id = t.employee_id
    WHERE cst.organization_id = p_org_id
      AND cst.session_id = p_session_id
      AND e.user_id = p_user_id
  );
$$;

REVOKE ALL ON FUNCTION app_security.is_trainer_assigned_to_session(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_security.is_trainer_assigned_to_session(uuid, uuid, uuid) TO authenticated, service_role, postgres;

-- 3. SELECT RLS Policies ------------------------------------------------------
DROP POLICY IF EXISTS branch_closures_select ON public.branch_closures;
CREATE POLICY branch_closures_select ON public.branch_closures
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'branches.view'::text, NULL::uuid)
    OR app_security.has_permission(organization_id, 'branches.view'::text, branch_id)
    OR app_security.has_permission(organization_id, 'class_scheduling.view'::text, NULL::uuid)
    OR app_security.has_permission(organization_id, 'class_scheduling.view'::text, branch_id)
  );

DROP POLICY IF EXISTS class_schedule_exceptions_select ON public.class_schedule_exceptions;
CREATE POLICY class_schedule_exceptions_select ON public.class_schedule_exceptions
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'class_scheduling.view'::text, NULL::uuid)
    OR app_security.has_permission(organization_id, 'class_scheduling.view'::text, branch_id)
    OR app_security.has_permission(organization_id, 'class_scheduling.manage_exceptions'::text, branch_id)
  );

DROP POLICY IF EXISTS class_schedule_generation_logs_select ON public.class_schedule_generation_logs;
CREATE POLICY class_schedule_generation_logs_select ON public.class_schedule_generation_logs
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'class_scheduling.view_series'::text, NULL::uuid)
    OR app_security.has_permission(organization_id, 'class_scheduling.view_series'::text, branch_id)
    OR app_security.has_permission(organization_id, 'class_scheduling.generate_sessions'::text, branch_id)
  );

DROP POLICY IF EXISTS class_schedule_change_logs_select ON public.class_schedule_change_logs;
CREATE POLICY class_schedule_change_logs_select ON public.class_schedule_change_logs
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'class_scheduling.view_audit'::text, NULL::uuid)
    OR (branch_id IS NOT NULL AND app_security.has_permission(organization_id, 'class_scheduling.view_audit'::text, branch_id))
  );

DROP POLICY IF EXISTS class_schedule_conflicts_select ON public.class_schedule_conflicts;
CREATE POLICY class_schedule_conflicts_select ON public.class_schedule_conflicts
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'class_scheduling.view_conflicts'::text, NULL::uuid)
    OR app_security.has_permission(organization_id, 'class_scheduling.view_conflicts'::text, branch_id)
  );

DROP POLICY IF EXISTS class_scheduling_settings_select ON public.class_scheduling_settings;
CREATE POLICY class_scheduling_settings_select ON public.class_scheduling_settings
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'class_scheduling.view'::text)
    OR app_security.has_permission_any_scope(organization_id, 'class_scheduling.manage_settings'::text)
    OR app_security.has_permission_any_scope(organization_id, 'settings.view'::text)
  );

-- Extend class_sessions SELECT policy so trainers can always see own assigned sessions
DROP POLICY IF EXISTS class_sessions_select ON public.class_sessions;
CREATE POLICY class_sessions_select ON public.class_sessions
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'class_scheduling.view'::text, NULL::uuid)
    OR app_security.has_permission(organization_id, 'class_scheduling.view'::text, branch_id)
    OR app_security.has_permission(organization_id, 'class_bookings.view'::text, branch_id)
    OR app_security.is_trainer_assigned_to_session(organization_id, id, auth.uid())
  );

-- 4. Widen security_events_type_chk (preserving ALL 60 existing live values) --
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
    -- New Class Scheduling security event types
    'scheduling_warning_overridden',
    'scheduling_capacity_overridden',
    'scheduling_late_cancel_approved',
    'scheduling_critical_change_approved',
    'scheduling_cross_branch_denied',
    'scheduling_conflict_resolved'
  ));

COMMIT;
