-- =============================================================================
-- Verification Script: Employee Onboarding, Mandatory MFA & Access Mgmt (20261231000200)
-- Run via: docker exec -i supabase-gym-db psql -U supabase_admin -d gym -v ON_ERROR_STOP=1
-- =============================================================================

DO $$
DECLARE
  v_count integer;
  v_default text;
  v_off_orgs integer;
  v_can_read_hash boolean;
  v_can_read_overrides boolean;
  v_can_update_must_change boolean;
  v_emp_num text;
BEGIN
  -- 1. Verify organization_settings.require_mfa_for_all_staff default = true & no org left false
  SELECT column_default INTO v_default
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'organization_settings' AND column_name = 'require_mfa_for_all_staff';
  IF v_default IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'FAIL: require_mfa_for_all_staff default is %, expected true', v_default;
  END IF;

  SELECT COUNT(*) INTO v_off_orgs FROM public.organization_settings WHERE require_mfa_for_all_staff = false;
  IF v_off_orgs > 0 THEN
    RAISE EXCEPTION 'FAIL: % organization_settings row(s) still have require_mfa_for_all_staff = false', v_off_orgs;
  END IF;

  -- 2. Verify new columns exist
  SELECT COUNT(*) INTO v_count
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'app_users'
    AND column_name IN ('must_change_password', 'temp_password_expires_at', 'password_changed_at', 'last_login_at');
  IF v_count <> 4 THEN
    RAISE EXCEPTION 'FAIL: app_users missing password lifecycle columns (found %/4)', v_count;
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'employees'
    AND column_name IN ('approval_status', 'approved_by', 'approved_at', 'approval_notes', 'activation_method', 'created_by');
  IF v_count <> 6 THEN
    RAISE EXCEPTION 'FAIL: employees missing onboarding columns (found %/6)', v_count;
  END IF;

  -- 3. Verify column-level privileges for authenticated
  SELECT has_column_privilege('authenticated', 'public.user_invitations', 'token_hash', 'SELECT') INTO v_can_read_hash;
  IF v_can_read_hash THEN
    RAISE EXCEPTION 'FAIL: authenticated MUST NOT SELECT user_invitations.token_hash';
  END IF;

  SELECT has_column_privilege('authenticated', 'public.user_invitations', 'intended_permission_overrides', 'SELECT') INTO v_can_read_overrides;
  IF v_can_read_overrides THEN
    RAISE EXCEPTION 'FAIL: authenticated MUST NOT SELECT user_invitations.intended_permission_overrides';
  END IF;

  SELECT has_column_privilege('authenticated', 'public.app_users', 'must_change_password', 'UPDATE') INTO v_can_update_must_change;
  IF v_can_update_must_change THEN
    RAISE EXCEPTION 'FAIL: authenticated MUST NOT UPDATE app_users.must_change_password';
  END IF;

  -- 4. Verify least-privilege grants for employees.reset_password and employees.manage_mfa
  SELECT COUNT(*) INTO v_count
  FROM public.role_permissions rp
  JOIN public.roles r ON r.id = rp.role_id
  JOIN public.permissions p ON p.id = rp.permission_id
  WHERE p.code = 'employees.reset_password' AND r.is_system = true AND r.organization_id IS NULL
    AND r.code NOT IN ('platform_super_admin', 'org_owner', 'org_admin', 'hr_manager');
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: employees.reset_password leaked to % unauthorized system role(s)', v_count;
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM public.role_permissions rp
  JOIN public.roles r ON r.id = rp.role_id
  JOIN public.permissions p ON p.id = rp.permission_id
  WHERE p.code = 'employees.manage_mfa' AND r.is_system = true AND r.organization_id IS NULL
    AND r.code NOT IN ('platform_super_admin', 'org_owner', 'org_admin');
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: employees.manage_mfa leaked to % unauthorized system role(s)', v_count;
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM public.role_permissions rp
  JOIN public.roles r ON r.id = rp.role_id
  JOIN public.permissions p ON p.id = rp.permission_id
  WHERE p.code = 'employees.manage_mfa' AND r.code IN ('org_owner', 'org_admin');
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'FAIL: employees.manage_mfa missing from org_owner/org_admin (found %/2)', v_count;
  END IF;

  -- 5. Verify no-self-approval trigger exists
  SELECT COUNT(*) INTO v_count
  FROM pg_trigger
  WHERE tgname = 'trg_employees_guard_no_self_approval';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL: trg_employees_guard_no_self_approval missing';
  END IF;

  -- 6. Verify peek mode of next_employee_number (read-only)
  SELECT app_security.next_employee_number(id, true) INTO v_emp_num
  FROM public.organizations LIMIT 1;
  IF v_emp_num IS NOT NULL AND v_emp_num !~ '^EMP-[0-9]{4,}$' THEN
    RAISE EXCEPTION 'FAIL: next_employee_number returned invalid format: %', v_emp_num;
  END IF;

  RAISE NOTICE 'PASS: All employee onboarding & access management DB/RLS checks succeeded (next employee # preview: %)', COALESCE(v_emp_num, 'none');
END $$;
