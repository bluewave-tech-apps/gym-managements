-- =============================================================================
-- Rolled-back RLS & Integrity Verification Suite for Training Programs Module
-- Run:
--   Get-Content -Raw scripts\verify-training-programs-rls.sql |
--     docker exec -i supabase-gym-db psql -U supabase_admin -d gym -v ON_ERROR_STOP=1
-- Everything runs inside BEGIN ... ROLLBACK so zero test rows persist.
-- =============================================================================

BEGIN;

DO $$
DECLARE
  v_org_a uuid;
  v_org_b uuid;
  v_branch_a uuid;
  v_branch_b uuid;
  v_cat_id uuid;
  v_goal_id uuid;
  v_ex_global_id uuid;
  v_ex_custom_id uuid;
  v_prog_a_id uuid;
  v_ver_a_id uuid;
  v_week_a_id uuid;
  v_sess_a_id uuid;
  v_user_a uuid;
  v_user_b uuid;
  v_emp_a uuid;
  v_trainer_a1 uuid;
  v_trainer_a2 uuid;
  v_member_a uuid;
  v_asm_a uuid;
  v_mtp_a uuid;
  v_ok boolean;
  v_count int;
  v_err text;
BEGIN
  -- Setup two synthetic orgs (A & B) with branches
  INSERT INTO public.organizations (slug, name, status) VALUES ('verify-tp-org-a', 'Verify Org A', 'active') RETURNING id INTO v_org_a;
  INSERT INTO public.organizations (slug, name, status) VALUES ('verify-tp-org-b', 'Verify Org B', 'active') RETURNING id INTO v_org_b;
  INSERT INTO public.branches (organization_id, branch_code, name, timezone, status) VALUES (v_org_a, 'VTP-A1', 'Branch A1', 'UTC', 'active') RETURNING id INTO v_branch_a;
  INSERT INTO public.branches (organization_id, branch_code, name, timezone, status) VALUES (v_org_b, 'VTP-B1', 'Branch B1', 'UTC', 'active') RETURNING id INTO v_branch_b;

  SELECT id INTO v_cat_id FROM public.training_program_categories WHERE organization_id IS NULL LIMIT 1;
  SELECT id INTO v_goal_id FROM public.training_goals WHERE organization_id IS NULL LIMIT 1;
  SELECT id INTO v_ex_global_id FROM public.exercises WHERE organization_id IS NULL LIMIT 1;

  -- Synthetic custom exercise owned by Org A
  INSERT INTO public.exercises (organization_id, category_id, code, name, exercise_type, difficulty_level, default_measurement_type, status)
  VALUES (v_org_a, (SELECT category_id FROM public.exercises WHERE id = v_ex_global_id), 'verify_custom_lift', 'Verify Custom Lift', 'strength', 'beginner', 'reps_weight', 'active')
  RETURNING id INTO v_ex_custom_id;

  -- Test 1: Cross-org custom exercise isolation via unique code check (Org B can reuse code)
  INSERT INTO public.exercises (organization_id, category_id, code, name, exercise_type, difficulty_level, default_measurement_type, status)
  VALUES (v_org_b, (SELECT category_id FROM public.exercises WHERE id = v_ex_global_id), 'verify_custom_lift', 'Verify Custom Lift', 'strength', 'beginner', 'reps_weight', 'active');

  -- Synthetic auth/app users, employee, trainers, member
  INSERT INTO auth.users (id, email) VALUES (gen_random_uuid(), 'verify_tp_a@example.test') RETURNING id INTO v_user_a;
  INSERT INTO auth.users (id, email) VALUES (gen_random_uuid(), 'verify_tp_b@example.test') RETURNING id INTO v_user_b;
  INSERT INTO public.organization_memberships (organization_id, user_id, membership_type, status) VALUES (v_org_a, v_user_a, 'employee', 'active');
  INSERT INTO public.organization_memberships (organization_id, user_id, membership_type, status) VALUES (v_org_b, v_user_b, 'employee', 'active');

  INSERT INTO public.employees (organization_id, primary_branch_id, employee_number, job_title, status) VALUES (v_org_a, v_branch_a, 'VTP-E1', 'Trainer', 'active') RETURNING id INTO v_emp_a;
  INSERT INTO public.trainers (organization_id, employee_id, status) VALUES (v_org_a, v_emp_a, 'active') RETURNING id INTO v_trainer_a1;
  INSERT INTO public.employees (organization_id, primary_branch_id, employee_number, job_title, status) VALUES (v_org_a, v_branch_a, 'VTP-E2', 'Trainer', 'active') RETURNING id INTO v_emp_a;
  INSERT INTO public.trainers (organization_id, employee_id, status) VALUES (v_org_a, v_emp_a, 'active') RETURNING id INTO v_trainer_a2;

  INSERT INTO public.members (organization_id, member_number, status) VALUES (v_org_a, 'VTP-M1', 'active') RETURNING id INTO v_member_a;

  -- Synthetic program & draft version
  INSERT INTO public.training_programs (organization_id, category_id, code, name, program_kind, status)
  VALUES (v_org_a, v_cat_id, 'VTP-P1', 'Verify Program', 'workout_template', 'draft')
  RETURNING id INTO v_prog_a_id;

  INSERT INTO public.training_program_versions (organization_id, program_id, version_number, title, duration_weeks, status)
  VALUES (v_org_a, v_prog_a_id, 1, 'V1', 4, 'draft')
  RETURNING id INTO v_ver_a_id;

  -- Test 2: Publish validator rejects incomplete draft (0 goals/weeks/sessions)
  SELECT (app_security.validate_training_program_version_publishable(v_org_a, v_ver_a_id)->>'valid')::boolean INTO v_ok;
  IF v_ok THEN
    RAISE EXCEPTION 'FAIL: Empty draft version should NOT pass publish validation';
  END IF;

  INSERT INTO public.training_program_goals (organization_id, version_id, goal_id, is_primary) VALUES (v_org_a, v_ver_a_id, v_goal_id, true);
  INSERT INTO public.training_program_weeks (organization_id, version_id, week_number, title) VALUES (v_org_a, v_ver_a_id, 1, 'Week 1') RETURNING id INTO v_week_a_id;
  INSERT INTO public.training_program_sessions (organization_id, version_id, week_id, day_number, position_in_week, name) VALUES (v_org_a, v_ver_a_id, v_week_a_id, 1, 1, 'Day 1') RETURNING id INTO v_sess_a_id;
  INSERT INTO public.training_session_exercises (organization_id, version_id, session_id, exercise_id, sequence_order, exercise_name_snapshot, sets, min_reps, max_reps)
  VALUES (v_org_a, v_ver_a_id, v_sess_a_id, v_ex_global_id, 1, 'Squat', 4, 6, 8);

  -- Test 3: Publish validator passes once goal/week/session exist
  SELECT (app_security.validate_training_program_version_publishable(v_org_a, v_ver_a_id)->>'valid')::boolean INTO v_ok;
  IF NOT v_ok THEN
    RAISE EXCEPTION 'FAIL: Valid draft version should pass publish validation';
  END IF;

  UPDATE public.training_program_versions SET status = 'published', published_at = now() WHERE id = v_ver_a_id;

  -- Test 4: Published version immutability trigger blocks edits
  BEGIN
    UPDATE public.training_program_versions SET title = 'Hacked Title' WHERE id = v_ver_a_id;
    RAISE EXCEPTION 'FAIL: Published version allowed direct title update!';
  EXCEPTION WHEN check_violation THEN
    -- expected
  END;

  -- Test 5: Published version child immutability trigger blocks adding weeks
  BEGIN
    INSERT INTO public.training_program_weeks (organization_id, version_id, week_number, title) VALUES (v_org_a, v_ver_a_id, 2, 'Week 2');
    RAISE EXCEPTION 'FAIL: Published version allowed inserting child week!';
  EXCEPTION WHEN check_violation THEN
    -- expected
  END;

  -- Test 6: Draft assessment blocks program assignment (DB trigger)
  INSERT INTO public.member_training_assessments (organization_id, branch_id, member_id, assessment_number, fitness_level, status)
  VALUES (v_org_a, v_branch_a, v_member_a, app_security.next_training_number(v_org_a, 'assessment'), 'beginner', 'draft')
  RETURNING id INTO v_asm_a;

  BEGIN
    INSERT INTO public.member_training_programs (organization_id, branch_id, member_id, assessment_id, source_program_id, source_version_id, source_version_number, assignment_number, program_code, program_name, duration_weeks, start_date, planned_end_date)
    VALUES (v_org_a, v_branch_a, v_member_a, v_asm_a, v_prog_a_id, v_ver_a_id, 1, app_security.next_training_number(v_org_a, 'assignment'), 'VTP-P1', 'Verify Program', 4, CURRENT_DATE, CURRENT_DATE + 27);
    RAISE EXCEPTION 'FAIL: Assignment with draft assessment should be blocked!';
  EXCEPTION WHEN check_violation THEN
    -- expected
  END;

  -- Approve assessment and assign program
  UPDATE public.member_training_assessments SET status = 'approved', approved_at = now(), approved_by = v_user_a WHERE id = v_asm_a;

  INSERT INTO public.member_training_programs (organization_id, branch_id, member_id, assessment_id, source_program_id, source_version_id, source_version_number, assignment_number, program_code, program_name, duration_weeks, start_date, planned_end_date, status)
  VALUES (v_org_a, v_branch_a, v_member_a, v_asm_a, v_prog_a_id, v_ver_a_id, 1, app_security.next_training_number(v_org_a, 'assignment'), 'VTP-P1', 'Verify Program', 4, CURRENT_DATE, CURRENT_DATE + 27, 'active')
  RETURNING id INTO v_mtp_a;

  -- Test 7: Multiple active primary trainers blocked by partial unique index
  INSERT INTO public.member_program_trainers (organization_id, member_program_id, trainer_id, trainer_role)
  VALUES (v_org_a, v_mtp_a, v_trainer_a1, 'primary');

  BEGIN
    INSERT INTO public.member_program_trainers (organization_id, member_program_id, trainer_id, trainer_role)
    VALUES (v_org_a, v_mtp_a, v_trainer_a2, 'primary');
    RAISE EXCEPTION 'FAIL: Second active primary trainer should be blocked!';
  EXCEPTION WHEN unique_violation THEN
    -- expected
  END;

  -- Test 8: Primary trainer cannot also be added as active supporting trainer
  BEGIN
    INSERT INTO public.member_program_trainers (organization_id, member_program_id, trainer_id, trainer_role)
    VALUES (v_org_a, v_mtp_a, v_trainer_a1, 'supporting');
    RAISE EXCEPTION 'FAIL: Primary trainer duplicated as supporting trainer should be blocked!';
  EXCEPTION WHEN unique_violation THEN
    -- expected
  END;

  -- Valid supporting trainer succeeds
  INSERT INTO public.member_program_trainers (organization_id, member_program_id, trainer_id, trainer_role)
  VALUES (v_org_a, v_mtp_a, v_trainer_a2, 'supporting');

  -- Test 9: Double open pause blocked by partial unique index
  INSERT INTO public.member_program_pause_periods (organization_id, member_program_id, pause_reason)
  VALUES (v_org_a, v_mtp_a, 'Travel');
  BEGIN
    INSERT INTO public.member_program_pause_periods (organization_id, member_program_id, pause_reason)
    VALUES (v_org_a, v_mtp_a, 'Injury');
    RAISE EXCEPTION 'FAIL: Second concurrent open pause should be blocked!';
  EXCEPTION WHEN unique_violation THEN
    -- expected
  END;

  -- Test 10: Append-only audit log trigger blocks UPDATE/DELETE
  INSERT INTO public.training_program_audit_logs (organization_id, branch_id, member_program_id, entity_type, action)
  VALUES (v_org_a, v_branch_a, v_mtp_a, 'member_training_program', 'assigned');
  BEGIN
    UPDATE public.training_program_audit_logs SET action = 'tampered' WHERE member_program_id = v_mtp_a;
    RAISE EXCEPTION 'FAIL: Audit log allowed UPDATE!';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT ILIKE '%immutable%' THEN
      RAISE;
    END IF;
  END;

  -- Test 11: Cross-org member_training_programs reference blocked by integrity trigger & composite FK
  BEGIN
    INSERT INTO public.member_training_programs (organization_id, branch_id, member_id, assessment_id, source_program_id, source_version_id, source_version_number, assignment_number, program_code, program_name, duration_weeks, start_date, planned_end_date)
    VALUES (v_org_b, v_branch_b, v_member_a, v_asm_a, v_prog_a_id, v_ver_a_id, 1, 'TPG-CROSS-01', 'VTP-P1', 'Cross Org', 4, CURRENT_DATE, CURRENT_DATE + 27);
    RAISE EXCEPTION 'FAIL: Cross-org FK reference should be blocked!';
  EXCEPTION WHEN foreign_key_violation OR check_violation THEN
    -- expected (double defense in depth)
  END;

  -- Test 12: RLS isolates Org B user from Org A custom exercises & member programs
  PERFORM set_config('request.jwt.claim.sub', v_user_b::text, true);
  PERFORM set_config('role', 'authenticated', true);

  SELECT count(*) INTO v_count FROM public.exercises WHERE id = v_ex_custom_id;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: Org B user could see Org A custom exercise via RLS!';
  END IF;

  SELECT count(*) INTO v_count FROM public.exercises WHERE id = v_ex_global_id;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL: Org B user could NOT see global exercise via RLS!';
  END IF;

  SELECT count(*) INTO v_count FROM public.member_training_programs WHERE id = v_mtp_a;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: Org B user could see Org A member program via RLS!';
  END IF;

  -- Test 13: authenticated role cannot INSERT into exercises directly
  BEGIN
    INSERT INTO public.exercises (organization_id, category_id, code, name)
    VALUES (v_org_b, (SELECT id FROM public.exercise_categories LIMIT 1), 'direct_hack', 'Direct Hack');
    RAISE EXCEPTION 'FAIL: authenticated role should not have INSERT privilege on exercises!';
  EXCEPTION WHEN insufficient_privilege THEN
    -- expected
  END;

  RESET role;
  RAISE NOTICE 'ALL 13 TRAINING PROGRAMS RLS & INTEGRITY TESTS PASSED (rolled back cleanly).';
END $$;

ROLLBACK;
