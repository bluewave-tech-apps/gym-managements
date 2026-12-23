-- =============================================================================
-- Plan Builder & Multi-Tenant Security Verification Suite (ROLLED BACK CLEANLY)
-- Covers: Core catalogs, RBAC overrides, plan versioning immutability, pricing
--         overlap exclusion, policies, approval workflow & setting toggle,
--         branch access evaluator, audit immutability, cross-org isolation,
--         and anonymous denial.
-- =============================================================================

\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE
  v_egp_id uuid;
  v_usd_id uuid;
  v_ct_ind uuid;
  v_ct_stu uuid;
  v_bt_pt uuid;
  v_bt_gym uuid;

  v_org_a uuid;
  v_org_b uuid;
  v_branch_a1 uuid;
  v_branch_a2 uuid;
  v_branch_b1 uuid;

  v_user_a1 uuid;
  v_user_a2 uuid;
  v_user_b1 uuid;
  v_role_owner uuid;
  v_role_recep uuid;

  v_plan_a uuid;
  v_ver_a1 uuid;
  v_ver_a2 uuid;
  v_plan_b uuid;
  v_ver_b1 uuid;
  v_req_id uuid;
  v_pub_id uuid;
  v_failed boolean;
  v_cnt integer;
BEGIN
  -- 0. Fetch seeded catalogs
  SELECT id INTO v_egp_id FROM public.currencies WHERE code = 'EGP';
  SELECT id INTO v_usd_id FROM public.currencies WHERE code = 'USD';
  SELECT id INTO v_ct_ind FROM public.customer_types WHERE organization_id IS NULL AND code = 'individual';
  SELECT id INTO v_ct_stu FROM public.customer_types WHERE organization_id IS NULL AND code = 'student';
  SELECT id INTO v_bt_pt FROM public.membership_benefit_types WHERE organization_id IS NULL AND code = 'personal_training_sessions';
  SELECT id INTO v_bt_gym FROM public.membership_benefit_types WHERE organization_id IS NULL AND code = 'training_access';
  SELECT id INTO v_role_owner FROM public.roles WHERE is_system = true AND code = 'org_owner';
  SELECT id INTO v_role_recep FROM public.roles WHERE is_system = true AND code = 'receptionist';

  ASSERT v_egp_id IS NOT NULL, 'EGP currency must be seeded';
  ASSERT v_ct_ind IS NOT NULL AND v_ct_stu IS NOT NULL, 'System customer types must be seeded';
  ASSERT v_bt_pt IS NOT NULL, 'personal_training_sessions benefit type must exist';

  -- Check granular permissions count >= 24
  SELECT count(*) INTO v_cnt FROM public.permissions WHERE code LIKE 'membership_plans.%';
  ASSERT v_cnt >= 24, format('Expected >= 24 membership_plans.* permissions, found %s', v_cnt);

  -- 1. Create isolated test orgs A and B
  INSERT INTO public.organizations (name, slug, currency_code, timezone, status)
  VALUES ('Test Gym A', 'test-gym-a-' || substr(gen_random_uuid()::text, 1, 8), 'EGP', 'Africa/Cairo', 'active')
  RETURNING id INTO v_org_a;

  INSERT INTO public.organizations (name, slug, currency_code, timezone, status)
  VALUES ('Test Gym B', 'test-gym-b-' || substr(gen_random_uuid()::text, 1, 8), 'EGP', 'Africa/Cairo', 'active')
  RETURNING id INTO v_org_b;

  INSERT INTO public.membership_settings (organization_id, require_membership_plan_approval, multi_branch_access_mode)
  VALUES (v_org_a, false, 'all_branches'), (v_org_b, false, 'all_branches')
  ON CONFLICT (organization_id) DO UPDATE
    SET require_membership_plan_approval = false, multi_branch_access_mode = 'all_branches';

  INSERT INTO public.branches (organization_id, branch_code, name, timezone, status, is_main_branch)
  VALUES (v_org_a, 'A-MAIN', 'Gym A Main', 'Africa/Cairo', 'active', true)
  RETURNING id INTO v_branch_a1;

  INSERT INTO public.branches (organization_id, branch_code, name, timezone, status, is_main_branch)
  VALUES (v_org_a, 'A-WEST', 'Gym A West', 'Africa/Cairo', 'active', false)
  RETURNING id INTO v_branch_a2;

  INSERT INTO public.branches (organization_id, branch_code, name, timezone, status, is_main_branch)
  VALUES (v_org_b, 'B-MAIN', 'Gym B Main', 'Africa/Cairo', 'active', true)
  RETURNING id INTO v_branch_b1;

  -- TEST 1: Duplicate main branch rejected
  v_failed := false;
  BEGIN
    INSERT INTO public.branches (organization_id, branch_code, name, timezone, status, is_main_branch)
    VALUES (v_org_a, 'A-DUP', 'Gym A Dup Main', 'Africa/Cairo', 'active', true);
  EXCEPTION WHEN unique_violation THEN v_failed := true;
  END;
  ASSERT v_failed, 'TEST 1 FAILED: Duplicate active main branch must be rejected';

  -- Create test auth users + app_users
  v_user_a1 := gen_random_uuid();
  v_user_a2 := gen_random_uuid();
  v_user_b1 := gen_random_uuid();

  INSERT INTO auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  VALUES
    (v_user_a1, 'authenticated', 'authenticated', 'a1-' || v_user_a1 || '@example.test', '{}', '{}', now(), now()),
    (v_user_a2, 'authenticated', 'authenticated', 'a2-' || v_user_a2 || '@example.test', '{}', '{}', now(), now()),
    (v_user_b1, 'authenticated', 'authenticated', 'b1-' || v_user_b1 || '@example.test', '{}', '{}', now(), now());

  INSERT INTO public.app_users (id, email, full_name, status)
  VALUES
    (v_user_a1, 'a1-' || v_user_a1 || '@example.test', 'User A1', 'active'),
    (v_user_a2, 'a2-' || v_user_a2 || '@example.test', 'User A2', 'active'),
    (v_user_b1, 'b1-' || v_user_b1 || '@example.test', 'User B1', 'active')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.organization_memberships (organization_id, user_id, membership_type, status)
  VALUES (v_org_a, v_user_a1, 'employee', 'active'),
         (v_org_a, v_user_a2, 'employee', 'active'),
         (v_org_b, v_user_b1, 'employee', 'active');

  -- TEST 2: RBAC multiple roles + DENY override beats role grant
  INSERT INTO public.user_role_assignments (organization_id, user_id, role_id, scope_type)
  VALUES (v_org_a, v_user_a1, v_role_owner, 'organization'),
         (v_org_a, v_user_a1, v_role_recep, 'organization'),
         (v_org_a, v_user_a2, v_role_owner, 'organization'),
         (v_org_b, v_user_b1, v_role_owner, 'organization');

  ASSERT app_security.has_permission_for_user(v_user_a1, v_org_a, 'membership_plans.publish', NULL) = true,
    'TEST 2a FAILED: org_owner must have membership_plans.publish';

  INSERT INTO public.user_permission_overrides (organization_id, user_id, permission_id, effect, scope_type, reason, granted_by)
  SELECT v_org_a, v_user_a1, id, 'deny', 'organization', 'Test deny precedence', v_user_a2
  FROM public.permissions WHERE code = 'membership_plans.publish';

  ASSERT app_security.has_permission_for_user(v_user_a1, v_org_a, 'membership_plans.publish', NULL) = false,
    'TEST 2b FAILED: DENY override must beat role grant';

  -- TEST 3: Create plan A + draft v1 + price + entitlements + policies
  INSERT INTO public.membership_plans (organization_id, plan_code, name, plan_type, status, created_by)
  VALUES (v_org_a, 'GOLD-M', 'Gold Monthly', 'standard', 'draft', v_user_a1)
  RETURNING id INTO v_plan_a;

  INSERT INTO public.membership_plan_versions (
    organization_id, membership_plan_id, version_number, status,
    name_snapshot, duration_value, duration_unit,
    branch_availability_mode, customer_eligibility_mode, class_consumption_mode, created_by
  ) VALUES (
    v_org_a, v_plan_a, 1, 'draft',
    'Gold Monthly', 1, 'months',
    'all_branches', 'selected', 'both', v_user_a1
  ) RETURNING id INTO v_ver_a1;

  -- Active price
  INSERT INTO public.membership_plan_prices (
    organization_id, plan_version_id, currency_id, amount, min_allowed_price,
    valid_from, valid_until
  ) VALUES (
    v_org_a, v_ver_a1, v_egp_id, 1000.00, 800.00,
    '2026-01-01T00:00:00Z', '2026-06-30T00:00:00Z'
  );

  -- TEST 4: Overlapping active price rejected (btree_gist)
  v_failed := false;
  BEGIN
    INSERT INTO public.membership_plan_prices (
      organization_id, plan_version_id, currency_id, amount, min_allowed_price,
      valid_from, valid_until
    ) VALUES (
      v_org_a, v_ver_a1, v_egp_id, 1100.00, 800.00,
      '2026-06-01T00:00:00Z', '2026-12-31T00:00:00Z'
    );
  EXCEPTION WHEN exclusion_violation THEN v_failed := true;
  END;
  ASSERT v_failed, 'TEST 4a FAILED: Overlapping active price must be rejected';

  -- Non-overlapping sequential price allowed
  INSERT INTO public.membership_plan_prices (
    organization_id, plan_version_id, currency_id, amount, min_allowed_price,
    valid_from, valid_until
  ) VALUES (
    v_org_a, v_ver_a1, v_egp_id, 1200.00, 900.00,
    '2026-06-30T00:00:00Z', NULL
  );

  -- Negative price rejected
  v_failed := false;
  BEGIN
    INSERT INTO public.membership_plan_prices (
      organization_id, plan_version_id, currency_id, amount, min_allowed_price
    ) VALUES (v_org_a, v_ver_a1, v_usd_id, -10.00, 0.00);
  EXCEPTION WHEN check_violation THEN v_failed := true;
  END;
  ASSERT v_failed, 'TEST 4b FAILED: Negative price must be rejected';

  -- Entitlements (limited + unlimited)
  INSERT INTO public.membership_plan_entitlements (
    organization_id, plan_version_id, benefit_type_id, is_unlimited, quantity, limit_type
  ) VALUES
    (v_org_a, v_ver_a1, v_bt_pt, false, 8, 'limited'),
    (v_org_a, v_ver_a1, v_bt_gym, true, NULL, 'unlimited');

  -- Policies
  INSERT INTO public.membership_plan_freeze_policies (
    organization_id, plan_version_id, is_enabled, max_freeze_count,
    max_freeze_days, min_freeze_days, max_single_freeze_days, requires_approval
  ) VALUES (v_org_a, v_ver_a1, true, 2, 30, 5, 15, true);

  INSERT INTO public.membership_plan_guest_pass_policies (
    organization_id, plan_version_id, is_enabled, is_unlimited, quantity, reset_policy
  ) VALUES (v_org_a, v_ver_a1, true, false, 2, 'monthly');

  INSERT INTO public.membership_plan_class_policies (
    organization_id, plan_version_id, is_enabled, consumption_mode, max_bookings_per_day
  ) VALUES (v_org_a, v_ver_a1, true, 'both', 2);

  -- Exclude branch A2 explicitly
  INSERT INTO public.membership_plan_branch_access (
    organization_id, plan_version_id, branch_id, access_rule, can_sell, can_access
  ) VALUES (v_org_a, v_ver_a1, v_branch_a2, 'exclude', false, false);

  INSERT INTO public.membership_plan_sales_channels (organization_id, plan_version_id, channel_code, is_enabled)
  VALUES (v_org_a, v_ver_a1, 'front_desk', true);

  -- TEST 5: customer_eligibility_mode='selected' with 0 customer types blocks publish
  v_failed := false;
  BEGIN
    PERFORM app_security.publish_plan_version(v_org_a, v_ver_a1, v_user_a1, 'Should fail');
  EXCEPTION WHEN invalid_parameter_value THEN v_failed := true;
  END;
  ASSERT v_failed, 'TEST 5 FAILED: Publishing with selected eligibility and no customer types must fail';

  INSERT INTO public.membership_plan_customer_types (organization_id, plan_version_id, customer_type_id)
  VALUES (v_org_a, v_ver_a1, v_ct_ind);

  -- TEST 6: Direct publish succeeds when require_membership_plan_approval = false
  v_pub_id := app_security.publish_plan_version(v_org_a, v_ver_a1, v_user_a1, 'Initial publish');
  ASSERT v_pub_id IS NOT NULL, 'TEST 6 FAILED: Publish must return publication id';

  -- Branch access evaluator respects exclude rule
  ASSERT app_security.evaluate_plan_branch_access(v_org_a, v_ver_a1, v_branch_a1, v_branch_a1) = true,
    'Branch A1 must be accessible';
  ASSERT app_security.evaluate_plan_branch_access(v_org_a, v_ver_a1, v_branch_a2, v_branch_a1) = false,
    'Branch A2 must be excluded';

  -- TEST 7: Published version and child rows are immutable
  v_failed := false;
  BEGIN
    UPDATE public.membership_plan_versions SET name_snapshot = 'Hacked' WHERE id = v_ver_a1;
  EXCEPTION WHEN insufficient_privilege THEN v_failed := true;
  END;
  ASSERT v_failed, 'TEST 7a FAILED: Published version must reject commercial updates';

  v_failed := false;
  BEGIN
    UPDATE public.membership_plan_prices SET amount = 9999 WHERE plan_version_id = v_ver_a1;
  EXCEPTION WHEN insufficient_privilege THEN v_failed := true;
  END;
  ASSERT v_failed, 'TEST 7b FAILED: Published version prices must be immutable';

  -- TEST 8: Clone v2 draft, enable approval, test maker-checker & setting toggle invariance
  v_ver_a2 := app_security.create_plan_draft_version(v_org_a, v_plan_a, v_ver_a1, v_user_a1, 'Price bump');
  UPDATE public.membership_settings SET require_membership_plan_approval = true WHERE organization_id = v_org_a;

  -- Direct publish blocked when approval required
  v_failed := false;
  BEGIN
    PERFORM app_security.publish_plan_version(v_org_a, v_ver_a2, v_user_a1, 'Bypass attempt');
  EXCEPTION WHEN insufficient_privilege THEN v_failed := true;
  END;
  ASSERT v_failed, 'TEST 8a FAILED: Direct publish must fail when approval is required';

  v_req_id := app_security.submit_plan_version_for_approval(v_org_a, v_ver_a2, v_user_a1, 'Please review');

  -- Self-approval blocked
  v_failed := false;
  BEGIN
    PERFORM app_security.decide_plan_approval_request(v_org_a, v_req_id, 'approved', v_user_a1, 'Self approve');
  EXCEPTION WHEN insufficient_privilege THEN v_failed := true;
  END;
  ASSERT v_failed, 'TEST 8b FAILED: Self-approval must be blocked';

  -- Turning approval OFF does NOT allow bypassing an existing pending request
  UPDATE public.membership_settings SET require_membership_plan_approval = false WHERE organization_id = v_org_a;
  v_failed := false;
  BEGIN
    PERFORM app_security.publish_plan_version(v_org_a, v_ver_a2, v_user_a2, 'Try bypass pending');
  EXCEPTION WHEN insufficient_privilege THEN v_failed := true;
  END;
  ASSERT v_failed, 'TEST 8c FAILED: Pending approval request must not be bypassed by setting toggle';

  -- Second user approves, then publishes (superseding v1)
  PERFORM app_security.decide_plan_approval_request(v_org_a, v_req_id, 'approved', v_user_a2, 'Looks good');
  PERFORM app_security.publish_plan_version(v_org_a, v_ver_a2, v_user_a2, 'Release v2');

  ASSERT (SELECT status FROM public.membership_plan_versions WHERE id = v_ver_a1) = 'superseded',
    'TEST 8d FAILED: v1 must transition to superseded';
  ASSERT (SELECT current_published_version_id FROM public.membership_plans WHERE id = v_plan_a) = v_ver_a2,
    'TEST 8e FAILED: current_published_version_id must point to v2';

  -- TEST 9: Immutable audit & publication logs reject UPDATE/DELETE
  v_failed := false;
  BEGIN
    DELETE FROM public.membership_plan_audit_logs WHERE membership_plan_id = v_plan_a;
  EXCEPTION WHEN insufficient_privilege THEN v_failed := true;
  END;
  ASSERT v_failed, 'TEST 9a FAILED: membership_plan_audit_logs must reject DELETE';

  v_failed := false;
  BEGIN
    DELETE FROM public.membership_plan_publications WHERE membership_plan_id = v_plan_a;
  EXCEPTION WHEN insufficient_privilege THEN v_failed := true;
  END;
  ASSERT v_failed, 'TEST 9b FAILED: membership_plan_publications must reject DELETE';

  -- TEST 10: Cross-org FK rejection
  v_failed := false;
  BEGIN
    INSERT INTO public.membership_plan_branch_access (organization_id, plan_version_id, branch_id, access_rule)
    VALUES (v_org_a, v_ver_a2, v_branch_b1, 'allow');
  EXCEPTION WHEN foreign_key_violation OR insufficient_privilege THEN v_failed := true;
  END;
  ASSERT v_failed, 'TEST 10 FAILED: Cross-org branch reference must be rejected';

  -- Create Gym B plan for RLS isolation test
  INSERT INTO public.membership_plans (organization_id, plan_code, name, plan_type, status, created_by)
  VALUES (v_org_b, 'GYMB-1', 'Gym B Plan', 'standard', 'draft', v_user_b1)
  RETURNING id INTO v_plan_b;

  INSERT INTO public.membership_plan_versions (
    organization_id, membership_plan_id, version_number, status,
    name_snapshot, duration_value, duration_unit, created_by
  ) VALUES (v_org_b, v_plan_b, 1, 'draft', 'Gym B Plan', 1, 'months', v_user_b1)
  RETURNING id INTO v_ver_b1;

  -- TEST 11: RLS tenant isolation (User A2 cannot see Gym B plans or versions)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user_a2::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  SELECT count(*) INTO v_cnt FROM public.membership_plan_versions WHERE id = v_ver_b1;
  ASSERT v_cnt = 0, 'TEST 11a FAILED: Gym A user must not see Gym B plan versions';

  SELECT count(*) INTO v_cnt FROM public.membership_plan_versions WHERE id = v_ver_a2;
  ASSERT v_cnt = 1, 'TEST 11b FAILED: Gym A user must see own plan version';

  -- TEST 12: Anonymous role denied
  RESET ROLE;
  SET LOCAL ROLE anon;
  v_failed := false;
  BEGIN
    PERFORM 1 FROM public.membership_plan_versions LIMIT 1;
  EXCEPTION WHEN insufficient_privilege THEN v_failed := true;
  END;
  ASSERT v_failed, 'TEST 12 FAILED: anon must be denied SELECT on membership_plan_versions';

  RESET ROLE;
  RAISE NOTICE 'ALL 12 PLAN BUILDER VERIFICATION ASSERTIONS PASSED SUCCESSFULLY!';
END;
$$;

ROLLBACK;
