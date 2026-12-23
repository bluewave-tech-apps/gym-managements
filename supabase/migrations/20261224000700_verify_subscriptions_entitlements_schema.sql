-- =============================================================================
-- Migration 20261224000700: Verification Assertions for Subscriptions & Entitlements
-- Raises an exception if any table lacks RLS, immutability triggers, or safe grants.
-- =============================================================================

DO $$
DECLARE
  v_tbl text;
  v_rls boolean;
  v_tables text[] := ARRAY[
    'subscription_plan_snapshots',
    'subscription_entitlements',
    'subscription_entitlement_balances',
    'entitlement_usage_ledger',
    'subscription_branch_access',
    'subscription_guest_passes',
    'subscription_cancellation_requests'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_tables LOOP
    SELECT c.relrowsecurity INTO v_rls
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = v_tbl;

    IF v_rls IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'RLS not enabled on public.%', v_tbl;
    END IF;
  END LOOP;

  -- Immutability triggers present
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_sps_immutable') THEN
    RAISE EXCEPTION 'Missing trg_sps_immutable trigger';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_entitlement_usage_ledger_immutable') THEN
    RAISE EXCEPTION 'Missing trg_entitlement_usage_ledger_immutable trigger';
  END IF;

  -- No PUBLIC execute on app_security routines
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app_security'
      AND p.proname IN (
        'materialize_subscription_branch_access',
        'generate_subscription_entitlements',
        'apply_entitlement_operation',
        'apply_freeze_to_entitlements',
        'complete_payment_and_activate',
        'process_payment_refund',
        'run_membership_lifecycle_tick'
      )
      AND has_function_privilege('public', p.oid, 'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'Security failure: PUBLIC has EXECUTE on app_security routine';
  END IF;

  RAISE NOTICE 'Subscriptions & Entitlements schema verification PASSED.';
END;
$$;
