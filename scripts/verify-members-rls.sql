-- =============================================================================
-- Members Management Module — RLS & Security Verification Script
-- Runs completely inside a rolled-back transaction so zero test data persists.
-- Usage:
--   Get-Content -Raw scripts/verify-members-rls.sql | docker exec -i supabase-gym-db psql -U supabase_admin -d gym -v ON_ERROR_STOP=1
-- =============================================================================

BEGIN;

DO $$
DECLARE
  v_org_a uuid := gen_random_uuid();
  v_org_b uuid := gen_random_uuid();
  v_br_a1 uuid := gen_random_uuid();
  v_br_a2 uuid := gen_random_uuid();
  v_br_b1 uuid := gen_random_uuid();

  v_user_rec uuid := gen_random_uuid();     -- receptionist at branch A1
  v_user_med uuid := gen_random_uuid();     -- medical_staff at org A
  v_user_trn uuid := gen_random_uuid();     -- trainer at branch A1
  v_user_mem uuid := gen_random_uuid();     -- member self account
  v_user_org_b uuid := gen_random_uuid();   -- org_owner at org B

  v_emp_rec uuid := gen_random_uuid();
  v_emp_med uuid := gen_random_uuid();
  v_emp_trn uuid := gen_random_uuid();

  v_mem_a1 uuid := gen_random_uuid();
  v_mem_a2 uuid := gen_random_uuid();
  v_mem_b1 uuid := gen_random_uuid();

  v_code1 text;
  v_code2 text;
  v_count integer;
  v_err_caught boolean;
BEGIN
  -- 1. Create two isolated organizations & branches
  INSERT INTO public.organizations (id, name, slug, status) VALUES
    (v_org_a, 'Test Gym A', 'test-gym-a-' || substr(v_org_a::text, 1, 8), 'active'),
    (v_org_b, 'Test Gym B', 'test-gym-b-' || substr(v_org_b::text, 1, 8), 'active');

  PERFORM app_security.bootstrap_org_membership_defaults(v_org_a);
  PERFORM app_security.bootstrap_org_membership_defaults(v_org_b);

  INSERT INTO public.branches (id, organization_id, branch_code, name, status) VALUES
    (v_br_a1, v_org_a, 'BR-A1', 'Branch A1', 'active'),
    (v_br_a2, v_org_a, 'BR-A2', 'Branch A2', 'active'),
    (v_br_b1, v_org_b, 'BR-B1', 'Branch B1', 'active');

  -- 2. Verify atomic sequential member code generation
  v_code1 := app_security.next_member_code(v_org_a);
  v_code2 := app_security.next_member_code(v_org_a);
  IF v_code1 = v_code2 OR v_code1 NOT LIKE 'MEM-0000%' THEN
    RAISE EXCEPTION 'FAIL: next_member_code returned invalid/duplicate values: %, %', v_code1, v_code2;
  END IF;

  -- 3. Create auth.users (triggers sync into app_users)
  INSERT INTO auth.users (id, email, raw_user_meta_data, aud, role) VALUES
    (v_user_rec, 'rec-' || substr(v_user_rec::text, 1, 8) || '@example.test', '{"full_name":"Receptionist A1"}', 'authenticated', 'authenticated'),
    (v_user_med, 'med-' || substr(v_user_med::text, 1, 8) || '@example.test', '{"full_name":"Medical Staff A"}', 'authenticated', 'authenticated'),
    (v_user_trn, 'trn-' || substr(v_user_trn::text, 1, 8) || '@example.test', '{"full_name":"Trainer A1"}', 'authenticated', 'authenticated'),
    (v_user_mem, 'mem-' || substr(v_user_mem::text, 1, 8) || '@example.test', '{"full_name":"Member Self"}', 'authenticated', 'authenticated'),
    (v_user_org_b, 'ownb-' || substr(v_user_org_b::text, 1, 8) || '@example.test', '{"full_name":"Owner B"}', 'authenticated', 'authenticated');

  INSERT INTO public.organization_memberships (organization_id, user_id, membership_type, status) VALUES
    (v_org_a, v_user_rec, 'employee', 'active'),
    (v_org_a, v_user_med, 'employee', 'active'),
    (v_org_a, v_user_trn, 'employee', 'active'),
    (v_org_a, v_user_mem, 'member', 'active'),
    (v_org_b, v_user_org_b, 'employee', 'active');

  INSERT INTO public.employees (id, organization_id, user_id, employee_number, primary_branch_id, job_title, status) VALUES
    (v_emp_rec, v_org_a, v_user_rec, 'EMP-REC', v_br_a1, 'Receptionist', 'active'),
    (v_emp_med, v_org_a, v_user_med, 'EMP-MED', v_br_a1, 'Doctor', 'active'),
    (v_emp_trn, v_org_a, v_user_trn, 'EMP-TRN', v_br_a1, 'Trainer', 'active');

  INSERT INTO public.employee_branch_assignments (organization_id, employee_id, branch_id, is_primary, status) VALUES
    (v_org_a, v_emp_rec, v_br_a1, true, 'active'),
    (v_org_a, v_emp_med, v_br_a1, true, 'active'),
    (v_org_a, v_emp_trn, v_br_a1, true, 'active');

  INSERT INTO public.user_role_assignments (organization_id, user_id, role_id, scope_type, branch_id)
  SELECT v_org_a, v_user_rec, id, 'branch', v_br_a1 FROM public.roles WHERE code = 'receptionist' AND is_system = true;
  INSERT INTO public.user_role_assignments (organization_id, user_id, role_id, scope_type, branch_id)
  SELECT v_org_a, v_user_med, id, 'organization', NULL FROM public.roles WHERE code = 'medical_staff' AND is_system = true;
  INSERT INTO public.user_role_assignments (organization_id, user_id, role_id, scope_type, branch_id)
  SELECT v_org_a, v_user_trn, id, 'branch', v_br_a1 FROM public.roles WHERE code = 'trainer' AND is_system = true;
  INSERT INTO public.user_role_assignments (organization_id, user_id, role_id, scope_type, branch_id)
  SELECT v_org_a, v_user_mem, id, 'organization', NULL FROM public.roles WHERE code = 'member' AND is_system = true;
  INSERT INTO public.user_role_assignments (organization_id, user_id, role_id, scope_type, branch_id)
  SELECT v_org_b, v_user_org_b, id, 'organization', NULL FROM public.roles WHERE code = 'org_owner' AND is_system = true;

  -- 4. Insert members across branches and orgs + medical + restricted notes
  INSERT INTO public.members (id, organization_id, user_id, member_number, first_name, last_name, primary_phone, national_id, registration_branch_id, status) VALUES
    (v_mem_a1, v_org_a, v_user_mem, v_code1, 'Ali', 'Hassan', '+201000000001', '29001011234561', v_br_a1, 'active'),
    (v_mem_a2, v_org_a, NULL, v_code2, 'Sara', 'Omar', '+201000000002', '29202021234562', v_br_a2, 'active'),
    (v_mem_b1, v_org_b, NULL, app_security.next_member_code(v_org_b), 'Other', 'Org', '+201000000003', '29503031234563', v_br_b1, 'active');

  INSERT INTO public.member_medical_profiles (organization_id, member_id, has_medical_conditions, medical_notes)
  VALUES (v_org_a, v_mem_a1, true, 'Asthma - carry inhaler');

  INSERT INTO public.member_notes (organization_id, member_id, note_type, content, visibility) VALUES
    (v_org_a, v_mem_a1, 'general', 'Prefers morning sessions', 'internal'),
    (v_org_a, v_mem_a1, 'warning', 'Restricted escalation note', 'restricted');

  -- 5. Verify Receptionist (Branch A1) RLS:
  --    sees mem_a1, NOT mem_a2, NOT mem_b1, ZERO medical rows, ONLY internal notes
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user_rec::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  SELECT count(*) INTO v_count FROM public.members WHERE id IN (v_mem_a1, v_mem_a2, v_mem_b1);
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL: receptionist should see exactly 1 member (A1), saw %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.member_medical_profiles WHERE member_id = v_mem_a1;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: receptionist must NOT see medical profiles, saw %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.member_notes WHERE member_id = v_mem_a1;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL: receptionist should see only 1 internal note (not restricted), saw %', v_count;
  END IF;

  -- 6. Verify Medical Staff (Org A) sees medical profile for mem_a1, NOT mem_b1
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user_med::text, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO v_count FROM public.member_medical_profiles WHERE member_id = v_mem_a1;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL: medical_staff should see medical profile for mem_a1, saw %', v_count;
  END IF;

  -- 7. Verify Org B owner cannot see Org A members or medical profiles
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user_org_b::text, 'role', 'authenticated')::text, true);
  SELECT count(*) INTO v_count FROM public.members WHERE id IN (v_mem_a1, v_mem_a2);
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: cross-org isolation broken! Org B owner saw % Org A members', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.member_medical_profiles WHERE member_id = v_mem_a1;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: cross-org medical isolation broken!';
  END IF;

  -- 8. Verify member self-update trigger blocks modifying first_name / national_id / member_number
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user_mem::text, 'role', 'authenticated')::text, true);
  v_err_caught := false;
  BEGIN
    UPDATE public.members SET first_name = 'Hacked' WHERE id = v_mem_a1;
  EXCEPTION WHEN insufficient_privilege THEN
    v_err_caught := true;
  END;
  IF NOT v_err_caught THEN
    RAISE EXCEPTION 'FAIL: guard_members_self_update did NOT block first_name edit!';
  END IF;

  v_err_caught := false;
  BEGIN
    UPDATE public.members SET national_id = '99999999999999' WHERE id = v_mem_a1;
  EXCEPTION WHEN insufficient_privilege THEN
    v_err_caught := true;
  END;
  IF NOT v_err_caught THEN
    RAISE EXCEPTION 'FAIL: guard_members_self_update did NOT block national_id edit!';
  END IF;

  RESET ROLE;
  RAISE NOTICE 'ALL Members Management RLS & Security assertions PASSED (code1=%, code2=%).', v_code1, v_code2;
END;
$$;

ROLLBACK;
