-- =============================================================================
-- Offline Sync RLS Verification Suite (Rolled Back Cleanly)
-- Covers the 5 sync tables added in 20261230000100 / 20261230000200:
--   - public.sync_devices
--   - public.sync_operations
--   - public.sync_conflicts
--   - public.sync_cursors
--   - public.offline_payment_intents
-- Usage: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/verify-offline-sync-rls.sql
-- =============================================================================

BEGIN;

-- Confirm RLS is enabled on all 5 sync tables
DO $$
DECLARE
  v_missing text[];
BEGIN
  SELECT array_agg(c.relname ORDER BY c.relname)
  INTO v_missing
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname IN (
      'sync_devices',
      'sync_operations',
      'sync_conflicts',
      'sync_cursors',
      'offline_payment_intents'
    )
    AND NOT c.relrowsecurity;

  IF v_missing IS NOT NULL AND array_length(v_missing, 1) > 0 THEN
    RAISE EXCEPTION 'SYNC-RLS-01 FAIL: RLS disabled on %', v_missing;
  END IF;
  RAISE NOTICE 'PASS SYNC-RLS-01: RLS enabled on all 5 offline sync tables';
END $$;

-- Confirm anon has zero privileges on sync tables
DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM information_schema.role_table_grants
  WHERE grantee = 'anon'
    AND table_schema = 'public'
    AND table_name IN (
      'sync_devices',
      'sync_operations',
      'sync_conflicts',
      'sync_cursors',
      'offline_payment_intents'
    );

  IF v_count > 0 THEN
    RAISE EXCEPTION 'SYNC-RLS-02 FAIL: anon holds % grants on sync tables', v_count;
  END IF;
  RAISE NOTICE 'PASS SYNC-RLS-02: anon has zero grants on sync tables';
END $$;

-- Seed two isolated orgs & users for cross-tenant verification
INSERT INTO auth.users (id, email)
VALUES
  ('91000000-0000-4000-8000-0000000000a1', 'sync-a@test.local'),
  ('91000000-0000-4000-8000-0000000000b1', 'sync-b@test.local')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.app_users (id, email, full_name, status)
VALUES
  ('91000000-0000-4000-8000-0000000000a1', 'sync-a@test.local', 'Sync User A', 'active'),
  ('91000000-0000-4000-8000-0000000000b1', 'sync-b@test.local', 'Sync User B', 'active')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.organizations (id, name, slug, status)
VALUES
  ('92000000-0000-4000-8000-0000000000a1', 'Sync Org A', 'sync-org-a-test', 'active'),
  ('92000000-0000-4000-8000-0000000000b1', 'Sync Org B', 'sync-org-b-test', 'active')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.organization_memberships (organization_id, user_id, membership_type, status)
VALUES
  ('92000000-0000-4000-8000-0000000000a1', '91000000-0000-4000-8000-0000000000a1', 'employee', 'active'),
  ('92000000-0000-4000-8000-0000000000b1', '91000000-0000-4000-8000-0000000000b1', 'employee', 'active')
ON CONFLICT DO NOTHING;

INSERT INTO public.branches (id, organization_id, branch_code, name, status)
VALUES
  ('93000000-0000-4000-8000-0000000000a1', '92000000-0000-4000-8000-0000000000a1', 'SA1', 'Sync Branch A', 'active'),
  ('93000000-0000-4000-8000-0000000000b1', '92000000-0000-4000-8000-0000000000b1', 'SB1', 'Sync Branch B', 'active')
ON CONFLICT DO NOTHING;

INSERT INTO public.sync_devices (id, organization_id, branch_id, user_id, device_fingerprint, device_label, platform)
VALUES
  ('94000000-0000-4000-8000-0000000000a1', '92000000-0000-4000-8000-0000000000a1', '93000000-0000-4000-8000-0000000000a1', '91000000-0000-4000-8000-0000000000a1', 'fp-a-1', 'Tablet A', 'web'),
  ('94000000-0000-4000-8000-0000000000b1', '92000000-0000-4000-8000-0000000000b1', '93000000-0000-4000-8000-0000000000b1', '91000000-0000-4000-8000-0000000000b1', 'fp-b-1', 'Tablet B', 'web');

INSERT INTO public.sync_operations (
  organization_id, branch_id, user_id, device_id, client_op_id, idempotency_key,
  entity_type, entity_id, operation_type, schema_version, client_captured_at, status, payload_hash
) VALUES
  ('92000000-0000-4000-8000-0000000000a1', '93000000-0000-4000-8000-0000000000a1', '91000000-0000-4000-8000-0000000000a1', '94000000-0000-4000-8000-0000000000a1', '95000000-0000-4000-8000-0000000000a1', 'idem-sync-a-1', 'member', 'm-a-1', 'CREATE', 1, now(), 'SYNCED', 'hash-a'),
  ('92000000-0000-4000-8000-0000000000b1', '93000000-0000-4000-8000-0000000000b1', '91000000-0000-4000-8000-0000000000b1', '94000000-0000-4000-8000-0000000000b1', '95000000-0000-4000-8000-0000000000b1', 'idem-sync-b-1', 'member', 'm-b-1', 'CREATE', 1, now(), 'SYNCED', 'hash-b');

INSERT INTO public.offline_payment_intents (
  organization_id, branch_id, user_id, device_id, client_intent_id, idempotency_key,
  payment_method, amount_cents, currency, client_captured_at, status
) VALUES
  ('92000000-0000-4000-8000-0000000000a1', '93000000-0000-4000-8000-0000000000a1', '91000000-0000-4000-8000-0000000000a1', '94000000-0000-4000-8000-0000000000a1', '96000000-0000-4000-8000-0000000000a1', 'pi-a-1', 'cash', 50000, 'EGP', now(), 'AWAITING_VERIFICATION'),
  ('92000000-0000-4000-8000-0000000000b1', '93000000-0000-4000-8000-0000000000b1', '91000000-0000-4000-8000-0000000000b1', '94000000-0000-4000-8000-0000000000b1', '96000000-0000-4000-8000-0000000000b1', 'pi-b-1', 'cash', 60000, 'EGP', now(), 'AWAITING_VERIFICATION');

-- Verify User A cannot read Org B rows
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"91000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.sync_devices WHERE organization_id = '92000000-0000-4000-8000-0000000000b1') <> 0 THEN
    RAISE EXCEPTION 'SYNC-RLS-03 FAIL: cross-org sync_devices leak';
  END IF;
  IF (SELECT count(*) FROM public.sync_operations WHERE organization_id = '92000000-0000-4000-8000-0000000000b1') <> 0 THEN
    RAISE EXCEPTION 'SYNC-RLS-03 FAIL: cross-org sync_operations leak';
  END IF;
  IF (SELECT count(*) FROM public.offline_payment_intents WHERE organization_id = '92000000-0000-4000-8000-0000000000b1') <> 0 THEN
    RAISE EXCEPTION 'SYNC-RLS-03 FAIL: cross-org offline_payment_intents leak';
  END IF;
  RAISE NOTICE 'PASS SYNC-RLS-03: Org A isolated from Org B across sync tables';
END $$;

-- Verify direct INSERT/DELETE blocked for authenticated on sync_operations
DO $$
BEGIN
  BEGIN
    DELETE FROM public.sync_operations WHERE organization_id = '92000000-0000-4000-8000-0000000000a1';
    RAISE EXCEPTION 'SYNC-RLS-04 FAIL: authenticated deleted sync_operations';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS SYNC-RLS-04: authenticated cannot delete sync_operations';
  END;
END $$;

-- Verify invalid lowercase currency rejected on offline_payment_intents
RESET ROLE;
DO $$
BEGIN
  BEGIN
    INSERT INTO public.offline_payment_intents (
      organization_id, branch_id, user_id, device_id, client_intent_id, idempotency_key,
      payment_method, amount_cents, currency, client_captured_at, status
    ) VALUES (
      '92000000-0000-4000-8000-0000000000a1', '93000000-0000-4000-8000-0000000000a1',
      '91000000-0000-4000-8000-0000000000a1', '94000000-0000-4000-8000-0000000000a1',
      '96000000-0000-4000-8000-0000000000c1', 'pi-bad-curr', 'cash', 1000, 'egp', now(), 'AWAITING_VERIFICATION'
    );
    RAISE EXCEPTION 'SYNC-RLS-05 FAIL: lowercase currency accepted';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'PASS SYNC-RLS-05: invalid lowercase currency rejected';
  END;
END $$;

ROLLBACK;
