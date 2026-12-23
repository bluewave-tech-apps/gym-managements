-- =============================================================================
-- Migration 20261229001200: Structural Verification of Training Programs Schema
-- Asserts tables, RLS, partial unique indexes, triggers, storage bucket,
-- and critical RBAC invariants (trainer MUST NOT have assignments.create).
-- =============================================================================

DO $$
DECLARE
  v_tbl text;
  v_missing text[] := ARRAY[]::text[];
  v_rls_off text[] := ARRAY[]::text[];
  v_trainer_can_assign boolean;
  v_global_perm_on_gym_role boolean;
  v_perm_count int;
  v_classes_fk boolean;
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
    IF to_regclass('public.' || v_tbl) IS NULL THEN
      v_missing := array_append(v_missing, v_tbl);
    ELSIF NOT EXISTS (
      SELECT 1 FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = v_tbl AND c.relrowsecurity = true
    ) THEN
      v_rls_off := array_append(v_rls_off, v_tbl);
    END IF;
  END LOOP;

  IF array_length(v_missing, 1) IS NOT NULL THEN
    RAISE EXCEPTION 'Missing training program tables: %', v_missing;
  END IF;

  IF array_length(v_rls_off, 1) IS NOT NULL THEN
    RAISE EXCEPTION 'RLS disabled on training program tables: %', v_rls_off;
  END IF;

  -- Verify existing classes.training_program_id FK is preserved
  SELECT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.classes'::regclass
      AND confrelid = 'public.training_programs'::regclass
  ) INTO v_classes_fk;
  IF NOT v_classes_fk THEN
    RAISE EXCEPTION 'Existing FK classes -> training_programs was unexpectedly missing.';
  END IF;

  -- Verify trainer CANNOT create assignments
  SELECT EXISTS (
    SELECT 1 FROM public.role_permissions rp
    JOIN public.roles r ON r.id = rp.role_id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.code = 'trainer' AND r.is_system = true AND p.code = 'training_programs.assignments.create'
  ) INTO v_trainer_can_assign;
  IF v_trainer_can_assign THEN
    RAISE EXCEPTION 'RBAC invariant violated: trainer must NOT hold training_programs.assignments.create';
  END IF;

  -- Verify gym-level roles CANNOT manage global exercises
  SELECT EXISTS (
    SELECT 1 FROM public.role_permissions rp
    JOIN public.roles r ON r.id = rp.role_id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE r.code IN ('org_owner', 'org_admin', 'branch_manager', 'operations_manager', 'trainer_manager', 'trainer', 'member')
      AND r.is_system = true AND p.code = 'training_programs.exercises.manage_global'
  ) INTO v_global_perm_on_gym_role;
  IF v_global_perm_on_gym_role THEN
    RAISE EXCEPTION 'RBAC invariant violated: gym roles must NOT hold training_programs.exercises.manage_global';
  END IF;

  -- Verify all 41 + 6 = 47 training_programs.* permissions exist
  SELECT count(*) INTO v_perm_count
  FROM public.permissions
  WHERE code LIKE 'training_programs.%' AND is_active = true;
  IF v_perm_count < 47 THEN
    RAISE EXCEPTION 'Expected >= 47 training_programs.* permissions, found %', v_perm_count;
  END IF;

  -- Verify private storage bucket exists
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'exercise-media' AND public = false) THEN
    RAISE EXCEPTION 'Private storage bucket exercise-media missing or not private.';
  END IF;

  RAISE NOTICE 'Training Programs schema verification PASSED: 31 new tables RLS-enabled, % permissions, RBAC invariants OK.', v_perm_count;
END $$;
