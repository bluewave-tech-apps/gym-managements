-- =============================================================================
-- Migration 20261229001000: RLS Policies, Storage Bucket & Security Events
-- - Enables RLS on ALL 31 new tables.
-- - Follows repo convention: REVOKE ALL FROM PUBLIC/anon, GRANT SELECT ONLY
--   to authenticated; ALL writes flow through validated backend server functions.
-- - Tenant, branch, assigned-trainer, and own-member read isolation.
-- - Creates private Supabase Storage bucket 'exercise-media'.
-- - Widens security_events_type_chk preserving ALL 66 existing live values.
-- =============================================================================

BEGIN;

-- 1. Enable RLS + revoke untrusted writes on all 31 new tables ----------------
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'training_program_settings',
    'training_number_sequences',
    'exercise_categories',
    'muscle_groups',
    'exercise_equipment',
    'exercises',
    'exercise_muscle_groups',
    'training_goals',
    'training_program_versions',
    'training_program_goals',
    'training_program_phases',
    'training_program_weeks',
    'training_program_sessions',
    'training_session_exercises',
    'member_training_assessments',
    'member_assessment_goals',
    'member_assessment_metrics',
    'member_training_programs',
    'member_program_trainers',
    'member_program_phases',
    'member_program_weeks',
    'member_program_sessions',
    'member_program_exercises',
    'member_workout_sessions',
    'member_exercise_logs',
    'member_exercise_set_logs',
    'trainer_program_reviews',
    'member_program_status_history',
    'member_program_pause_periods',
    'member_program_extensions',
    'training_program_audit_logs'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon', v_tbl);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON TABLE public.%I FROM authenticated', v_tbl);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', v_tbl);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role, postgres', v_tbl);
  END LOOP;
END $$;

-- Internal sequence table: no direct SELECT for authenticated
REVOKE SELECT ON TABLE public.training_number_sequences FROM authenticated;

-- 2. Settings Policy ----------------------------------------------------------
DROP POLICY IF EXISTS tp_settings_select ON public.training_program_settings;
CREATE POLICY tp_settings_select ON public.training_program_settings
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'training_programs.settings.manage')
    OR app_security.has_permission_any_scope(organization_id, 'training_programs.programs.view')
    OR app_security.has_permission_any_scope(organization_id, 'training_programs.view')
    OR app_security.has_permission_any_scope(organization_id, 'settings.view')
  );

-- 3. Global + Org Catalog Policies --------------------------------------------
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'exercise_categories',
    'muscle_groups',
    'exercise_equipment',
    'exercises',
    'training_goals'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I_select ON public.%I', v_tbl, v_tbl);
    EXECUTE format(
      'CREATE POLICY %I_select ON public.%I FOR SELECT TO authenticated USING (organization_id IS NULL OR app_security.is_platform_admin(auth.uid()) OR app_security.has_active_membership(organization_id, auth.uid()))',
      v_tbl, v_tbl
    );
  END LOOP;
END $$;

DROP POLICY IF EXISTS exercise_muscle_groups_select ON public.exercise_muscle_groups;
CREATE POLICY exercise_muscle_groups_select ON public.exercise_muscle_groups
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.exercises e
      WHERE e.id = exercise_id
        AND (
          e.organization_id IS NULL
          OR app_security.is_platform_admin(auth.uid())
          OR app_security.has_active_membership(e.organization_id, auth.uid())
        )
    )
  );

-- 4. Program Template Version & Child Policies --------------------------------
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'training_program_versions',
    'training_program_goals',
    'training_program_phases',
    'training_program_weeks',
    'training_program_sessions',
    'training_session_exercises'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I_select ON public.%I', v_tbl, v_tbl);
    EXECUTE format(
      'CREATE POLICY %I_select ON public.%I FOR SELECT TO authenticated USING (app_security.is_platform_admin(auth.uid()) OR app_security.has_permission_any_scope(organization_id, ''training_programs.programs.view'') OR app_security.has_permission_any_scope(organization_id, ''training_programs.view''))',
      v_tbl, v_tbl
    );
  END LOOP;
END $$;

-- 5. Member Assessments Policies ----------------------------------------------
DROP POLICY IF EXISTS mta_select ON public.member_training_assessments;
CREATE POLICY mta_select ON public.member_training_assessments
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'training_programs.assessments.view', NULL::uuid)
    OR app_security.has_permission(organization_id, 'training_programs.assessments.view', branch_id)
    OR app_security.is_trainer_assigned_to_member(organization_id, member_id, auth.uid())
    OR app_security.is_own_member_record(organization_id, member_id, auth.uid())
  );

DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY['member_assessment_goals', 'member_assessment_metrics'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I_select ON public.%I', v_tbl, v_tbl);
    EXECUTE format(
      'CREATE POLICY %I_select ON public.%I FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.member_training_assessments a WHERE a.organization_id = %I.organization_id AND a.id = %I.assessment_id AND (app_security.is_platform_admin(auth.uid()) OR app_security.has_permission(a.organization_id, ''training_programs.assessments.view'', NULL::uuid) OR app_security.has_permission(a.organization_id, ''training_programs.assessments.view'', a.branch_id) OR app_security.is_trainer_assigned_to_member(a.organization_id, a.member_id, auth.uid()) OR app_security.is_own_member_record(a.organization_id, a.member_id, auth.uid()))))',
      v_tbl, v_tbl, v_tbl, v_tbl
    );
  END LOOP;
END $$;

-- 6. Member Training Programs & Snapshot Child Policies -----------------------
DROP POLICY IF EXISTS mtp_select ON public.member_training_programs;
CREATE POLICY mtp_select ON public.member_training_programs
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'training_programs.assignments.view', NULL::uuid)
    OR app_security.has_permission(organization_id, 'training_programs.assignments.view', branch_id)
    OR app_security.is_trainer_assigned_to_member_program(organization_id, id, auth.uid())
    OR app_security.is_own_member_record(organization_id, member_id, auth.uid())
  );

DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'member_program_trainers',
    'member_program_phases',
    'member_program_weeks',
    'member_program_sessions',
    'member_program_exercises',
    'member_program_status_history',
    'member_program_pause_periods',
    'member_program_extensions'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I_select ON public.%I', v_tbl, v_tbl);
    EXECUTE format(
      'CREATE POLICY %I_select ON public.%I FOR SELECT TO authenticated USING (app_security.is_platform_admin(auth.uid()) OR app_security.is_trainer_assigned_to_member_program(organization_id, member_program_id, auth.uid()) OR app_security.is_own_member_program(organization_id, member_program_id, auth.uid()) OR EXISTS (SELECT 1 FROM public.member_training_programs mtp WHERE mtp.organization_id = %I.organization_id AND mtp.id = %I.member_program_id AND (app_security.has_permission(mtp.organization_id, ''training_programs.assignments.view'', NULL::uuid) OR app_security.has_permission(mtp.organization_id, ''training_programs.assignments.view'', mtp.branch_id))))',
      v_tbl, v_tbl, v_tbl, v_tbl
    );
  END LOOP;
END $$;

-- 7. Workout Tracking & Reviews Policies --------------------------------------
DROP POLICY IF EXISTS mws_select ON public.member_workout_sessions;
CREATE POLICY mws_select ON public.member_workout_sessions
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'training_programs.workouts.view', NULL::uuid)
    OR app_security.has_permission(organization_id, 'training_programs.workouts.view', branch_id)
    OR app_security.is_trainer_assigned_to_member_program(organization_id, member_program_id, auth.uid())
    OR app_security.is_own_member_record(organization_id, member_id, auth.uid())
  );

DROP POLICY IF EXISTS mel_select ON public.member_exercise_logs;
CREATE POLICY mel_select ON public.member_exercise_logs
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.member_workout_sessions w
      WHERE w.organization_id = member_exercise_logs.organization_id
        AND w.id = member_exercise_logs.workout_session_id
        AND (
          app_security.is_platform_admin(auth.uid())
          OR app_security.has_permission(w.organization_id, 'training_programs.workouts.view', NULL::uuid)
          OR app_security.has_permission(w.organization_id, 'training_programs.workouts.view', w.branch_id)
          OR app_security.is_trainer_assigned_to_member_program(w.organization_id, w.member_program_id, auth.uid())
          OR app_security.is_own_member_record(w.organization_id, w.member_id, auth.uid())
        )
    )
  );

DROP POLICY IF EXISTS mesl_select ON public.member_exercise_set_logs;
CREATE POLICY mesl_select ON public.member_exercise_set_logs
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.member_exercise_logs l
      JOIN public.member_workout_sessions w
        ON w.organization_id = l.organization_id
       AND w.id = l.workout_session_id
      WHERE l.organization_id = member_exercise_set_logs.organization_id
        AND l.id = member_exercise_set_logs.exercise_log_id
        AND (
          app_security.is_platform_admin(auth.uid())
          OR app_security.has_permission(w.organization_id, 'training_programs.workouts.view', NULL::uuid)
          OR app_security.has_permission(w.organization_id, 'training_programs.workouts.view', w.branch_id)
          OR app_security.is_trainer_assigned_to_member_program(w.organization_id, w.member_program_id, auth.uid())
          OR app_security.is_own_member_record(w.organization_id, w.member_id, auth.uid())
        )
    )
  );

DROP POLICY IF EXISTS tpr_select ON public.trainer_program_reviews;
CREATE POLICY tpr_select ON public.trainer_program_reviews
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.is_trainer_assigned_to_member_program(organization_id, member_program_id, auth.uid())
    OR app_security.is_own_member_program(organization_id, member_program_id, auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.member_training_programs mtp
      WHERE mtp.organization_id = trainer_program_reviews.organization_id
        AND mtp.id = trainer_program_reviews.member_program_id
        AND (
          app_security.has_permission(mtp.organization_id, 'training_programs.workouts.view', NULL::uuid)
          OR app_security.has_permission(mtp.organization_id, 'training_programs.workouts.view', mtp.branch_id)
        )
    )
  );

-- 8. Audit Logs Policy (audit permission only) --------------------------------
DROP POLICY IF EXISTS tpal_select ON public.training_program_audit_logs;
CREATE POLICY tpal_select ON public.training_program_audit_logs
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'training_programs.audit.view', NULL::uuid)
    OR (branch_id IS NOT NULL AND app_security.has_permission(organization_id, 'training_programs.audit.view', branch_id))
  );

-- 9. Private Supabase Storage bucket: exercise-media --------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'exercise-media',
  'exercise-media',
  false,
  52428800, -- 50 MB max (short demo mp4/webm or images)
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']::text[]
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS exercise_media_select ON storage.objects;
CREATE POLICY exercise_media_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'exercise-media'
    AND (
      app_security.is_platform_admin(auth.uid())
      OR (storage.foldername(name))[1] = 'global'
      OR (
        app_security.safe_uuid((storage.foldername(name))[1]) IS NOT NULL
        AND app_security.has_active_membership(app_security.safe_uuid((storage.foldername(name))[1]), auth.uid())
      )
    )
  );

-- 10. Widen security_events_type_chk (preserving ALL 66 existing live values) -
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
    -- New Training Programs security event types
    'training_assessment_approved',
    'training_assessment_rejected',
    'training_program_assigned',
    'training_program_primary_trainer_changed',
    'training_workout_corrected',
    'training_cross_org_denied'
  ));

COMMIT;
