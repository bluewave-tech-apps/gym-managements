-- =============================================================================
-- SQL/RLS/Integrity Verification Suite for Class Scheduling Module
-- Runs inside BEGIN ... ROLLBACK so ZERO test rows persist.
-- Run:
--   Get-Content -Raw scripts/verify-scheduling-rls.sql | docker exec -i supabase-gym-db psql -v ON_ERROR_STOP=1 -U supabase_admin -d gym
-- =============================================================================

BEGIN;

DO $$
DECLARE
  v_org_a uuid;
  v_org_b uuid;
  v_br_a1 uuid;
  v_br_a2 uuid;
  v_br_b1 uuid;
  v_ft uuid;
  v_fac_a1 uuid;
  v_fac_a2 uuid;
  v_cat uuid;
  v_tp_cat uuid;
  v_tp uuid;
  v_ct uuid;
  v_cls uuid;
  v_cls_nofac uuid;
  v_sched uuid;
  v_sess_1 uuid;
  v_sess_nofac uuid;
  v_log_id uuid;
  v_err_code text;
BEGIN
  SELECT id INTO v_ft FROM public.facility_types LIMIT 1;
  SELECT id INTO v_cat FROM public.class_categories LIMIT 1;
  SELECT id INTO v_ct FROM public.class_types LIMIT 1;

  -- Setup Org A (2 branches) & Org B (1 branch)
  INSERT INTO public.organizations (name, slug, status)
  VALUES ('Test Sched Org A', 'test-sched-org-a-' || substr(md5(random()::text), 1, 6), 'active')
  RETURNING id INTO v_org_a;

  INSERT INTO public.organizations (name, slug, status)
  VALUES ('Test Sched Org B', 'test-sched-org-b-' || substr(md5(random()::text), 1, 6), 'active')
  RETURNING id INTO v_org_b;

  INSERT INTO public.branches (organization_id, branch_code, name, timezone, status)
  VALUES (v_org_a, 'A1', 'Branch A1', 'Africa/Cairo', 'active') RETURNING id INTO v_br_a1;

  INSERT INTO public.branches (organization_id, branch_code, name, timezone, status)
  VALUES (v_org_a, 'A2', 'Branch A2', 'UTC', 'active') RETURNING id INTO v_br_a2;

  INSERT INTO public.branches (organization_id, branch_code, name, timezone, status)
  VALUES (v_org_b, 'B1', 'Branch B1', 'UTC', 'active') RETURNING id INTO v_br_b1;

  INSERT INTO public.facilities (organization_id, branch_id, facility_type_id, code, name, capacity, status)
  VALUES (v_org_a, v_br_a1, v_ft, 'ST-A1', 'Studio A1', 20, 'active') RETURNING id INTO v_fac_a1;

  INSERT INTO public.facilities (organization_id, branch_id, facility_type_id, code, name, capacity, status)
  VALUES (v_org_a, v_br_a2, v_ft, 'ST-A2', 'Studio A2', 20, 'active') RETURNING id INTO v_fac_a2;

  INSERT INTO public.training_program_categories (organization_id, code, name)
  VALUES (v_org_a, 'tst_prog_' || substr(md5(random()::text), 1, 5), 'Test Program Cat')
  RETURNING id INTO v_tp_cat;

  INSERT INTO public.training_programs (organization_id, category_id, code, name, status)
  VALUES (v_org_a, v_tp_cat, 'TP-TST', 'Test Program', 'published') RETURNING id INTO v_tp;

  INSERT INTO public.classes (organization_id, training_program_id, category_id, class_type_id, code, name, duration_minutes, min_capacity, max_capacity, requires_facility, status)
  VALUES (v_org_a, v_tp, v_cat, v_ct, 'CL-A', 'Yoga A', 60, 1, 20, true, 'active') RETURNING id INTO v_cls;

  INSERT INTO public.classes (organization_id, training_program_id, category_id, class_type_id, code, name, duration_minutes, min_capacity, max_capacity, requires_facility, status)
  VALUES (v_org_a, v_tp, v_cat, v_ct, 'CL-NF', 'Outdoor Run', 60, 1, 30, false, 'active') RETURNING id INTO v_cls_nofac;

  -- SCH-01: Cross-branch facility assignment rejected by trigger
  BEGIN
    INSERT INTO public.class_sessions (organization_id, branch_id, class_id, facility_id, occurrence_date, starts_at, ends_at, capacity)
    VALUES (v_org_a, v_br_a1, v_cls, v_fac_a2, '2026-06-01', '2026-06-01T10:00:00Z', '2026-06-01T11:00:00Z', 15);
    RAISE EXCEPTION 'SCH-01 FAILED: cross-branch facility was allowed';
  EXCEPTION WHEN SQLSTATE '23514' THEN
    RAISE NOTICE 'SCH-01 PASS: cross-branch facility rejected (23514)';
  END;

  -- SCH-02: Nullable facility_id allowed for outdoor class
  INSERT INTO public.class_sessions (organization_id, branch_id, class_id, facility_id, occurrence_date, starts_at, ends_at, capacity, status)
  VALUES (v_org_a, v_br_a1, v_cls_nofac, NULL, '2026-06-01', '2026-06-01T07:00:00Z', '2026-06-01T08:00:00Z', 25, 'scheduled')
  RETURNING id INTO v_sess_nofac;
  RAISE NOTICE 'SCH-02 PASS: nullable facility_id accepted';

  -- SCH-03: Buffer-aware GiST exclusion blocks facility overlap within setup/cleanup buffer
  INSERT INTO public.class_sessions (
    organization_id, branch_id, class_id, facility_id, occurrence_date,
    starts_at, ends_at, setup_buffer_minutes, cleanup_buffer_minutes, capacity, status
  ) VALUES (
    v_org_a, v_br_a1, v_cls, v_fac_a1, '2026-06-01',
    '2026-06-01T10:00:00Z', '2026-06-01T11:00:00Z', 15, 15, 15, 'scheduled'
  ) RETURNING id INTO v_sess_1;

  BEGIN
    -- Starts at 11:05 (after 11:00 end, BUT inside 11:15 cleanup buffer!)
    INSERT INTO public.class_sessions (
      organization_id, branch_id, class_id, facility_id, occurrence_date,
      starts_at, ends_at, setup_buffer_minutes, cleanup_buffer_minutes, capacity, status
    ) VALUES (
      v_org_a, v_br_a1, v_cls, v_fac_a1, '2026-06-01',
      '2026-06-01T11:05:00Z', '2026-06-01T12:00:00Z', 0, 0, 15, 'scheduled'
    );
    RAISE EXCEPTION 'SCH-03 FAILED: buffer overlap was allowed';
  EXCEPTION WHEN SQLSTATE '23P01' THEN
    RAISE NOTICE 'SCH-03 PASS: buffer-aware facility overlap rejected (23P01)';
  END;

  -- SCH-04: Unique original_occurrence_key prevents duplicate generated session
  INSERT INTO public.class_schedules (
    organization_id, branch_id, class_id, facility_id, title, recurrence_type,
    start_date, local_start_time, local_end_time, duration_minutes, timezone, default_capacity, status
  ) VALUES (
    v_org_a, v_br_a1, v_cls, v_fac_a1, 'Series A', 'weekly',
    '2026-06-02', '18:00', '19:00', 60, 'Africa/Cairo', 15, 'active'
  ) RETURNING id INTO v_sched;

  INSERT INTO public.class_sessions (
    organization_id, branch_id, class_id, schedule_id, occurrence_date, original_occurrence_key,
    facility_id, starts_at, ends_at, capacity, status
  ) VALUES (
    v_org_a, v_br_a1, v_cls, v_sched, '2026-06-02', '2026-06-02T18:00',
    v_fac_a1, '2026-06-02T15:00:00Z', '2026-06-02T16:00:00Z', 15, 'scheduled'
  );

  BEGIN
    -- Different occurrence_date (simulated reschedule), SAME original_occurrence_key!
    INSERT INTO public.class_sessions (
      organization_id, branch_id, class_id, schedule_id, occurrence_date, original_occurrence_key,
      facility_id, starts_at, ends_at, capacity, status
    ) VALUES (
      v_org_a, v_br_a1, v_cls, v_sched, '2026-06-03', '2026-06-02T18:00',
      v_fac_a1, '2026-06-03T15:00:00Z', '2026-06-03T16:00:00Z', 15, 'scheduled'
    );
    RAISE EXCEPTION 'SCH-04 FAILED: duplicate original_occurrence_key allowed';
  EXCEPTION WHEN SQLSTATE '23505' THEN
    RAISE NOTICE 'SCH-04 PASS: duplicate original_occurrence_key rejected (23505)';
  END;

  -- SCH-05: class_schedule_change_logs immutability trigger blocks UPDATE/DELETE
  INSERT INTO public.class_schedule_change_logs (organization_id, branch_id, session_id, entity_type, action)
  VALUES (v_org_a, v_br_a1, v_sess_1, 'session', 'test.created')
  RETURNING id INTO v_log_id;

  BEGIN
    UPDATE public.class_schedule_change_logs SET action = 'tampered' WHERE id = v_log_id;
    RAISE EXCEPTION 'SCH-05 FAILED: change log update allowed';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    RAISE NOTICE 'SCH-05 PASS: change log UPDATE rejected (42501)';
  END;

  BEGIN
    DELETE FROM public.class_schedule_change_logs WHERE id = v_log_id;
    RAISE EXCEPTION 'SCH-05b FAILED: change log delete allowed';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    RAISE NOTICE 'SCH-05b PASS: change log DELETE rejected (42501)';
  END;

  -- SCH-06: Org-locked settings cannot be overridden on branch row
  BEGIN
    INSERT INTO public.class_scheduling_settings (organization_id, branch_id, allow_cross_branch_trainers)
    VALUES (v_org_a, v_br_a1, true);
    RAISE EXCEPTION 'SCH-06 FAILED: org-locked setting allowed on branch row';
  EXCEPTION WHEN SQLSTATE '23514' THEN
    RAISE NOTICE 'SCH-06 PASS: org-locked branch override rejected (23514)';
  END;

  -- SCH-07: Cross-org FK rejected
  BEGIN
    INSERT INTO public.class_sessions (organization_id, branch_id, class_id, facility_id, occurrence_date, starts_at, ends_at, capacity)
    VALUES (v_org_b, v_br_b1, v_cls, NULL, '2026-06-05', '2026-06-05T10:00:00Z', '2026-06-05T11:00:00Z', 10);
    RAISE EXCEPTION 'SCH-07 FAILED: cross-org class reference allowed';
  EXCEPTION WHEN SQLSTATE '23503' THEN
    RAISE NOTICE 'SCH-07 PASS: cross-org class reference rejected (23503)';
  END;

  -- SCH-08: bootstrap_org_operations_defaults seeds org scheduling settings & 4 approval policies
  PERFORM app_security.bootstrap_org_operations_defaults(v_org_a);
  IF NOT EXISTS (SELECT 1 FROM public.class_scheduling_settings WHERE organization_id = v_org_a AND branch_id IS NULL) THEN
    RAISE EXCEPTION 'SCH-08 FAILED: bootstrap did not create org scheduling settings';
  END IF;
  IF (SELECT count(*) FROM public.approval_policies WHERE organization_id = v_org_a AND action_code LIKE 'class_scheduling.%') <> 4 THEN
    RAISE EXCEPTION 'SCH-08 FAILED: bootstrap did not create 4 scheduling approval policies';
  END IF;
  RAISE NOTICE 'SCH-08 PASS: bootstrap seeds org settings & 4 approval policies';

  -- Silence unused variable warning
  v_err_code := v_sess_nofac::text;
  RAISE NOTICE 'ALL SCHEDULING SQL/RLS/INTEGRITY CHECKS PASSED (rolled back cleanly).';
END $$;

ROLLBACK;
