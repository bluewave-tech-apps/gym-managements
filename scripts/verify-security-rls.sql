-- =============================================================================
-- Phase 7 Comprehensive Security, Tenant Isolation & RLS Verification Suite
-- Runs inside a single transaction and ROLLS BACK at the end (no leftover data).
-- Execute via: docker exec -i supabase-gym-db psql -U supabase_admin -d gym -v ON_ERROR_STOP=1 < scripts/verify-security-rls.sql
-- =============================================================================

BEGIN;

-- 1. Create test auth users (verifies auth.users -> public.app_users sync trigger)
INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) VALUES
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-a@sec.test', '{"full_name":"Owner A"}', now(), now()),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-b@sec.test', '{"full_name":"Owner B"}', now(), now()),
  ('10000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mgr-a1@sec.test', '{"full_name":"Manager A1"}', now(), now()),
  ('10000000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'recep-a1@sec.test', '{"full_name":"Receptionist A1"}', now(), now()),
  ('10000000-0000-4000-8000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'member-a@sec.test', '{"full_name":"Member A"}', now(), now()),
  ('10000000-0000-4000-8000-000000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'suspended@sec.test', '{"full_name":"Suspended User"}', now(), now());

-- 2. Orgs & Branches
INSERT INTO public.organizations (id, name, slug, status) VALUES
  ('20000000-0000-4000-8000-000000000001', 'Sec Org A', 'sec-org-a', 'active'),
  ('20000000-0000-4000-8000-000000000002', 'Sec Org B', 'sec-org-b', 'active');

INSERT INTO public.branches (id, organization_id, branch_code, name, status) VALUES
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'A1', 'Branch A1', 'active'),
  ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'A2', 'Branch A2', 'active'),
  ('30000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000002', 'B1', 'Branch B1', 'active');

-- 3. Memberships
INSERT INTO public.organization_memberships (organization_id, user_id, membership_type, status, joined_at) VALUES
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'employee', 'active', now()),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'employee', 'active', now()),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003', 'employee', 'active', now()),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000004', 'employee', 'active', now()),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000005', 'member', 'active', now()),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000006', 'employee', 'active', now());

-- 4. Employees & Member
INSERT INTO public.employees (id, organization_id, user_id, employee_number, primary_branch_id, job_title, status) VALUES
  ('40000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'SA-1', '30000000-0000-4000-8000-000000000001', 'Owner', 'active'),
  ('40000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'SB-1', '30000000-0000-4000-8000-000000000003', 'Owner', 'active'),
  ('40000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003', 'SA-2', '30000000-0000-4000-8000-000000000001', 'Manager', 'active'),
  ('40000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000004', 'SA-3', '30000000-0000-4000-8000-000000000001', 'Receptionist', 'active'),
  ('40000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000006', 'SA-4', '30000000-0000-4000-8000-000000000001', 'Staff', 'active');

INSERT INTO public.employee_branch_assignments (organization_id, employee_id, branch_id, is_primary, status) VALUES
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000001', true, 'active'),
  ('20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000001', true, 'active');

INSERT INTO public.members (id, organization_id, user_id, member_number, status, joined_at) VALUES
  ('50000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000005', 'MA-1', 'active', now());

-- Roles
INSERT INTO public.user_role_assignments (id, organization_id, user_id, role_id, scope_type, branch_id) VALUES
  ('60000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', (SELECT id FROM public.roles WHERE code='org_owner' AND is_system), 'organization', NULL),
  ('60000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', (SELECT id FROM public.roles WHERE code='org_owner' AND is_system), 'organization', NULL),
  ('60000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003', (SELECT id FROM public.roles WHERE code='branch_manager' AND is_system), 'branch', '30000000-0000-4000-8000-000000000001'),
  ('60000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000004', (SELECT id FROM public.roles WHERE code='receptionist' AND is_system), 'branch', '30000000-0000-4000-8000-000000000001'),
  ('60000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000005', (SELECT id FROM public.roles WHERE code='member' AND is_system), 'organization', NULL),
  ('60000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000006', (SELECT id FROM public.roles WHERE code='org_owner' AND is_system), 'organization', NULL);

-- Seed audit & security events in Org A and Org B
INSERT INTO public.audit_logs (id, organization_id, actor_user_id, action, entity_type) VALUES
  ('70000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'test.a', 'org'),
  ('70000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'test.b', 'org');

-- Suspend user 6
UPDATE public.app_users SET status = 'suspended' WHERE id = '10000000-0000-4000-8000-000000000006';

-- SEC-01: Org A Owner cannot see Org B data
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.organizations) <> 1 THEN RAISE EXCEPTION 'SEC-01 FAIL: org leak'; END IF;
  IF (SELECT count(*) FROM public.audit_logs) <> 1 THEN RAISE EXCEPTION 'SEC-01 FAIL: audit leak'; END IF;
  RAISE NOTICE 'PASS SEC-01: Org A isolated from Org B across orgs and audit_logs';
END $$;

-- SEC-02: Branch A1 manager cannot access Branch A2
SET LOCAL "request.jwt.claims" = '{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated"}';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.branches) <> 1 THEN RAISE EXCEPTION 'SEC-02 FAIL: branch leak'; END IF;
  IF app_security.has_permission('20000000-0000-4000-8000-000000000001', 'members.suspend', '30000000-0000-4000-8000-000000000002') THEN
    RAISE EXCEPTION 'SEC-02 FAIL: branch A1 mgr has permission on A2';
  END IF;
  RAISE NOTICE 'PASS SEC-02: Branch A1 isolated from Branch A2';
END $$;

-- SEC-03: Receptionist cannot suspend members or approve requests
SET LOCAL "request.jwt.claims" = '{"sub":"10000000-0000-4000-8000-000000000004","role":"authenticated"}';
DO $$
BEGIN
  IF app_security.has_permission('20000000-0000-4000-8000-000000000001', 'members.suspend', '30000000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'SEC-03 FAIL: receptionist can suspend members';
  END IF;
  IF app_security.has_permission('20000000-0000-4000-8000-000000000001', 'approvals.approve', '30000000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'SEC-03 FAIL: receptionist can approve requests';
  END IF;
  RAISE NOTICE 'PASS SEC-03: Receptionist blocked from sensitive suspend/approve actions';
END $$;

-- SEC-04: Member cannot see employees or audit_logs
SET LOCAL "request.jwt.claims" = '{"sub":"10000000-0000-4000-8000-000000000005","role":"authenticated"}';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.employees) <> 0 THEN RAISE EXCEPTION 'SEC-04 FAIL: member saw employees'; END IF;
  IF (SELECT count(*) FROM public.audit_logs) <> 0 THEN RAISE EXCEPTION 'SEC-04 FAIL: member saw audit_logs'; END IF;
  IF (SELECT count(*) FROM public.security_events) <> 0 THEN RAISE EXCEPTION 'SEC-04 FAIL: member saw security_events'; END IF;
  RAISE NOTICE 'PASS SEC-04: Member isolated from employees, audit_logs, and security_events';
END $$;

-- SEC-05: Suspended user gets 0 rows even with org_owner role
SET LOCAL "request.jwt.claims" = '{"sub":"10000000-0000-4000-8000-000000000006","role":"authenticated"}';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.organizations) <> 0 THEN RAISE EXCEPTION 'SEC-05 FAIL: suspended saw orgs'; END IF;
  IF (SELECT count(*) FROM public.branches) <> 0 THEN RAISE EXCEPTION 'SEC-05 FAIL: suspended saw branches'; END IF;
  IF (SELECT count(*) FROM public.audit_logs) <> 0 THEN RAISE EXCEPTION 'SEC-05 FAIL: suspended saw audit'; END IF;
  RAISE NOTICE 'PASS SEC-05: Suspended owner denied on all tenant tables';
END $$;

-- SEC-06: Immediate revocation stops permission immediately
RESET ROLE;
UPDATE public.user_role_assignments SET is_active = false, revoked_at = now()
WHERE id = '60000000-0000-4000-8000-000000000003';
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated"}';
DO $$
BEGIN
  IF app_security.has_permission('20000000-0000-4000-8000-000000000001', 'members.view', '30000000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'SEC-06 FAIL: revoked role still granted access';
  END IF;
  RAISE NOTICE 'PASS SEC-06: Revoked role stopped granting access immediately';
END $$;

-- SEC-07: Anon cannot execute has_permission or read tenant tables
RESET ROLE;
DO $$
BEGIN
  IF has_function_privilege('anon', 'app_security.has_permission(uuid, text, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'SEC-07 FAIL: anon can execute has_permission';
  END IF;
  IF has_table_privilege('anon', 'public.organizations', 'SELECT') THEN
    RAISE EXCEPTION 'SEC-07 FAIL: anon can SELECT organizations';
  END IF;
  RAISE NOTICE 'PASS SEC-07: anon blocked from security functions and tenant tables';
END $$;

-- SEC-08: Self-approval blocked & audit immutability enforced
INSERT INTO public.approval_requests (id, organization_id, request_type, entity_type, requested_by, request_payload, reason)
VALUES ('80000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'test.req', 'test', '10000000-0000-4000-8000-000000000004', '{}'::jsonb, 'Check');
DO $$
BEGIN
  BEGIN
    INSERT INTO public.approval_actions (approval_request_id, action, action_by)
    VALUES ('80000000-0000-4000-8000-000000000001', 'approve', '10000000-0000-4000-8000-000000000004');
    RAISE EXCEPTION 'SEC-08 FAIL: self-approval succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS SEC-08a: Self-approval blocked by trigger';
  END;
  BEGIN
    UPDATE public.audit_logs SET action = 'hacked' WHERE id = '70000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'SEC-08 FAIL: audit UPDATE succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS SEC-08b: Audit immutability enforced';
  END;
END $$;

-- =============================================================================
-- Membership Lifecycle Security, Financial & Idempotency Assertions (SEC-09..14)
-- =============================================================================
SELECT app_security.bootstrap_org_membership_defaults('20000000-0000-4000-8000-000000000001');
SELECT app_security.bootstrap_org_membership_defaults('20000000-0000-4000-8000-000000000002');

-- Walk-in member without auth account (Q1: A)
INSERT INTO public.members (id, organization_id, registration_branch_id, member_number, first_name, last_name, primary_phone, status) VALUES
  ('50000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 'WALK-A1', 'Walkin', 'Member', '+201001112233', 'active'),
  ('50000000-0000-4000-8000-000000000020', '20000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000003', 'WALK-B1', 'Other', 'Tenant', '+201009998877', 'active');

INSERT INTO public.membership_plans (id, organization_id, plan_code, name, plan_type, status) VALUES
  ('90000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'TEST-1M', 'Test Month', 'standard', 'draft'),
  ('90000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 'TEST-1M', 'Org B Month', 'standard', 'draft');

INSERT INTO public.membership_plan_versions (
  id, organization_id, membership_plan_id, version_number, status, name_snapshot, duration_value, duration_unit
) VALUES
  ('90100000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000001', 1, 'published', 'Test Month', 1, 'months'),
  ('90100000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', '90000000-0000-4000-8000-000000000002', 1, 'published', 'Org B Month', 1, 'months');

UPDATE public.membership_plans SET current_published_version_id = '90100000-0000-4000-8000-000000000001', status = 'active' WHERE id = '90000000-0000-4000-8000-000000000001';
UPDATE public.membership_plans SET current_published_version_id = '90100000-0000-4000-8000-000000000002', status = 'active' WHERE id = '90000000-0000-4000-8000-000000000002';

INSERT INTO public.membership_subscriptions (
  id, organization_id, subscription_number, member_id, plan_id, plan_version_id, branch_id,
  start_date, original_end_date, end_date, duration_snapshot, plan_snapshot,
  original_price, discount_amount, tax_amount, final_price, currency_code,
  payment_status, status
) VALUES
  ('91000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'SUB-A1',
   '50000000-0000-4000-8000-000000000010', '90000000-0000-4000-8000-000000000001', '90100000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
   CURRENT_DATE, CURRENT_DATE + 29, CURRENT_DATE + 29, '{}'::jsonb, '{}'::jsonb,
   1000.00, 0.00, 0.00, 1000.00, 'EGP', 'pending', 'pending_payment'),
  ('91000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 'SUB-B1',
   '50000000-0000-4000-8000-000000000020', '90000000-0000-4000-8000-000000000002', '90100000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000003',
   CURRENT_DATE, CURRENT_DATE + 29, CURRENT_DATE + 29, '{}'::jsonb, '{}'::jsonb,
   1000.00, 0.00, 0.00, 1000.00, 'EGP', 'pending', 'pending_payment');

-- SEC-09: Partial payment blocked & payment-gate blocks unpaid activation
DO $$
DECLARE
  v_method_id uuid;
BEGIN
  SELECT id INTO v_method_id FROM public.payment_methods WHERE organization_id = '20000000-0000-4000-8000-000000000001' AND code = 'cash';

  BEGIN
    INSERT INTO public.payments (
      organization_id, payment_number, member_id, subscription_id, branch_id, payment_method_id,
      amount, currency_code, status, received_by, idempotency_key
    ) VALUES (
      '20000000-0000-4000-8000-000000000001', 'PAY-PARTIAL', '50000000-0000-4000-8000-000000000010',
      '91000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', v_method_id,
      500.00, 'EGP', 'pending', '10000000-0000-4000-8000-000000000001', 'idem-partial-1'
    );
    RAISE EXCEPTION 'SEC-09 FAIL: partial payment succeeded';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'PASS SEC-09a: Partial payment rejected by trigger';
  END;

  BEGIN
    UPDATE public.membership_subscriptions SET status = 'active' WHERE id = '91000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'SEC-09 FAIL: unpaid subscription activated';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'PASS SEC-09b: Unpaid activation rejected by payment-gate trigger';
  END;
END $$;

-- SEC-10: Full payment atomic activation + immutability
DO $$
DECLARE
  v_method_id uuid;
  v_pay_id uuid := '92000000-0000-4000-8000-000000000001';
  v_sub_status text;
BEGIN
  SELECT id INTO v_method_id FROM public.payment_methods WHERE organization_id = '20000000-0000-4000-8000-000000000001' AND code = 'instapay';
  INSERT INTO public.payments (
    id, organization_id, payment_number, member_id, subscription_id, branch_id, payment_method_id,
    amount, currency_code, status, received_by, idempotency_key
  ) VALUES (
    v_pay_id, '20000000-0000-4000-8000-000000000001', 'PAY-FULL-1', '50000000-0000-4000-8000-000000000010',
    '91000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', v_method_id,
    1000.00, 'EGP', 'pending', '10000000-0000-4000-8000-000000000001', 'idem-full-1'
  );

  SELECT subscription_status INTO v_sub_status
  FROM app_security.complete_payment_and_activate(
    '20000000-0000-4000-8000-000000000001', v_pay_id, '10000000-0000-4000-8000-000000000001'
  );
  IF v_sub_status <> 'active' THEN
    RAISE EXCEPTION 'SEC-10 FAIL: expected active after payment, got %', v_sub_status;
  END IF;

  BEGIN
    DELETE FROM public.payments WHERE id = v_pay_id;
    RAISE EXCEPTION 'SEC-10 FAIL: completed payment deleted';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS SEC-10a: Completed payment delete blocked';
  END;

  BEGIN
    UPDATE public.payments SET notes = 'tampered' WHERE id = v_pay_id;
    RAISE EXCEPTION 'SEC-10 FAIL: completed payment mutated';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS SEC-10b: Completed payment update blocked';
  END;
END $$;

-- SEC-11: Cross-tenant isolation on new membership tables
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.membership_subscriptions) <> 1 THEN
    RAISE EXCEPTION 'SEC-11 FAIL: subscription tenant leak';
  END IF;
  IF (SELECT count(*) FROM public.payments) <> 1 THEN
    RAISE EXCEPTION 'SEC-11 FAIL: payment tenant leak';
  END IF;
  RAISE NOTICE 'PASS SEC-11: Org A isolated from Org B across subscriptions and payments';
END $$;

-- SEC-12: Lifecycle tick idempotency (zero duplicate notifications)
RESET ROLE;
DO $$
DECLARE
  v_before int;
  v_after int;
BEGIN
  PERFORM app_security.run_membership_lifecycle_tick();
  SELECT count(*) INTO v_before FROM public.notifications WHERE organization_id = '20000000-0000-4000-8000-000000000001';
  PERFORM app_security.run_membership_lifecycle_tick();
  SELECT count(*) INTO v_after FROM public.notifications WHERE organization_id = '20000000-0000-4000-8000-000000000001';
  IF v_before <> v_after THEN
    RAISE EXCEPTION 'SEC-12 FAIL: duplicate notifications generated (% -> %)', v_before, v_after;
  END IF;
  RAISE NOTICE 'PASS SEC-12: Lifecycle tick idempotent (zero duplicate notifications)';
END $$;

-- SEC-13: guard_app_users_self_update() blocks email/status tampering under authenticated role
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';
DO $$
BEGIN
  BEGIN
    UPDATE public.app_users
    SET email = 'pwned@evil.local'
    WHERE id = '10000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'SEC-13 FAIL: authenticated modified protected email column on app_users';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS SEC-13: app_users protected identity fields blocked under authenticated';
  END;
END $$;

-- SEC-14: Direct role_permissions & roles mutation blocked for authenticated
DO $$
BEGIN
  BEGIN
    INSERT INTO public.roles (code, name, is_system, is_active)
    VALUES ('evil_role_test', 'Evil', false, true);
    RAISE EXCEPTION 'SEC-14a FAIL: authenticated inserted directly into roles';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS SEC-14a: Direct roles INSERT blocked for authenticated';
  END;

  BEGIN
    DELETE FROM public.role_permissions WHERE true;
    RAISE EXCEPTION 'SEC-14b FAIL: authenticated deleted directly from role_permissions';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS SEC-14b: Direct role_permissions DELETE blocked for authenticated';
  END;
END $$;

-- SEC-15: token_hash columns inaccessible to authenticated
DO $$
BEGIN
  BEGIN
    PERFORM token_hash FROM public.user_invitations LIMIT 1;
    RAISE EXCEPTION 'SEC-15a FAIL: authenticated read user_invitations.token_hash';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS SEC-15a: user_invitations.token_hash denied to authenticated';
  END;

  BEGIN
    PERFORM token_hash FROM public.member_credentials LIMIT 1;
    RAISE EXCEPTION 'SEC-15b FAIL: authenticated read member_credentials.token_hash';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS SEC-15b: member_credentials.token_hash denied to authenticated';
  END;
END $$;

-- SEC-16: TRUNCATE blocked on immutable audit_logs even as owner/service_role
RESET ROLE;
DO $$
BEGIN
  BEGIN
    TRUNCATE TABLE public.audit_logs CASCADE;
    RAISE EXCEPTION 'SEC-16 FAIL: audit_logs TRUNCATE succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS SEC-16: audit_logs TRUNCATE blocked by trigger';
  END;
END $$;

ROLLBACK;
