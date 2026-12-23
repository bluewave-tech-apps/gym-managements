-- =============================================================================
-- Verification Script: Subscriptions & Entitlements RLS, Immutability & Concurrency
-- Run via: docker exec -i supabase-gym-db psql -U supabase_admin -d gym -v ON_ERROR_STOP=1 < scripts/verify-subscriptions-entitlements-rls.sql
-- Uses ROLLBACK so no test rows persist.
-- =============================================================================

BEGIN;

DO $$
DECLARE
  v_org_id uuid;
  v_branch_a uuid;
  v_branch_b uuid;
  v_member_id uuid;
  v_plan_id uuid;
  v_plan_version_id uuid;
  v_benefit_guest_id uuid;
  v_egp_id uuid;
  v_sub_id uuid;
  v_pay_method_id uuid;
  v_pay_id uuid;
  v_ent_id uuid;
  v_actor_id uuid;
  v_res record;
  v_caught boolean;
  v_sub_num text := 'TST-SUB-' || substr(md5(random()::text), 1, 8);
  v_pay_num text := 'TST-PAY-' || substr(md5(random()::text), 1, 8);
  v_plan_code text := 'TST' || upper(substr(md5(random()::text), 1, 6));
  v_mem_num text := 'TMEM-' || substr(md5(random()::text), 1, 6);
  v_today date := current_date;
  v_end date := current_date + 29;
BEGIN
  SELECT id INTO v_org_id FROM public.organizations ORDER BY created_at LIMIT 1;
  SELECT id INTO v_branch_a FROM public.branches WHERE organization_id = v_org_id AND status = 'active' ORDER BY created_at LIMIT 1;
  SELECT id INTO v_branch_b FROM public.branches WHERE organization_id = v_org_id AND status = 'active' AND id <> v_branch_a ORDER BY created_at LIMIT 1;
  SELECT id INTO v_actor_id FROM public.app_users ORDER BY created_at LIMIT 1;
  SELECT id INTO v_benefit_guest_id FROM public.membership_benefit_types WHERE code = 'guest_passes' AND organization_id IS NULL;
  SELECT id INTO v_egp_id FROM public.currencies WHERE code = 'EGP';
  SELECT id INTO v_pay_method_id FROM public.payment_methods WHERE organization_id = v_org_id AND code = 'cash' LIMIT 1;

  IF v_org_id IS NULL OR v_branch_a IS NULL OR v_actor_id IS NULL OR v_pay_method_id IS NULL THEN
    RAISE NOTICE 'Skipping dynamic workflow assertions (missing seed org/branch/user/payment method).';
    RETURN;
  END IF;

  -- Create test member, plan, version, price, entitlement, branch access, subscription, snapshot
  INSERT INTO public.members (organization_id, member_number, first_name, last_name, status, registration_branch_id, created_by)
  VALUES (v_org_id, v_mem_num, 'Test', 'Subscriber', 'active', v_branch_a, v_actor_id)
  RETURNING id INTO v_member_id;

  INSERT INTO public.membership_plans (organization_id, plan_code, name, plan_type, status, created_by)
  VALUES (v_org_id, v_plan_code, 'RLS Test Plan', 'standard', 'draft', v_actor_id)
  RETURNING id INTO v_plan_id;

  INSERT INTO public.membership_plan_versions (
    organization_id, membership_plan_id, version_number, status, name_snapshot,
    duration_value, duration_unit, branch_availability_mode, created_by
  ) VALUES (
    v_org_id, v_plan_id, 1, 'draft', 'RLS Test Plan',
    30, 'days', 'selected_branches', v_actor_id
  ) RETURNING id INTO v_plan_version_id;

  INSERT INTO public.membership_plan_prices (
    organization_id, plan_version_id, currency_id, amount, min_allowed_price
  ) VALUES (v_org_id, v_plan_version_id, v_egp_id, 500.00, 400.00);

  INSERT INTO public.membership_plan_entitlements (
    organization_id, plan_version_id, benefit_type_id, is_enabled, is_unlimited, quantity, limit_type, config_value
  ) VALUES (v_org_id, v_plan_version_id, v_benefit_guest_id, true, false, 2, 'limited', '{"value": 2}'::jsonb);

  INSERT INTO public.membership_plan_branch_access (
    organization_id, plan_version_id, branch_id, access_rule, can_sell, can_access
  ) VALUES (v_org_id, v_plan_version_id, v_branch_a, 'allow', true, true);

  INSERT INTO public.membership_plan_sales_channels (organization_id, plan_version_id, channel_code, is_enabled)
  VALUES (v_org_id, v_plan_version_id, 'front_desk', true);

  UPDATE public.membership_plan_versions SET status = 'published', published_by = v_actor_id, published_at = now() WHERE id = v_plan_version_id;
  UPDATE public.membership_plans SET current_published_version_id = v_plan_version_id, status = 'active' WHERE id = v_plan_id;

  INSERT INTO public.membership_subscriptions (
    organization_id, subscription_number, subscription_type, member_id, plan_id, plan_version_id, branch_id,
    start_date, scheduled_start_date, original_end_date, end_date,
    duration_snapshot, plan_snapshot, original_price, discount_amount, tax_amount, final_price,
    currency_code, payment_status, status, created_by
  ) VALUES (
    v_org_id, v_sub_num, 'new', v_member_id, v_plan_id, v_plan_version_id, v_branch_a,
    v_today, v_today, v_end, v_end,
    '{"value":30,"unit":"days"}'::jsonb,
    jsonb_build_object('planCode', v_plan_code, 'name', 'RLS Test Plan', 'branchAvailabilityMode', 'selected_branches', 'allowedBranchIds', jsonb_build_array(v_branch_a)),
    500.00, 0.00, 0.00, 500.00, 'EGP', 'pending', 'pending_payment', v_actor_id
  ) RETURNING id INTO v_sub_id;

  INSERT INTO public.subscription_benefit_snapshots (
    organization_id, subscription_id, benefit_type_id, benefit_code, benefit_name, value_type, is_enabled, config_value
  ) VALUES (
    v_org_id, v_sub_id, v_benefit_guest_id, 'guest_passes', 'Guest Passes', 'integer', true, '{"value": 2}'::jsonb
  );

  INSERT INTO public.subscription_plan_snapshots (
    organization_id, subscription_id, plan_id, plan_name, plan_code, duration_value, duration_unit,
    currency_code, base_price, final_amount
  ) VALUES (
    v_org_id, v_sub_id, v_plan_id, 'RLS Test Plan', v_plan_code, 30, 'days', 'EGP', 500.00, 500.00
  );

  -- 1. Verify payment gate rejects unpaid activation
  v_caught := false;
  BEGIN
    UPDATE public.membership_subscriptions SET status = 'active' WHERE id = v_sub_id;
  EXCEPTION WHEN check_violation THEN
    v_caught := true;
  END;
  IF NOT v_caught THEN
    RAISE EXCEPTION 'FAIL: Payment gate allowed unpaid activation';
  END IF;

  -- 2. Verify snapshot immutability
  v_caught := false;
  BEGIN
    UPDATE public.subscription_plan_snapshots SET plan_name = 'Tampered' WHERE subscription_id = v_sub_id;
  EXCEPTION WHEN OTHERS THEN
    v_caught := true;
  END;
  IF NOT v_caught THEN
    RAISE EXCEPTION 'FAIL: subscription_plan_snapshots allowed mutation';
  END IF;

  -- 3. Complete full payment -> verify atomic activation + entitlements + branch access
  INSERT INTO public.payments (
    organization_id, payment_number, member_id, subscription_id, branch_id, payment_method_id,
    amount, currency_code, status, received_by, idempotency_key
  ) VALUES (
    v_org_id, v_pay_num, v_member_id, v_sub_id, v_branch_a, v_pay_method_id,
    500.00, 'EGP', 'pending', v_actor_id, 'verify-pay-' || v_sub_id::text
  ) RETURNING id INTO v_pay_id;

  SELECT * INTO v_res FROM app_security.complete_payment_and_activate(v_org_id, v_pay_id, v_actor_id);
  IF v_res.subscription_status <> 'active' THEN
    RAISE EXCEPTION 'FAIL: Expected active after payment, got %', v_res.subscription_status;
  END IF;

  SELECT id INTO v_ent_id FROM public.subscription_entitlements WHERE subscription_id = v_sub_id AND entitlement_code_snapshot = 'guest_passes';
  IF v_ent_id IS NULL THEN
    RAISE EXCEPTION 'FAIL: Entitlement guest_passes was not generated on activation';
  END IF;

  -- 4. Verify materialized branch access (branch_a allowed, branch_b denied)
  IF NOT EXISTS (SELECT 1 FROM public.subscription_branch_access WHERE subscription_id = v_sub_id AND branch_id = v_branch_a AND access_type = 'allowed') THEN
    RAISE EXCEPTION 'FAIL: Branch A should be allowed';
  END IF;
  IF v_branch_b IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.subscription_branch_access WHERE subscription_id = v_sub_id AND branch_id = v_branch_b AND access_type = 'denied') THEN
    RAISE EXCEPTION 'FAIL: Branch B should be materialized as denied';
  END IF;

  -- 5. Verify reserve -> consume, overdraft protection & idempotency
  SELECT * INTO v_res FROM app_security.apply_entitlement_operation(
    v_org_id, v_ent_id, v_branch_a, 'reserve', 2, 'guest_pass', 'test', v_sub_id, 'idem-reserve-1', v_today, v_actor_id
  );
  IF v_res.available_after <> 0 THEN
    RAISE EXCEPTION 'FAIL: Expected available_after=0 after reserve, got %', v_res.available_after;
  END IF;

  SELECT * INTO v_res FROM app_security.apply_entitlement_operation(
    v_org_id, v_ent_id, v_branch_a, 'consume', 2, 'guest_pass', 'test', v_sub_id, 'idem-consume-1', v_today, v_actor_id
  );
  IF v_res.available_after <> 0 THEN
    RAISE EXCEPTION 'FAIL: Expected available_after=0 after consume, got %', v_res.available_after;
  END IF;

  -- Replay same idempotency key must return replayed = true
  SELECT * INTO v_res FROM app_security.apply_entitlement_operation(
    v_org_id, v_ent_id, v_branch_a, 'consume', 2, 'guest_pass', 'test', v_sub_id, 'idem-consume-1', v_today, v_actor_id
  );
  IF NOT v_res.replayed THEN
    RAISE EXCEPTION 'FAIL: Expected replayed=true on duplicate idempotency key';
  END IF;

  -- Attempting 3rd unit must fail overdraft check
  v_caught := false;
  BEGIN
    PERFORM app_security.apply_entitlement_operation(
      v_org_id, v_ent_id, v_branch_a, 'consume', 1, 'guest_pass', 'test', v_sub_id, 'idem-consume-over', v_today, v_actor_id
    );
  EXCEPTION WHEN check_violation THEN
    v_caught := true;
  END;
  IF NOT v_caught THEN
    RAISE EXCEPTION 'FAIL: Overdraft consumption was not rejected';
  END IF;

  -- 6. Verify ledger immutability
  v_caught := false;
  BEGIN
    DELETE FROM public.entitlement_usage_ledger WHERE subscription_id = v_sub_id;
  EXCEPTION WHEN OTHERS THEN
    v_caught := true;
  END;
  IF NOT v_caught THEN
    RAISE EXCEPTION 'FAIL: entitlement_usage_ledger allowed DELETE';
  END IF;

  RAISE NOTICE 'ALL DYNAMIC VERIFICATION CHECKS PASSED (rolling back test fixtures).';
END;
$$;

ROLLBACK;
