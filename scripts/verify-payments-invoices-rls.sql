-- =============================================================================
-- Payments & Invoices End-to-End Security, Workflow, RLS & SoD Verification
-- Executes inside ONE transaction and ROLLS BACK cleanly (zero leftover data).
-- Run:
--   Get-Content -Raw scripts\verify-payments-invoices-rls.sql | docker exec -i supabase-gym-db psql -U supabase_admin -d gym -v ON_ERROR_STOP=1
-- =============================================================================

BEGIN;

-- Fixtures: 2 orgs, 3 branches, 4 auth users (Owner A, Recep A1, Accountant A, Owner B)
INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) VALUES
  ('a1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ownera@fin.test', '{"full_name":"Owner A"}', now(), now()),
  ('a1000000-0000-4000-8000-000000000002', '00000000-0000-0000-8000-000000000000', 'authenticated', 'authenticated', 'recep1@fin.test', '{"full_name":"Recep A1"}', now(), now()),
  ('a1000000-0000-4000-8000-000000000003', '00000000-0000-0000-8000-000000000000', 'authenticated', 'authenticated', 'acct1@fin.test', '{"full_name":"Accountant A"}', now(), now()),
  ('a1000000-0000-4000-8000-000000000004', '00000000-0000-0000-8000-000000000000', 'authenticated', 'authenticated', 'ownerb@fin.test', '{"full_name":"Owner B"}', now(), now());

INSERT INTO public.organizations (id, name, slug, currency_code, timezone, status) VALUES
  ('b1000000-0000-4000-8000-000000000001', 'Fin Org A', 'fin-org-a', 'EGP', 'Africa/Cairo', 'active'),
  ('b1000000-0000-4000-8000-000000000002', 'Fin Org B', 'fin-org-b', 'EGP', 'Africa/Cairo', 'active');

SELECT app_security.bootstrap_org_membership_defaults('b1000000-0000-4000-8000-000000000001');
SELECT app_security.bootstrap_org_membership_defaults('b1000000-0000-4000-8000-000000000002');

INSERT INTO public.branches (id, organization_id, branch_code, name, timezone, status) VALUES
  ('c1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'FA1', 'Branch A1', 'Africa/Cairo', 'active'),
  ('c1000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000001', 'FA2', 'Branch A2', 'Africa/Cairo', 'active'),
  ('c1000000-0000-4000-8000-000000000003', 'b1000000-0000-4000-8000-000000000002', 'FB1', 'Branch B1', 'Africa/Cairo', 'active');

INSERT INTO public.organization_memberships (organization_id, user_id, membership_type, status, joined_at) VALUES
  ('b1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'employee', 'active', now()),
  ('b1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000002', 'employee', 'active', now()),
  ('b1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000003', 'employee', 'active', now()),
  ('b1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000004', 'employee', 'active', now());

INSERT INTO public.employees (id, organization_id, user_id, employee_number, primary_branch_id, job_title, status) VALUES
  ('d1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'FE-1', 'c1000000-0000-4000-8000-000000000001', 'Owner', 'active'),
  ('d1000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000002', 'FE-2', 'c1000000-0000-4000-8000-000000000001', 'Cashier', 'active'),
  ('d1000000-0000-4000-8000-000000000003', 'b1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000003', 'FE-3', 'c1000000-0000-4000-8000-000000000001', 'Accountant', 'active'),
  ('d1000000-0000-4000-8000-000000000004', 'b1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000004', 'FB-1', 'c1000000-0000-4000-8000-000000000003', 'Owner', 'active');

INSERT INTO public.employee_branch_assignments (organization_id, employee_id, branch_id, is_primary, status) VALUES
  ('b1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000001', true, 'active'),
  ('b1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000003', 'c1000000-0000-4000-8000-000000000001', true, 'active');

INSERT INTO public.user_role_assignments (organization_id, user_id, role_id, scope_type, branch_id) VALUES
  ('b1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', (SELECT id FROM public.roles WHERE code='org_owner' AND is_system), 'organization', NULL),
  ('b1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000002', (SELECT id FROM public.roles WHERE code='receptionist' AND is_system), 'branch', 'c1000000-0000-4000-8000-000000000001'),
  ('b1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000003', (SELECT id FROM public.roles WHERE code='accountant' AND is_system), 'organization', NULL),
  ('b1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000004', (SELECT id FROM public.roles WHERE code='org_owner' AND is_system), 'organization', NULL);

INSERT INTO public.members (id, organization_id, registration_branch_id, member_number, first_name, last_name, primary_phone, status) VALUES
  ('e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'FM-1', 'Ali', 'Hassan', '+201112223331', 'active'),
  ('e1000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'FM-2', 'Sara', 'Adel', '+201112223332', 'active'),
  ('e1000000-0000-4000-8000-000000000003', 'b1000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000003', 'FMB-1', 'Other', 'User', '+201112223339', 'active');

INSERT INTO public.membership_plans (id, organization_id, plan_code, name, plan_type, status) VALUES
  ('f1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'FIN-1M', 'Gold 1M', 'standard', 'draft'),
  ('f1000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000002', 'FIN-B', 'Org B Plan', 'standard', 'draft');

INSERT INTO public.membership_plan_versions (id, organization_id, membership_plan_id, version_number, status, name_snapshot, duration_value, duration_unit) VALUES
  ('f2000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 1, 'published', 'Gold 1M', 1, 'months'),
  ('f2000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000002', 'f1000000-0000-4000-8000-000000000002', 1, 'published', 'Org B Plan', 1, 'months');

UPDATE public.membership_plans SET current_published_version_id = 'f2000000-0000-4000-8000-000000000001', status = 'active' WHERE id = 'f1000000-0000-4000-8000-000000000001';
UPDATE public.membership_plans SET current_published_version_id = 'f2000000-0000-4000-8000-000000000002', status = 'active' WHERE id = 'f1000000-0000-4000-8000-000000000002';

INSERT INTO public.membership_subscriptions (
  id, organization_id, subscription_number, member_id, plan_id, plan_version_id, branch_id,
  start_date, original_end_date, end_date, duration_snapshot, plan_snapshot,
  original_price, discount_amount, tax_amount, final_price, currency_code, payment_status, status
) VALUES
  ('f3000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'SUB-CASH-1', 'e1000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', CURRENT_DATE, CURRENT_DATE + 29, CURRENT_DATE + 29, '{}'::jsonb, '{}'::jsonb, 1000.00, 100.00, 126.00, 1026.00, 'EGP', 'pending', 'pending_payment'),
  ('f3000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000001', 'SUB-BT-1', 'e1000000-0000-4000-8000-000000000002', 'f1000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', CURRENT_DATE, CURRENT_DATE + 29, CURRENT_DATE + 29, '{}'::jsonb, '{}'::jsonb, 1000.00, 0.00, 140.00, 1140.00, 'EGP', 'pending', 'pending_payment');

INSERT INTO public.subscription_plan_snapshots (
  organization_id, subscription_id, plan_id, plan_version_id, plan_name, plan_code, plan_version_number,
  duration_value, duration_unit, currency_code, base_price, discount_amount, tax_amount, tax_rate_percent, final_amount
) VALUES
  ('b1000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-000000000001', 'Gold 1M', 'FIN-1M', 1, 1, 'months', 'EGP', 1000.00, 100.00, 126.00, 14.00, 1026.00),
  ('b1000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000002', 'f1000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-000000000001', 'Gold 1M', 'FIN-1M', 1, 1, 'months', 'EGP', 1000.00, 0.00, 140.00, 14.00, 1140.00);

INSERT INTO public.cash_registers (id, organization_id, branch_id, register_code, name, status) VALUES
  ('f4000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'REG-A1', 'Front Desk A1', 'active'),
  ('f4000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000003', 'REG-B1', 'Front Desk B1', 'active');

-- FIN-01: Cash shift open, double-open block, unauthorized cashier block, atomic cash payment + idempotency
DO $$
DECLARE
  v_shift record;
  v_pay record;
  v_pay_replay record;
  v_expected numeric;
BEGIN
  SELECT * INTO v_shift FROM app_security.open_cash_shift(
    'b1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001',
    'f4000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000002',
    'a1000000-0000-4000-8000-000000000002', 500.00, 'EGP', 'Morning shift', 'shift-idem-1'
  );
  IF v_shift.status <> 'open' THEN RAISE EXCEPTION 'FIN-01 FAIL: shift not open'; END IF;

  -- Second open on same register must fail
  BEGIN
    PERFORM * FROM app_security.open_cash_shift(
      'b1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001',
      'f4000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000003',
      'a1000000-0000-4000-8000-000000000003', 100.00, 'EGP', 'Dup shift', 'shift-idem-2'
    );
    RAISE EXCEPTION 'FIN-01 FAIL: double open shift succeeded';
  EXCEPTION WHEN unique_violation THEN
    RAISE NOTICE 'PASS FIN-01a: Double open shift on same register blocked';
  END;

  -- Cash payment without shift must fail
  BEGIN
    PERFORM * FROM app_security.record_cash_payment_atomic(
      'b1000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000001',
      NULL, 1026.00, 'EGP', 'a1000000-0000-4000-8000-000000000002', NULL, 'pay-cash-noshift'
    );
    RAISE EXCEPTION 'FIN-01 FAIL: cash payment without shift succeeded';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'PASS FIN-01b: Cash payment without shift blocked';
  END;

  -- Wrong employee using shift must fail
  BEGIN
    PERFORM * FROM app_security.record_cash_payment_atomic(
      'b1000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000001',
      v_shift.shift_id, 1026.00, 'EGP', 'a1000000-0000-4000-8000-000000000003', NULL, 'pay-cash-wrongemp'
    );
    RAISE EXCEPTION 'FIN-01 FAIL: unauthorized employee used cash shift';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS FIN-01c: Unauthorized employee blocked from cash shift';
  END;

  -- Valid atomic cash payment
  SELECT * INTO v_pay FROM app_security.record_cash_payment_atomic(
    'b1000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000001',
    v_shift.shift_id, 1026.00, 'EGP', 'a1000000-0000-4000-8000-000000000002', 'Paid cash', 'pay-cash-1'
  );
  IF v_pay.payment_status <> 'completed' OR v_pay.subscription_status <> 'active' OR v_pay.invoice_id IS NULL OR v_pay.receipt_id IS NULL THEN
    RAISE EXCEPTION 'FIN-01 FAIL: cash payment missing completion/activation/docs %', v_pay;
  END IF;
  IF v_pay.invoice_number = v_pay.receipt_number THEN
    RAISE EXCEPTION 'FIN-01 FAIL: invoice and receipt numbers must be distinct';
  END IF;

  -- Idempotent replay must return exact same records
  SELECT * INTO v_pay_replay FROM app_security.record_cash_payment_atomic(
    'b1000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000001',
    v_shift.shift_id, 1026.00, 'EGP', 'a1000000-0000-4000-8000-000000000002', 'Paid cash', 'pay-cash-1'
  );
  IF NOT v_pay_replay.replayed OR v_pay_replay.invoice_id <> v_pay.invoice_id THEN
    RAISE EXCEPTION 'FIN-01 FAIL: cash payment replay broken';
  END IF;

  v_expected := app_security.compute_cash_shift_expected_balance('b1000000-0000-4000-8000-000000000001', v_shift.shift_id);
  IF v_expected <> 1526.00 THEN
    RAISE EXCEPTION 'FIN-01 FAIL: expected balance % <> 1526.00', v_expected;
  END IF;
  RAISE NOTICE 'PASS FIN-01d: Atomic cash payment, separate Invoice/Receipt, idempotent replay, expected balance=1526.00';

  -- Issued invoice & receipt immutability
  BEGIN
    UPDATE public.invoices SET total_amount = 1.00 WHERE id = v_pay.invoice_id;
    RAISE EXCEPTION 'FIN-01 FAIL: invoice mutated';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS FIN-01e: Issued invoice immutable';
  END;
  BEGIN
    DELETE FROM public.payment_receipts WHERE id = v_pay.receipt_id;
    RAISE EXCEPTION 'FIN-01 FAIL: receipt deleted';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS FIN-01f: Issued receipt immutable';
  END;

  -- FIN-02: Bank Transfer awaiting_verification -> duplicate ref block -> SoD block -> verified -> docs + activation
  DECLARE
    v_bt record;
    v_bt_ver record;
    v_inv_count int;
  BEGIN
    SELECT * INTO v_bt FROM app_security.submit_bank_transfer_payment(
      'b1000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000002',
      1140.00, 'EGP', 'TRX-UNIQUE-001', 'CIB', '4321', CURRENT_DATE,
      'org/sub/proof.pdf', 'proof.pdf', 'application/pdf', 12345,
      'a1000000-0000-4000-8000-000000000002', 'Bank transfer', 'bt-idem-1'
    );
    IF v_bt.payment_status <> 'awaiting_verification' THEN
      RAISE EXCEPTION 'FIN-02 FAIL: bank transfer must await verification';
    END IF;
    SELECT count(*) INTO v_inv_count FROM public.invoices WHERE payment_id = v_bt.payment_id;
    IF v_inv_count <> 0 THEN
      RAISE EXCEPTION 'FIN-02 FAIL: invoice created before transfer verification';
    END IF;

    -- Duplicate transfer reference (case-insensitive) blocked
    BEGIN
      PERFORM * FROM app_security.submit_bank_transfer_payment(
        'b1000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000002',
        1140.00, 'EGP', '  trx-unique-001  ', 'CIB', '4321', CURRENT_DATE,
        'org/sub/proof2.pdf', 'proof2.pdf', 'application/pdf', 12345,
        'a1000000-0000-4000-8000-000000000002', 'Dup ref', 'bt-idem-dup'
      );
      RAISE EXCEPTION 'FIN-02 FAIL: duplicate transfer ref succeeded';
    EXCEPTION WHEN unique_violation THEN
      RAISE NOTICE 'PASS FIN-02a: Duplicate bank transfer reference blocked';
    END;

    -- Self-verification blocked (SoD)
    BEGIN
      PERFORM * FROM app_security.verify_bank_transfer_payment(
        'b1000000-0000-4000-8000-000000000001', v_bt.payment_id,
        'a1000000-0000-4000-8000-000000000002', 'Self confirm'
      );
      RAISE EXCEPTION 'FIN-02 FAIL: self-verification succeeded';
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'PASS FIN-02b: Bank transfer self-verification blocked by SoD';
    END;

    -- Authorized accountant verifies
    SELECT * INTO v_bt_ver FROM app_security.verify_bank_transfer_payment(
      'b1000000-0000-4000-8000-000000000001', v_bt.payment_id,
      'a1000000-0000-4000-8000-000000000003', 'Confirmed in CIB statement'
    );
    IF v_bt_ver.payment_status <> 'completed' OR v_bt_ver.subscription_status <> 'active' OR v_bt_ver.invoice_id IS NULL OR v_bt_ver.receipt_id IS NULL THEN
      RAISE EXCEPTION 'FIN-02 FAIL: verified transfer missing completion/docs';
    END IF;
    RAISE NOTICE 'PASS FIN-02c: Bank transfer verified by accountant -> Invoice, Receipt & activation';
  END;

  -- FIN-03: Partial cash refund -> Credit Note + invoice partially_refunded + drawer outflow
  DECLARE
    v_rr_id uuid := gen_random_uuid();
    v_cash_method uuid;
    v_exec record;
  BEGIN
    SELECT id INTO v_cash_method FROM public.payment_methods WHERE organization_id = 'b1000000-0000-4000-8000-000000000001' AND code = 'cash';
    INSERT INTO public.refund_requests (
      id, organization_id, branch_id, request_number, payment_id, invoice_id, subscription_id, member_id,
      payment_method_id, requested_amount, currency_code, reason, status, requested_by, decided_by, decided_at, idempotency_key
    ) VALUES (
      v_rr_id, 'b1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001',
      'RFR-TEST-1', v_pay.payment_id, v_pay.invoice_id, 'f3000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001',
      v_cash_method, 200.00, 'EGP', 'Partial goodwill refund', 'approved',
      'a1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000003', now(), 'rfr-idem-1'
    );
    SELECT * INTO v_exec FROM app_security.execute_refund_request_atomic(
      'b1000000-0000-4000-8000-000000000001', v_rr_id, v_shift.shift_id, 'a1000000-0000-4000-8000-000000000002'
    );
    IF v_exec.invoice_status <> 'partially_refunded' OR v_exec.credit_note_id IS NULL OR v_exec.subscription_status <> 'active' THEN
      RAISE EXCEPTION 'FIN-03 FAIL: partial refund state invalid %', v_exec;
    END IF;
    v_expected := app_security.compute_cash_shift_expected_balance('b1000000-0000-4000-8000-000000000001', v_shift.shift_id);
    IF v_expected <> 1326.00 THEN
      RAISE EXCEPTION 'FIN-03 FAIL: expected balance after cash refund % <> 1326.00', v_expected;
    END IF;
    RAISE NOTICE 'PASS FIN-03: Partial cash refund -> Credit Note, partially_refunded invoice, active sub, drawer=1326.00';
  END;

  -- FIN-04: Shift closing with variance -> pending_reconciliation -> SoD block -> manager approve
  DECLARE
    v_close record;
    v_dec record;
  BEGIN
    SELECT * INTO v_close FROM app_security.close_cash_shift_and_submit_reconciliation(
      'b1000000-0000-4000-8000-000000000001', v_shift.shift_id, 1300.00,
      'a1000000-0000-4000-8000-000000000002', 'Short 26 EGP'
    );
    IF NOT v_close.requires_approval OR v_close.shift_status <> 'pending_reconciliation' OR v_close.difference_amount <> -26.00 THEN
      RAISE EXCEPTION 'FIN-04 FAIL: discrepancy close mismatch %', v_close;
    END IF;

    BEGIN
      PERFORM * FROM app_security.decide_cash_reconciliation(
        'b1000000-0000-4000-8000-000000000001', v_close.reconciliation_id, 'approve',
        'a1000000-0000-4000-8000-000000000002', 'Self approve'
      );
      RAISE EXCEPTION 'FIN-04 FAIL: self-approval of reconciliation succeeded';
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'PASS FIN-04a: Reconciliation self-approval blocked by SoD trigger';
    END;

    SELECT * INTO v_dec FROM app_security.decide_cash_reconciliation(
      'b1000000-0000-4000-8000-000000000001', v_close.reconciliation_id, 'approve',
      'a1000000-0000-4000-8000-000000000003', 'Reviewed variance'
    );
    IF v_dec.shift_status <> 'closed' THEN
      RAISE EXCEPTION 'FIN-04 FAIL: approved reconciliation did not close shift';
    END IF;
    RAISE NOTICE 'PASS FIN-04b: Manager approved reconciliation -> shift closed';
  END;
END $$;

-- FIN-05: RLS cross-org isolation (Org B cannot see Org A's financial records)
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"a1000000-0000-4000-8000-000000000004","role":"authenticated"}';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.invoices) <> 0 THEN RAISE EXCEPTION 'FIN-05 FAIL: Org B saw Org A invoices'; END IF;
  IF (SELECT count(*) FROM public.payment_receipts) <> 0 THEN RAISE EXCEPTION 'FIN-05 FAIL: Org B saw Org A receipts'; END IF;
  IF (SELECT count(*) FROM public.credit_notes) <> 0 THEN RAISE EXCEPTION 'FIN-05 FAIL: Org B saw Org A credit notes'; END IF;
  IF (SELECT count(*) FROM public.cash_shifts) <> 0 THEN RAISE EXCEPTION 'FIN-05 FAIL: Org B saw Org A cash shifts'; END IF;
  IF (SELECT count(*) FROM public.refund_requests) <> 0 THEN RAISE EXCEPTION 'FIN-05 FAIL: Org B saw Org A refund requests'; END IF;
  IF (SELECT count(*) FROM public.financial_transactions) <> 0 THEN RAISE EXCEPTION 'FIN-05 FAIL: Org B saw Org A financial_transactions'; END IF;
  RAISE NOTICE 'PASS FIN-05: Org B strictly isolated from Org A across all new financial tables';
END $$;

-- FIN-06: Org A accountant can read Org A invoices/receipts/shifts
SET LOCAL "request.jwt.claims" = '{"sub":"a1000000-0000-4000-8000-000000000003","role":"authenticated"}';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.invoices) <> 2 THEN RAISE EXCEPTION 'FIN-06 FAIL: Accountant expected 2 invoices'; END IF;
  IF (SELECT count(*) FROM public.payment_receipts) <> 2 THEN RAISE EXCEPTION 'FIN-06 FAIL: Accountant expected 2 receipts'; END IF;
  IF (SELECT count(*) FROM public.credit_notes) <> 1 THEN RAISE EXCEPTION 'FIN-06 FAIL: Accountant expected 1 credit note'; END IF;
  RAISE NOTICE 'PASS FIN-06: Authorized accountant sees Org A invoices (2), receipts (2), credit notes (1)';
END $$;

ROLLBACK;
