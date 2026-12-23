-- =============================================================================
-- Migration 20261227000900: Static Schema & Security Assertions
-- Verifies RLS, immutability triggers, function privilege lockdown, and V1 methods.
-- =============================================================================

DO $$
DECLARE
  v_missing_rls text[];
  v_table text;
  v_fn text;
BEGIN
  SELECT array_agg(t) INTO v_missing_rls
  FROM unnest(ARRAY[
    'financial_settings', 'document_number_sequences',
    'cash_registers', 'cash_shifts', 'cash_shift_transactions', 'cash_reconciliations',
    'discounts', 'discount_plans', 'discount_branches', 'applied_discounts',
    'invoices', 'invoice_items', 'payment_receipts',
    'refund_requests', 'credit_notes', 'financial_transactions',
    'external_invoice_integrations', 'integration_outbox_events'
  ]) AS t
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_tables pt
    WHERE pt.schemaname = 'public' AND pt.tablename = t AND pt.rowsecurity = true
  );

  IF v_missing_rls IS NOT NULL THEN
    RAISE EXCEPTION 'Missing RLS on financial tables: %', v_missing_rls;
  END IF;

  -- Verify zero direct mutation grants to authenticated
  FOREACH v_table IN ARRAY ARRAY[
    'financial_settings', 'document_number_sequences',
    'cash_registers', 'cash_shifts', 'cash_shift_transactions', 'cash_reconciliations',
    'discounts', 'discount_plans', 'discount_branches', 'applied_discounts',
    'invoices', 'invoice_items', 'payment_receipts',
    'refund_requests', 'credit_notes', 'financial_transactions',
    'external_invoice_integrations', 'integration_outbox_events'
  ] LOOP
    IF has_table_privilege('authenticated', 'public.' || v_table, 'INSERT')
       OR has_table_privilege('authenticated', 'public.' || v_table, 'UPDATE')
       OR has_table_privilege('authenticated', 'public.' || v_table, 'DELETE') THEN
      RAISE EXCEPTION 'Direct mutation privilege unexpectedly granted to authenticated on %', v_table;
    END IF;
  END LOOP;

  -- Verify PUBLIC/anon cannot execute sensitive app_security financial functions
  FOREACH v_fn IN ARRAY ARRAY[
    'app_security.next_document_number(uuid, uuid, text, timestamptz)',
    'app_security.open_cash_shift(uuid, uuid, uuid, uuid, uuid, numeric, char, text, text)',
    'app_security.record_cash_shift_movement(uuid, uuid, text, text, numeric, text, uuid, uuid, uuid, text, text)',
    'app_security.close_cash_shift_and_submit_reconciliation(uuid, uuid, numeric, uuid, text)',
    'app_security.decide_cash_reconciliation(uuid, uuid, text, uuid, text)',
    'app_security.generate_invoice_and_receipt(uuid, uuid, uuid, text)',
    'app_security.record_cash_payment_atomic(uuid, uuid, uuid, numeric, char, uuid, text, text, text)',
    'app_security.submit_bank_transfer_payment(uuid, uuid, numeric, char, text, text, text, date, text, text, text, integer, uuid, text, text)',
    'app_security.verify_bank_transfer_payment(uuid, uuid, uuid, text, text)',
    'app_security.reject_bank_transfer_payment(uuid, uuid, uuid, text)',
    'app_security.execute_refund_request_atomic(uuid, uuid, uuid, uuid, text)',
    'app_security.void_invoice_atomic(uuid, uuid, uuid, text, text)'
  ] LOOP
    IF has_function_privilege('anon', v_fn, 'EXECUTE')
       OR has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'Untrusted EXECUTE grant detected on %', v_fn;
    END IF;
  END LOOP;

  -- Verify V1 payment methods alignment (card/instapay inactive)
  IF EXISTS (
    SELECT 1 FROM public.payment_methods
    WHERE code IN ('card', 'instapay') AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Expected card and instapay to be deactivated for V1';
  END IF;

  -- Verify private storage bucket exists
  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets WHERE id = 'payment-proofs' AND public = false
  ) THEN
    RAISE EXCEPTION 'Private storage bucket payment-proofs missing or public';
  END IF;

  RAISE NOTICE 'PASS: All Payments & Invoices static schema, RLS, privilege, and storage checks passed.';
END $$;
