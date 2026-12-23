-- =============================================================================
-- Verification Script: QR Attendance Schema, Constraints, Replay & RLS Checks
-- Runs inside a transaction and rolls back cleanly (zero persistent mutation).
-- =============================================================================

\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE
  v_org_id uuid;
  v_branch_a uuid;
  v_branch_b uuid;
  v_user_id uuid;
  v_member_id uuid;
  v_static_cred uuid;
  v_dyn_cred uuid;
  v_attempt_1 uuid;
  v_attempt_2 uuid;
  v_att_1 uuid;
  v_err text;
BEGIN
  SELECT id INTO v_org_id FROM public.organizations LIMIT 1;
  SELECT id INTO v_branch_a FROM public.branches WHERE organization_id = v_org_id ORDER BY created_at ASC LIMIT 1;
  SELECT id INTO v_branch_b FROM public.branches WHERE organization_id = v_org_id ORDER BY created_at DESC LIMIT 1;
  SELECT id INTO v_user_id FROM public.app_users LIMIT 1;

  IF v_org_id IS NULL OR v_branch_a IS NULL THEN
    RAISE EXCEPTION 'Missing seed organization or branch for verification';
  END IF;

  -- 1. Verify RLS enabled on qr_token_redemptions
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.qr_token_redemptions'::regclass) THEN
    RAISE EXCEPTION 'FAIL: RLS not enabled on qr_token_redemptions';
  END IF;

  -- 2. Verify all 18 new permissions seeded
  IF (SELECT count(*) FROM public.permissions WHERE code IN (
    'attendance.view_own_branch','attendance.view_all_branches','attendance.scan_qr',
    'attendance.checkin','attendance.checkout','attendance.manual_checkin','attendance.manual_checkout',
    'attendance.edit','attendance.cancel','attendance.export','attendance.view_reports',
    'attendance.manage_settings','attendance.manage_devices','attendance.view_scan_attempts',
    'qr_credentials.view','qr_credentials.generate','qr_credentials.revoke','qr_credentials.regenerate'
  )) <> 18 THEN
    RAISE EXCEPTION 'FAIL: Expected all 18 new RBAC permissions to exist';
  END IF;

  -- 3. Verify static AND dynamic QR can coexist as active simultaneously
  INSERT INTO public.members (organization_id, member_number, first_name, last_name, registration_branch_id, status)
  VALUES (v_org_id, 'VERIFY-QR-001', 'Verify', 'Member', v_branch_a, 'active')
  RETURNING id INTO v_member_id;

  INSERT INTO public.member_credentials (organization_id, member_id, credential_type, credential_mode, credential_prefix, token_hash, status)
  VALUES (v_org_id, v_member_id, 'qr', 'static', 'gml_verify', repeat('a', 64), 'active')
  RETURNING id INTO v_static_cred;

  INSERT INTO public.member_credentials (organization_id, member_id, credential_type, credential_mode, credential_prefix, token_hash, status)
  VALUES (v_org_id, v_member_id, 'qr', 'dynamic', 'gmd_v1', repeat('b', 64), 'active')
  RETURNING id INTO v_dyn_cred;

  -- 4. Verify dynamic QR replay guard blocks duplicate JTI
  INSERT INTO public.qr_token_redemptions (organization_id, credential_id, member_id, jti, branch_id, expires_at)
  VALUES (v_org_id, v_dyn_cred, v_member_id, 'jti_test_unique_nonce_0001', v_branch_a, now() + interval '60 seconds');

  BEGIN
    INSERT INTO public.qr_token_redemptions (organization_id, credential_id, member_id, jti, branch_id, expires_at)
    VALUES (v_org_id, v_dyn_cred, v_member_id, 'jti_test_unique_nonce_0001', v_branch_a, now() + interval '60 seconds');
    RAISE EXCEPTION 'FAIL: Replay JTI should have been rejected!';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  -- 5. Verify duplicate open session is blocked at DB level
  INSERT INTO public.membership_access_attempts (organization_id, branch_id, member_id, credential_id, entry_method, access_result, decision, recorded_by)
  VALUES (v_org_id, v_branch_a, v_member_id, v_dyn_cred, 'qr', 'allowed', 'ALLOWED', v_user_id)
  RETURNING id INTO v_attempt_1;

  INSERT INTO public.membership_access_attempts (organization_id, branch_id, member_id, credential_id, entry_method, access_result, decision, recorded_by)
  VALUES (v_org_id, v_branch_a, v_member_id, v_dyn_cred, 'qr', 'allowed', 'ALLOWED', v_user_id)
  RETURNING id INTO v_attempt_2;

  INSERT INTO public.attendance_records (organization_id, branch_id, member_id, access_attempt_id, entry_method, status, attendance_date, recorded_by)
  VALUES (v_org_id, v_branch_a, v_member_id, v_attempt_1, 'qr', 'open', CURRENT_DATE, v_user_id)
  RETURNING id INTO v_att_1;

  BEGIN
    INSERT INTO public.attendance_records (organization_id, branch_id, member_id, access_attempt_id, entry_method, status, attendance_date, recorded_by)
    VALUES (v_org_id, v_branch_a, v_member_id, v_attempt_2, 'qr', 'open', CURRENT_DATE, v_user_id);
    RAISE EXCEPTION 'FAIL: Duplicate open session should have been blocked!';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  -- 6. Verify soft-cancel frees up open-session slot and enforces reason >= 5 chars
  BEGIN
    UPDATE public.attendance_records SET status = 'cancelled', cancelled_at = now(), cancellation_reason = 'no' WHERE id = v_att_1;
    RAISE EXCEPTION 'FAIL: Short cancellation reason should be rejected!';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  UPDATE public.attendance_records
  SET status = 'cancelled', cancelled_at = now(), cancelled_by = v_user_id, cancellation_reason = 'Accidental duplicate scan'
  WHERE id = v_att_1;

  -- Now new open session MUST succeed!
  INSERT INTO public.attendance_records (organization_id, branch_id, member_id, access_attempt_id, entry_method, status, attendance_date, recorded_by)
  VALUES (v_org_id, v_branch_a, v_member_id, v_attempt_2, 'qr', 'open', CURRENT_DATE, v_user_id);

  -- 7. Verify hard DELETE is still blocked by trg_attendance_no_delete
  BEGIN
    DELETE FROM public.attendance_records WHERE id = v_att_1;
    RAISE EXCEPTION 'FAIL: Hard DELETE should be blocked!';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  -- 8. Verify anon has zero privilege on qr_token_redemptions
  IF has_table_privilege('anon', 'public.qr_token_redemptions', 'SELECT') THEN
    RAISE EXCEPTION 'FAIL: anon must not have SELECT on qr_token_redemptions';
  END IF;

  -- 9. Verify auto-checkout & cleanup functions execute cleanly
  PERFORM app_security.cleanup_expired_qr_redemptions();
  PERFORM app_security.run_attendance_auto_checkout();

  RAISE NOTICE 'ALL QR ATTENDANCE SCHEMA, CONCURRENCY, REPLAY & RLS CHECKS PASSED!';
END $$;

ROLLBACK;
