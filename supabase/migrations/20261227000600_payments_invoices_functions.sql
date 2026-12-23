-- =============================================================================
-- Migration 20261227000600: Atomic Financial Functions, Triggers & Guards
-- All mutations execute inside app_security.* (SECURITY DEFINER, search_path='').
-- Revoked from PUBLIC/anon; granted strictly to service_role and postgres.
-- =============================================================================

BEGIN;

-- 1. Transfer reference uniqueness guard (policy-driven & race-safe) ----------
CREATE OR REPLACE FUNCTION app_security.guard_transfer_reference_uniqueness()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_policy text := 'block';
  v_norm_ref text;
BEGIN
  IF NEW.transaction_reference IS NULL OR btrim(NEW.transaction_reference) = '' THEN
    RETURN NEW;
  END IF;

  -- Ignore non-active rejected/cancelled/failed rows
  IF NEW.status IN ('rejected', 'cancelled', 'failed') THEN
    RETURN NEW;
  END IF;

  v_norm_ref := lower(btrim(NEW.transaction_reference));

  -- Transaction-scoped advisory lock prevents concurrent duplicate inserts
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.organization_id::text || ':txref:' || v_norm_ref, 0));

  SELECT COALESCE(fs.duplicate_transfer_ref_policy, 'block')
  INTO v_policy
  FROM public.financial_settings fs
  WHERE fs.organization_id = NEW.organization_id;

  IF v_policy = 'block' THEN
    IF EXISTS (
      SELECT 1 FROM public.payments p
      WHERE p.organization_id = NEW.organization_id
        AND p.id IS DISTINCT FROM NEW.id
        AND p.status NOT IN ('rejected', 'cancelled', 'failed')
        AND p.transaction_reference IS NOT NULL
        AND lower(btrim(p.transaction_reference)) = v_norm_ref
    ) THEN
      RAISE EXCEPTION 'Duplicate payment transfer reference: %', NEW.transaction_reference
        USING ERRCODE = '23505';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_transfer_reference_uniqueness() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_payments_transfer_ref_unique ON public.payments;
CREATE TRIGGER trg_payments_transfer_ref_unique
  BEFORE INSERT OR UPDATE OF transaction_reference, status ON public.payments
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_transfer_reference_uniqueness();

-- 2. Invoice immutability guard (controlled status transitions only) ----------
CREATE OR REPLACE FUNCTION app_security.guard_invoice_status_transition()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Issued invoices cannot be deleted; use void or credit note workflows'
      USING ERRCODE = '42501';
  END IF;

  IF current_setting('app.allow_invoice_status_update', true) = 'true'
     AND NEW.organization_id = OLD.organization_id
     AND NEW.branch_id = OLD.branch_id
     AND NEW.invoice_number = OLD.invoice_number
     AND NEW.payment_id = OLD.payment_id
     AND NEW.subscription_id = OLD.subscription_id
     AND NEW.member_id = OLD.member_id
     AND NEW.subtotal_amount = OLD.subtotal_amount
     AND NEW.discount_amount = OLD.discount_amount
     AND NEW.tax_amount = OLD.tax_amount
     AND NEW.total_amount = OLD.total_amount
     AND NEW.tax_inclusive = OLD.tax_inclusive
     AND NEW.currency_code = OLD.currency_code
     AND NEW.seller_snapshot = OLD.seller_snapshot
     AND NEW.buyer_snapshot = OLD.buyer_snapshot
     AND NEW.payment_snapshot = OLD.payment_snapshot
     AND OLD.status <> 'voided'
     AND OLD.status <> 'refunded'
     AND NEW.status IN ('partially_refunded', 'refunded', 'voided') THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Issued invoices are immutable; use controlled credit note or void workflows'
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_invoice_status_transition() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_invoices_immutable ON public.invoices;
CREATE TRIGGER trg_invoices_immutable
  BEFORE UPDATE OR DELETE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_invoice_status_transition();

-- 3. Cash reconciliation SoD guard --------------------------------------------
CREATE OR REPLACE FUNCTION app_security.guard_reconciliation_sod()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_enforce boolean := true;
BEGIN
  IF NEW.status IN ('approved', 'rejected') AND NEW.reviewed_by IS NOT NULL THEN
    SELECT COALESCE(fs.enforce_reconciliation_sod, true)
    INTO v_enforce
    FROM public.financial_settings fs
    WHERE fs.organization_id = NEW.organization_id;

    IF v_enforce AND NEW.reviewed_by = NEW.submitted_by THEN
      RAISE EXCEPTION 'Reconciliation submitter cannot review or approve their own submission'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_reconciliation_sod() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_cash_reconciliations_sod ON public.cash_reconciliations;
CREATE TRIGGER trg_cash_reconciliations_sod
  BEFORE INSERT OR UPDATE OF status, reviewed_by ON public.cash_reconciliations
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_reconciliation_sod();

-- 4. Update complete_payment_and_activate to accept awaiting_verification -----
CREATE OR REPLACE FUNCTION app_security.complete_payment_and_activate(
  p_org_id uuid,
  p_payment_id uuid,
  p_verified_by uuid
)
RETURNS TABLE (
  payment_id uuid,
  payment_status text,
  subscription_id uuid,
  subscription_status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_pay record;
  v_sub record;
  v_today date;
  v_next_status text;
  v_old_sub_status text;
  v_notif_code text;
BEGIN
  SELECT p.* INTO v_pay
  FROM public.payments p
  WHERE p.organization_id = p_org_id AND p.id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT s.* INTO v_sub
  FROM public.membership_subscriptions s
  WHERE s.organization_id = p_org_id AND s.id = v_pay.subscription_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subscription not found' USING ERRCODE = 'P0002';
  END IF;

  -- Idempotent return if already completed
  IF v_pay.status = 'completed' THEN
    RETURN QUERY SELECT v_pay.id, v_pay.status, v_sub.id, v_sub.status;
    RETURN;
  END IF;

  IF v_pay.status NOT IN ('pending', 'awaiting_verification') THEN
    RAISE EXCEPTION 'Only pending or awaiting_verification payments can be completed (current: %)', v_pay.status
      USING ERRCODE = '23514';
  END IF;

  IF v_sub.status <> 'pending_payment' THEN
    RAISE EXCEPTION 'Subscription is not awaiting payment (current: %)', v_sub.status
      USING ERRCODE = '23514';
  END IF;

  v_today := app_security.branch_local_today(p_org_id, v_sub.branch_id);
  v_old_sub_status := v_sub.status;
  v_next_status := CASE WHEN v_sub.start_date <= v_today THEN 'active' ELSE 'scheduled' END;
  v_notif_code := CASE WHEN v_next_status = 'active' THEN 'subscription.activated' ELSE 'subscription.scheduled' END;

  UPDATE public.payments
  SET status = 'completed',
      verified_by = p_verified_by,
      verified_at = now()
  WHERE id = v_pay.id;

  UPDATE public.membership_subscriptions
  SET payment_status = 'completed',
      status = v_next_status,
      actual_start_date = CASE WHEN v_next_status = 'active' THEN COALESCE(actual_start_date, v_sub.start_date) ELSE actual_start_date END,
      activated_at = CASE WHEN v_next_status = 'active' THEN now() ELSE activated_at END,
      updated_by = p_verified_by
  WHERE id = v_sub.id;

  INSERT INTO public.subscription_status_history (
    organization_id, subscription_id, from_status, to_status,
    reason, source, actor_user_id, metadata
  ) VALUES (
    p_org_id, v_sub.id, v_old_sub_status, v_next_status,
    'Full payment completed', 'payment', p_verified_by,
    jsonb_build_object('payment_id', v_pay.id, 'payment_number', v_pay.payment_number)
  );

  -- Authoritative lifecycle handoff: entitlements & branch access
  PERFORM app_security.generate_subscription_entitlements(p_org_id, v_sub.id, p_verified_by);
  PERFORM app_security.materialize_subscription_branch_access(
    p_org_id, v_sub.id, p_verified_by, false, 'Initial materialization on payment completion'
  );

  INSERT INTO public.notifications (
    organization_id, branch_id, definition_code, member_id,
    entity_type, entity_id, channel, payload, dedupe_key
  )
  SELECT
    p_org_id, v_sub.branch_id, nd.code, v_sub.member_id,
    'payment', v_pay.id, nd.channel,
    jsonb_build_object(
      'payment_number', v_pay.payment_number,
      'subscription_number', v_sub.subscription_number,
      'amount', v_pay.amount,
      'currency_code', v_pay.currency_code
    ),
    'payment.completed:' || v_pay.id::text
  FROM public.notification_definitions nd
  WHERE nd.code = 'payment.completed' AND nd.is_active = true
  ON CONFLICT (organization_id, dedupe_key) DO NOTHING;

  INSERT INTO public.notifications (
    organization_id, branch_id, definition_code, member_id,
    entity_type, entity_id, channel, payload, dedupe_key
  )
  SELECT
    p_org_id, v_sub.branch_id, nd.code, v_sub.member_id,
    'subscription', v_sub.id, nd.channel,
    jsonb_build_object(
      'subscription_number', v_sub.subscription_number,
      'start_date', v_sub.start_date,
      'end_date', v_sub.end_date,
      'status', v_next_status
    ),
    v_notif_code || ':' || v_sub.id::text
  FROM public.notification_definitions nd
  WHERE nd.code = v_notif_code AND nd.is_active = true
  ON CONFLICT (organization_id, dedupe_key) DO NOTHING;

  RETURN QUERY SELECT v_pay.id, 'completed'::text, v_sub.id, v_next_status;
END;
$$;

-- 5. Compute expected cash balance for a shift (authoritative DB calculation) -
CREATE OR REPLACE FUNCTION app_security.compute_cash_shift_expected_balance(
  p_org_id uuid,
  p_shift_id uuid
)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    SUM(CASE WHEN t.direction = 'in' THEN t.amount ELSE -t.amount END),
    0::numeric(12, 2)
  )::numeric(12, 2)
  FROM public.cash_shift_transactions t
  WHERE t.organization_id = p_org_id
    AND t.cash_shift_id = p_shift_id
    AND t.status = 'posted';
$$;

-- 6. Open cash shift atomically -----------------------------------------------
CREATE OR REPLACE FUNCTION app_security.open_cash_shift(
  p_org_id uuid,
  p_branch_id uuid,
  p_register_id uuid,
  p_responsible_employee_id uuid,
  p_opened_by uuid,
  p_opening_balance numeric,
  p_currency_code char(3),
  p_notes text,
  p_idempotency_key text
)
RETURNS TABLE (
  shift_id uuid,
  shift_number text,
  status text,
  replayed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing record;
  v_reg record;
  v_emp record;
  v_shift_number text;
  v_shift_id uuid;
BEGIN
  IF p_opening_balance IS NULL OR p_opening_balance < 0 THEN
    RAISE EXCEPTION 'Opening balance must be zero or greater' USING ERRCODE = '23514';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT s.id, s.shift_number, s.status INTO v_existing
    FROM public.cash_shifts s
    WHERE s.organization_id = p_org_id AND s.idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN QUERY SELECT v_existing.id, v_existing.shift_number, v_existing.status, true;
      RETURN;
    END IF;
  END IF;

  -- Lock register to serialize concurrent opens
  SELECT r.* INTO v_reg
  FROM public.cash_registers r
  WHERE r.organization_id = p_org_id AND r.id = p_register_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cash register not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_reg.branch_id <> p_branch_id THEN
    RAISE EXCEPTION 'Cash register does not belong to selected branch' USING ERRCODE = '23514';
  END IF;

  IF v_reg.status <> 'active' THEN
    RAISE EXCEPTION 'Cash register is inactive' USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.cash_shifts s
    WHERE s.register_id = p_register_id AND s.status = 'open'
  ) THEN
    RAISE EXCEPTION 'An open shift already exists for this cash register' USING ERRCODE = '23505';
  END IF;

  SELECT e.* INTO v_emp
  FROM public.employees e
  WHERE e.organization_id = p_org_id
    AND e.id = p_responsible_employee_id
    AND e.status = 'active';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Responsible employee not found or inactive' USING ERRCODE = 'P0002';
  END IF;

  v_shift_number := app_security.next_document_number(p_org_id, p_branch_id, 'cash_shift', now());

  INSERT INTO public.cash_shifts (
    organization_id, branch_id, register_id, shift_number,
    responsible_employee_id, opened_by, currency_code, opening_balance,
    status, opening_notes, idempotency_key
  ) VALUES (
    p_org_id, p_branch_id, p_register_id, v_shift_number,
    p_responsible_employee_id, p_opened_by, p_currency_code, round(p_opening_balance, 2),
    'open', p_notes, p_idempotency_key
  )
  RETURNING id INTO v_shift_id;

  INSERT INTO public.cash_shift_transactions (
    organization_id, branch_id, register_id, cash_shift_id,
    transaction_type, direction, amount, currency_code,
    reference_type, reference_id, reason, performed_by, idempotency_key
  ) VALUES (
    p_org_id, p_branch_id, p_register_id, v_shift_id,
    'opening', 'in', round(p_opening_balance, 2), p_currency_code,
    'cash_shift', v_shift_id, 'Opening cash balance', p_opened_by,
    'shift_open:' || v_shift_id::text
  );

  INSERT INTO public.notifications (
    organization_id, branch_id, definition_code, recipient_user_id,
    entity_type, entity_id, channel, payload, dedupe_key
  )
  SELECT
    p_org_id, p_branch_id, nd.code, p_opened_by,
    'cash_shift', v_shift_id, nd.channel,
    jsonb_build_object('shift_number', v_shift_number, 'opening_balance', round(p_opening_balance, 2), 'currency_code', p_currency_code),
    'cash_shift.opened:' || v_shift_id::text
  FROM public.notification_definitions nd
  WHERE nd.code = 'cash_shift.opened' AND nd.is_active = true
  ON CONFLICT (organization_id, dedupe_key) DO NOTHING;

  RETURN QUERY SELECT v_shift_id, v_shift_number, 'open'::text, false;
END;
$$;

-- 7. Record deposit / withdrawal / adjustment on an open shift ----------------
CREATE OR REPLACE FUNCTION app_security.record_cash_shift_movement(
  p_org_id uuid,
  p_shift_id uuid,
  p_transaction_type text,
  p_direction text,
  p_amount numeric,
  p_reason text,
  p_performed_by uuid,
  p_approved_by uuid,
  p_approval_request_id uuid,
  p_idempotency_key text,
  p_correlation_id text DEFAULT NULL
)
RETURNS TABLE (
  transaction_id uuid,
  expected_balance_after numeric,
  replayed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing record;
  v_shift record;
  v_expected_before numeric(12, 2);
  v_expected_after numeric(12, 2);
  v_tx_id uuid;
  v_fin_type text;
  v_fin_dir text;
BEGIN
  IF p_transaction_type NOT IN ('deposit', 'withdrawal', 'adjustment') THEN
    RAISE EXCEPTION 'Unsupported manual cash movement type: %', p_transaction_type USING ERRCODE = '23514';
  END IF;

  IF p_direction NOT IN ('in', 'out') THEN
    RAISE EXCEPTION 'Direction must be in or out' USING ERRCODE = '23514';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Movement amount must be greater than zero' USING ERRCODE = '23514';
  END IF;

  IF p_reason IS NULL OR char_length(btrim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'A reason is required for cash movements' USING ERRCODE = '23514';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT t.id INTO v_existing
    FROM public.cash_shift_transactions t
    WHERE t.organization_id = p_org_id AND t.idempotency_key = p_idempotency_key;
    IF FOUND THEN
      v_expected_after := app_security.compute_cash_shift_expected_balance(p_org_id, p_shift_id);
      RETURN QUERY SELECT v_existing.id, v_expected_after, true;
      RETURN;
    END IF;
  END IF;

  SELECT s.* INTO v_shift
  FROM public.cash_shifts s
  WHERE s.organization_id = p_org_id AND s.id = p_shift_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cash shift not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_shift.status <> 'open' THEN
    RAISE EXCEPTION 'Closed or pending shifts cannot accept cash movements (current: %)', v_shift.status
      USING ERRCODE = '23514';
  END IF;

  v_expected_before := app_security.compute_cash_shift_expected_balance(p_org_id, p_shift_id);
  IF p_direction = 'out' AND v_expected_before < round(p_amount, 2) THEN
    RAISE EXCEPTION 'Insufficient cash in drawer: expected %, requested %', v_expected_before, round(p_amount, 2)
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.cash_shift_transactions (
    organization_id, branch_id, register_id, cash_shift_id,
    transaction_type, direction, amount, currency_code,
    reason, performed_by, approved_by, approval_request_id, idempotency_key
  ) VALUES (
    p_org_id, v_shift.branch_id, v_shift.register_id, v_shift.id,
    p_transaction_type, p_direction, round(p_amount, 2), v_shift.currency_code,
    btrim(p_reason), p_performed_by, p_approved_by, p_approval_request_id, p_idempotency_key
  )
  RETURNING id INTO v_tx_id;

  v_fin_type := CASE p_transaction_type
    WHEN 'deposit' THEN 'cash_deposit'
    WHEN 'withdrawal' THEN 'cash_withdrawal'
    ELSE 'cash_adjustment'
  END;
  v_fin_dir := CASE WHEN p_direction = 'in' THEN 'inflow' ELSE 'outflow' END;

  INSERT INTO public.financial_transactions (
    organization_id, branch_id, transaction_type, direction,
    amount, currency_code, cash_shift_id, actor_user_id,
    correlation_id, idempotency_key, metadata
  ) VALUES (
    p_org_id, v_shift.branch_id, v_fin_type, v_fin_dir,
    round(p_amount, 2), v_shift.currency_code, v_shift.id, p_performed_by,
    p_correlation_id, 'ft_cst:' || v_tx_id::text,
    jsonb_build_object('cash_shift_transaction_id', v_tx_id, 'reason', btrim(p_reason))
  )
  ON CONFLICT (organization_id, idempotency_key) DO NOTHING;

  v_expected_after := app_security.compute_cash_shift_expected_balance(p_org_id, p_shift_id);
  RETURN QUERY SELECT v_tx_id, v_expected_after, false;
END;
$$;

-- 8. Close cash shift & submit reconciliation ---------------------------------
CREATE OR REPLACE FUNCTION app_security.close_cash_shift_and_submit_reconciliation(
  p_org_id uuid,
  p_shift_id uuid,
  p_actual_closing_balance numeric,
  p_closed_by uuid,
  p_notes text
)
RETURNS TABLE (
  reconciliation_id uuid,
  shift_status text,
  expected_balance numeric,
  actual_balance numeric,
  difference_amount numeric,
  requires_approval boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_shift record;
  v_fs record;
  v_expected numeric(12, 2);
  v_actual numeric(12, 2);
  v_diff numeric(12, 2);
  v_next_sub_num int;
  v_needs_approval boolean;
  v_shift_status text;
  v_rec_status text;
  v_rec_id uuid;
  v_policy_id uuid;
  v_appr_id uuid;
BEGIN
  IF p_actual_closing_balance IS NULL OR p_actual_closing_balance < 0 THEN
    RAISE EXCEPTION 'Actual closing balance must be zero or greater' USING ERRCODE = '23514';
  END IF;

  SELECT s.* INTO v_shift
  FROM public.cash_shifts s
  WHERE s.organization_id = p_org_id AND s.id = p_shift_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cash shift not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_shift.status NOT IN ('open', 'discrepancy_rejected') THEN
    RAISE EXCEPTION 'Cash shift cannot be closed/resubmitted in status %', v_shift.status
      USING ERRCODE = '23514';
  END IF;

  SELECT
    COALESCE(fs.cash_difference_approval_threshold, 0.00) AS thresh,
    COALESCE(fs.require_reconciliation_approval_always, false) AS always_approve
  INTO v_fs
  FROM public.organizations o
  LEFT JOIN public.financial_settings fs ON fs.organization_id = o.id
  WHERE o.id = p_org_id;

  v_expected := app_security.compute_cash_shift_expected_balance(p_org_id, p_shift_id);
  v_actual := round(p_actual_closing_balance, 2);
  v_diff := v_actual - v_expected;

  v_needs_approval := COALESCE(v_fs.always_approve, false)
    OR abs(v_diff) > COALESCE(v_fs.thresh, 0.00);

  v_shift_status := CASE WHEN v_needs_approval THEN 'pending_reconciliation' ELSE 'closed' END;
  v_rec_status := CASE WHEN v_needs_approval THEN 'submitted' ELSE 'approved' END;

  SELECT COALESCE(MAX(r.submission_number), 0) + 1 INTO v_next_sub_num
  FROM public.cash_reconciliations r
  WHERE r.cash_shift_id = p_shift_id;

  IF v_needs_approval THEN
    SELECT ap.id INTO v_policy_id
    FROM public.approval_policies ap
    WHERE ap.organization_id = p_org_id
      AND ap.action_code = 'cash_reconciliation.approve'
      AND ap.is_active = true;

    INSERT INTO public.approval_requests (
      organization_id, branch_id, policy_id, request_type,
      entity_type, entity_id, requested_by, status, required_levels,
      request_payload, original_data_snapshot, reason
    ) VALUES (
      p_org_id, v_shift.branch_id, v_policy_id, 'cash_reconciliation.approve',
      'cash_shift', v_shift.id, p_closed_by, 'pending', 1,
      jsonb_build_object(
        'shiftId', v_shift.id,
        'shiftNumber', v_shift.shift_number,
        'expectedBalance', v_expected,
        'actualBalance', v_actual,
        'differenceAmount', v_diff
      ),
      jsonb_build_object(
        'shiftId', v_shift.id,
        'expectedBalance', v_expected,
        'actualBalance', v_actual,
        'differenceAmount', v_diff
      ),
      COALESCE(NULLIF(btrim(p_notes), ''), 'Cash shift reconciliation variance review')
    )
    RETURNING id INTO v_appr_id;
  END IF;

  INSERT INTO public.cash_reconciliations (
    organization_id, branch_id, cash_shift_id, submission_number,
    expected_balance, actual_balance, difference_amount, currency_code,
    status, submitted_by, submission_notes,
    reviewed_by, reviewed_at, review_notes, approval_request_id
  ) VALUES (
    p_org_id, v_shift.branch_id, v_shift.id, v_next_sub_num,
    v_expected, v_actual, v_diff, v_shift.currency_code,
    v_rec_status, p_closed_by, p_notes,
    CASE WHEN NOT v_needs_approval THEN p_closed_by ELSE NULL END,
    CASE WHEN NOT v_needs_approval THEN now() ELSE NULL END,
    CASE WHEN NOT v_needs_approval THEN 'Auto-approved within threshold' ELSE NULL END,
    v_appr_id
  )
  RETURNING id INTO v_rec_id;

  UPDATE public.cash_shifts
  SET status = v_shift_status,
      expected_closing_balance = v_expected,
      actual_closing_balance = v_actual,
      difference_amount = v_diff,
      closed_by = p_closed_by,
      closed_at = CASE WHEN v_shift_status = 'closed' THEN now() ELSE closed_at END,
      closing_notes = p_notes
  WHERE id = v_shift.id;

  IF v_diff <> 0 THEN
    INSERT INTO public.notifications (
      organization_id, branch_id, definition_code,
      entity_type, entity_id, channel, payload, dedupe_key
    )
    SELECT
      p_org_id, v_shift.branch_id, nd.code,
      'cash_shift', v_shift.id, nd.channel,
      jsonb_build_object(
        'shift_number', v_shift.shift_number,
        'expected_balance', v_expected,
        'actual_balance', v_actual,
        'difference_amount', v_diff,
        'currency_code', v_shift.currency_code
      ),
      'cash_shift.discrepancy:' || v_rec_id::text
    FROM public.notification_definitions nd
    WHERE nd.code = 'cash_shift.discrepancy_detected' AND nd.is_active = true
    ON CONFLICT (organization_id, dedupe_key) DO NOTHING;
  END IF;

  INSERT INTO public.notifications (
    organization_id, branch_id, definition_code,
    entity_type, entity_id, channel, payload, dedupe_key
  )
  SELECT
    p_org_id, v_shift.branch_id, nd.code,
    'cash_shift', v_shift.id, nd.channel,
    jsonb_build_object('shift_number', v_shift.shift_number, 'status', v_shift_status, 'difference_amount', v_diff),
    CASE WHEN v_needs_approval THEN 'cash_recon.pending:' ELSE 'cash_shift.closed:' END || v_rec_id::text
  FROM public.notification_definitions nd
  WHERE nd.code = CASE WHEN v_needs_approval THEN 'cash_reconciliation.awaiting_approval' ELSE 'cash_shift.closed' END
    AND nd.is_active = true
  ON CONFLICT (organization_id, dedupe_key) DO NOTHING;

  RETURN QUERY SELECT v_rec_id, v_shift_status, v_expected, v_actual, v_diff, v_needs_approval;
END;
$$;

-- 9. Decide cash reconciliation (approve / reject with SoD) -------------------
CREATE OR REPLACE FUNCTION app_security.decide_cash_reconciliation(
  p_org_id uuid,
  p_reconciliation_id uuid,
  p_decision text,
  p_reviewer_id uuid,
  p_notes text
)
RETURNS TABLE (
  reconciliation_status text,
  shift_status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rec record;
  v_shift record;
  v_next_rec_status text;
  v_next_shift_status text;
BEGIN
  IF p_decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Decision must be approve or reject' USING ERRCODE = '23514';
  END IF;

  SELECT r.* INTO v_rec
  FROM public.cash_reconciliations r
  WHERE r.organization_id = p_org_id AND r.id = p_reconciliation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cash reconciliation not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_rec.status <> 'submitted' THEN
    RAISE EXCEPTION 'Reconciliation already decided (current: %)', v_rec.status
      USING ERRCODE = '23514';
  END IF;

  SELECT s.* INTO v_shift
  FROM public.cash_shifts s
  WHERE s.organization_id = p_org_id AND s.id = v_rec.cash_shift_id
  FOR UPDATE;

  v_next_rec_status := CASE WHEN p_decision = 'approve' THEN 'approved' ELSE 'rejected' END;
  v_next_shift_status := CASE WHEN p_decision = 'approve' THEN 'closed' ELSE 'discrepancy_rejected' END;

  UPDATE public.cash_reconciliations
  SET status = v_next_rec_status,
      reviewed_by = p_reviewer_id,
      reviewed_at = now(),
      review_notes = p_notes
  WHERE id = v_rec.id;

  UPDATE public.cash_shifts
  SET status = v_next_shift_status,
      closed_at = CASE WHEN v_next_shift_status = 'closed' THEN now() ELSE closed_at END
  WHERE id = v_shift.id;

  INSERT INTO public.notifications (
    organization_id, branch_id, definition_code, recipient_user_id,
    entity_type, entity_id, channel, payload, dedupe_key
  )
  SELECT
    p_org_id, v_shift.branch_id, nd.code, v_rec.submitted_by,
    'cash_reconciliation', v_rec.id, nd.channel,
    jsonb_build_object('shift_number', v_shift.shift_number, 'decision', p_decision, 'notes', p_notes),
    'cash_recon.decided:' || v_rec.id::text
  FROM public.notification_definitions nd
  WHERE nd.code = CASE WHEN p_decision = 'approve' THEN 'cash_reconciliation.approved' ELSE 'cash_reconciliation.rejected' END
    AND nd.is_active = true
  ON CONFLICT (organization_id, dedupe_key) DO NOTHING;

  RETURN QUERY SELECT v_next_rec_status, v_next_shift_status;
END;
$$;

-- 10. Generate immutable Invoice + Invoice Item + Payment Receipt atomically --
CREATE OR REPLACE FUNCTION app_security.generate_invoice_and_receipt(
  p_org_id uuid,
  p_payment_id uuid,
  p_actor_id uuid,
  p_correlation_id text DEFAULT NULL
)
RETURNS TABLE (
  invoice_id uuid,
  invoice_number text,
  receipt_id uuid,
  receipt_number text,
  replayed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_pay record;
  v_sub record;
  v_snap record;
  v_org record;
  v_branch record;
  v_member record;
  v_method record;
  v_fs record;
  v_existing_inv record;
  v_existing_rcp record;
  v_recv_name text;
  v_conf_name text;
  v_tax_inclusive boolean := false;
  v_tax_rate numeric(5, 2) := 0.00;
  v_inv_num text;
  v_rcp_num text;
  v_inv_id uuid;
  v_rcp_id uuid;
  v_seller jsonb;
  v_buyer jsonb;
  v_payment_snap jsonb;
BEGIN
  SELECT p.* INTO v_pay
  FROM public.payments p
  WHERE p.organization_id = p_org_id AND p.id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_pay.status <> 'completed' THEN
    RAISE EXCEPTION 'Invoices and receipts can only be issued for completed payments (current: %)', v_pay.status
      USING ERRCODE = '23514';
  END IF;

  -- Idempotent replay return
  SELECT i.id, i.invoice_number INTO v_existing_inv
  FROM public.invoices i
  WHERE i.payment_id = v_pay.id;

  SELECT r.id, r.receipt_number INTO v_existing_rcp
  FROM public.payment_receipts r
  WHERE r.payment_id = v_pay.id;

  IF v_existing_inv.id IS NOT NULL AND v_existing_rcp.id IS NOT NULL THEN
    RETURN QUERY SELECT v_existing_inv.id, v_existing_inv.invoice_number, v_existing_rcp.id, v_existing_rcp.receipt_number, true;
    RETURN;
  END IF;

  SELECT s.* INTO v_sub FROM public.membership_subscriptions s WHERE s.organization_id = p_org_id AND s.id = v_pay.subscription_id;
  SELECT sps.* INTO v_snap FROM public.subscription_plan_snapshots sps WHERE sps.organization_id = p_org_id AND sps.subscription_id = v_sub.id;
  SELECT o.* INTO v_org FROM public.organizations o WHERE o.id = p_org_id;
  SELECT b.* INTO v_branch FROM public.branches b WHERE b.organization_id = p_org_id AND b.id = v_pay.branch_id;
  SELECT m.* INTO v_member FROM public.members m WHERE m.organization_id = p_org_id AND m.id = v_pay.member_id;
  SELECT pm.* INTO v_method FROM public.payment_methods pm WHERE pm.organization_id = p_org_id AND pm.id = v_pay.payment_method_id;
  SELECT fs.* INTO v_fs FROM public.financial_settings fs WHERE fs.organization_id = p_org_id;
  SELECT u.full_name INTO v_recv_name FROM public.app_users u WHERE u.id = v_pay.received_by;
  IF v_pay.verified_by IS NOT NULL THEN
    SELECT u.full_name INTO v_conf_name FROM public.app_users u WHERE u.id = v_pay.verified_by;
  END IF;

  v_tax_rate := COALESCE(v_snap.tax_rate_percent, 0.00);
  -- Mathematically exact parity with membership_subscriptions final_price
  IF v_sub.tax_amount > 0 AND v_sub.final_price = (v_sub.original_price - v_sub.discount_amount) THEN
    v_tax_inclusive := true;
  ELSE
    v_tax_inclusive := false;
  END IF;

  v_seller := jsonb_build_object(
    'organizationId', v_org.id,
    'organizationName', v_org.name,
    'legalName', COALESCE(v_org.legal_name, v_org.name),
    'email', v_org.email::text,
    'phone', v_org.phone,
    'logoUrl', v_org.logo_url,
    'taxRegistrationNumber', v_fs.tax_registration_number,
    'taxOfficeCode', v_fs.tax_office_code,
    'branchId', v_branch.id,
    'branchCode', v_branch.branch_code,
    'branchName', v_branch.name,
    'branchAddress', v_branch.address,
    'branchCity', v_branch.city,
    'branchPhone', v_branch.phone,
    'branchEmail', v_branch.email::text
  );

  v_buyer := jsonb_build_object(
    'memberId', v_member.id,
    'memberNumber', v_member.member_number,
    'fullName', btrim(v_member.first_name || ' ' || v_member.last_name),
    'primaryPhone', v_member.primary_phone,
    'email', v_member.email::text,
    'nationalId', v_member.national_id,
    'address', v_member.address
  );

  v_payment_snap := jsonb_build_object(
    'paymentId', v_pay.id,
    'paymentNumber', v_pay.payment_number,
    'methodCode', v_method.code,
    'methodName', v_method.name,
    'transactionReference', v_pay.transaction_reference,
    'transferBankName', v_pay.transfer_bank_name,
    'transferDate', v_pay.transfer_date,
    'paymentDate', v_pay.payment_date,
    'amount', v_pay.amount,
    'currencyCode', v_pay.currency_code
  );

  IF v_existing_inv.id IS NULL THEN
    v_inv_num := app_security.next_document_number(p_org_id, v_pay.branch_id, 'invoice', now());

    INSERT INTO public.invoices (
      organization_id, branch_id, invoice_number, payment_id, subscription_id, member_id,
      invoice_type, status, issue_date, currency_code,
      subtotal_amount, discount_amount, tax_amount, total_amount, tax_inclusive,
      seller_snapshot, buyer_snapshot, payment_snapshot, issued_by
    ) VALUES (
      p_org_id, v_pay.branch_id, v_inv_num, v_pay.id, v_sub.id, v_member.id,
      'standard', 'issued', now(), v_pay.currency_code,
      v_sub.original_price, v_sub.discount_amount, v_sub.tax_amount, v_sub.final_price, v_tax_inclusive,
      v_seller, v_buyer, v_payment_snap, p_actor_id
    )
    RETURNING id INTO v_inv_id;

    INSERT INTO public.invoice_items (
      organization_id, invoice_id, line_number, item_type, reference_id,
      description, quantity, unit_price, discount_amount, tax_rate_percent, tax_amount, line_total, metadata
    ) VALUES (
      p_org_id, v_inv_id, 1, 'subscription', v_sub.id,
      COALESCE(v_snap.plan_name, 'Membership Subscription') || ' (' || v_sub.subscription_number || ')',
      1.00, v_sub.original_price, v_sub.discount_amount, v_tax_rate, v_sub.tax_amount, v_sub.final_price,
      jsonb_build_object(
        'subscriptionNumber', v_sub.subscription_number,
        'planCode', v_snap.plan_code,
        'planVersionNumber', v_snap.plan_version_number,
        'startDate', v_sub.start_date,
        'endDate', v_sub.end_date,
        'taxInclusive', v_tax_inclusive
      )
    );

    -- Prepare integration-ready e-invoice tracking stub (not submitted in V1)
    INSERT INTO public.external_invoice_integrations (
      organization_id, branch_id, document_type, invoice_id,
      provider_code, submission_status, idempotency_key
    ) VALUES (
      p_org_id, v_pay.branch_id, 'invoice', v_inv_id,
      COALESCE(v_fs.einvoice_provider, 'egypt_eta'), 'not_submitted',
      'eii:invoice:' || v_inv_id::text
    )
    ON CONFLICT (organization_id, idempotency_key) DO NOTHING;

    INSERT INTO public.integration_outbox_events (
      organization_id, branch_id, event_type, aggregate_type, aggregate_id,
      payload, idempotency_key, correlation_id
    ) VALUES (
      p_org_id, v_pay.branch_id, 'invoice.issued', 'invoice', v_inv_id,
      jsonb_build_object('invoiceNumber', v_inv_num, 'paymentId', v_pay.id, 'totalAmount', v_sub.final_price, 'currencyCode', v_pay.currency_code),
      'outbox:invoice.issued:' || v_inv_id::text, p_correlation_id
    )
    ON CONFLICT (organization_id, idempotency_key) DO NOTHING;
  ELSE
    v_inv_id := v_existing_inv.id;
    v_inv_num := v_existing_inv.invoice_number;
  END IF;

  IF v_existing_rcp.id IS NULL THEN
    v_rcp_num := app_security.next_document_number(p_org_id, v_pay.branch_id, 'receipt', now());

    INSERT INTO public.payment_receipts (
      organization_id, branch_id, receipt_number, payment_id, invoice_id, member_id,
      amount, currency_code, payment_method_code, payment_method_name,
      transaction_reference, payment_date, received_by, received_by_name,
      confirmed_by, confirmed_by_name, seller_snapshot, buyer_snapshot, issued_at
    ) VALUES (
      p_org_id, v_pay.branch_id, v_rcp_num, v_pay.id, v_inv_id, v_member.id,
      v_pay.amount, v_pay.currency_code, v_method.code, v_method.name,
      v_pay.transaction_reference, v_pay.payment_date, v_pay.received_by, COALESCE(v_recv_name, 'Staff'),
      v_pay.verified_by, v_conf_name, v_seller, v_buyer, now()
    )
    RETURNING id INTO v_rcp_id;

    INSERT INTO public.integration_outbox_events (
      organization_id, branch_id, event_type, aggregate_type, aggregate_id,
      payload, idempotency_key, correlation_id
    ) VALUES (
      p_org_id, v_pay.branch_id, 'receipt.issued', 'payment_receipt', v_rcp_id,
      jsonb_build_object('receiptNumber', v_rcp_num, 'invoiceId', v_inv_id, 'paymentId', v_pay.id),
      'outbox:receipt.issued:' || v_rcp_id::text, p_correlation_id
    )
    ON CONFLICT (organization_id, idempotency_key) DO NOTHING;
  ELSE
    v_rcp_id := v_existing_rcp.id;
    v_rcp_num := v_existing_rcp.receipt_number;
  END IF;

  INSERT INTO public.financial_transactions (
    organization_id, branch_id, transaction_type, direction,
    amount, currency_code, payment_id, invoice_id, receipt_id, cash_shift_id,
    actor_user_id, correlation_id, idempotency_key, metadata
  ) VALUES (
    p_org_id, v_pay.branch_id, 'payment_received', 'inflow',
    v_pay.amount, v_pay.currency_code, v_pay.id, v_inv_id, v_rcp_id, v_pay.cash_shift_id,
    p_actor_id, p_correlation_id, 'ft_pay:' || v_pay.id::text,
    jsonb_build_object('paymentNumber', v_pay.payment_number, 'invoiceNumber', v_inv_num, 'receiptNumber', v_rcp_num, 'methodCode', v_method.code)
  )
  ON CONFLICT (organization_id, idempotency_key) DO NOTHING;

  RETURN QUERY SELECT v_inv_id, v_inv_num, v_rcp_id, v_rcp_num, false;
END;
$$;

-- 11. Atomic Cash Payment (Shift Validation -> Complete -> Activate -> Docs) --
CREATE OR REPLACE FUNCTION app_security.record_cash_payment_atomic(
  p_org_id uuid,
  p_subscription_id uuid,
  p_cash_shift_id uuid,
  p_amount numeric,
  p_currency_code char(3),
  p_actor_user_id uuid,
  p_notes text,
  p_idempotency_key text,
  p_correlation_id text DEFAULT NULL
)
RETURNS TABLE (
  payment_id uuid,
  payment_number text,
  payment_status text,
  subscription_status text,
  invoice_id uuid,
  invoice_number text,
  receipt_id uuid,
  receipt_number text,
  replayed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing record;
  v_sub record;
  v_method record;
  v_shift record;
  v_emp record;
  v_pay_num text;
  v_pay_id uuid;
  v_comp record;
  v_docs record;
  v_require_shift boolean := true;
BEGIN
  -- Idempotency replay
  SELECT p.* INTO v_existing
  FROM public.payments p
  WHERE p.organization_id = p_org_id AND p.idempotency_key = p_idempotency_key;

  IF FOUND THEN
    SELECT s.status INTO v_sub FROM public.membership_subscriptions s WHERE s.id = v_existing.subscription_id;
    SELECT i.id, i.invoice_number INTO v_docs FROM public.invoices i WHERE i.payment_id = v_existing.id;
    RETURN QUERY
    SELECT
      v_existing.id,
      v_existing.payment_number,
      v_existing.status,
      COALESCE(v_sub.status, 'unknown'),
      i.id,
      i.invoice_number,
      r.id,
      r.receipt_number,
      true
    FROM public.payments p2
    LEFT JOIN public.invoices i ON i.payment_id = p2.id
    LEFT JOIN public.payment_receipts r ON r.payment_id = p2.id
    WHERE p2.id = v_existing.id;
    RETURN;
  END IF;

  SELECT s.* INTO v_sub
  FROM public.membership_subscriptions s
  WHERE s.organization_id = p_org_id AND s.id = p_subscription_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subscription not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_sub.status <> 'pending_payment' THEN
    RAISE EXCEPTION 'Subscription is not awaiting payment (current: %)', v_sub.status
      USING ERRCODE = '23514';
  END IF;

  SELECT pm.* INTO v_method
  FROM public.payment_methods pm
  WHERE pm.organization_id = p_org_id AND pm.code = 'cash' AND pm.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cash payment method is not enabled' USING ERRCODE = '23514';
  END IF;

  SELECT COALESCE(fs.require_open_shift_for_cash, true)
  INTO v_require_shift
  FROM public.organizations o
  LEFT JOIN public.financial_settings fs ON fs.organization_id = o.id
  WHERE o.id = p_org_id;

  IF v_require_shift THEN
    IF p_cash_shift_id IS NULL THEN
      RAISE EXCEPTION 'An active cash register shift is required for cash payments'
        USING ERRCODE = '23514';
    END IF;

    SELECT cs.* INTO v_shift
    FROM public.cash_shifts cs
    WHERE cs.organization_id = p_org_id AND cs.id = p_cash_shift_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Cash shift not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_shift.status <> 'open' THEN
      RAISE EXCEPTION 'Cash shift is not open (current: %)', v_shift.status
        USING ERRCODE = '23514';
    END IF;

    IF v_shift.branch_id <> v_sub.branch_id THEN
      RAISE EXCEPTION 'Cash shift belongs to a different branch than the subscription'
        USING ERRCODE = '23514';
    END IF;

    IF v_shift.currency_code <> v_sub.currency_code THEN
      RAISE EXCEPTION 'Cash shift currency (%) does not match subscription currency (%)',
        v_shift.currency_code, v_sub.currency_code
        USING ERRCODE = '23514';
    END IF;

    SELECT e.user_id INTO v_emp
    FROM public.employees e
    WHERE e.organization_id = p_org_id AND e.id = v_shift.responsible_employee_id;

    IF v_emp.user_id IS DISTINCT FROM p_actor_user_id THEN
      RAISE EXCEPTION 'Only the responsible employee can record cash payments on this shift'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  v_pay_num := app_security.next_document_number(p_org_id, v_sub.branch_id, 'payment', now());

  INSERT INTO public.payments (
    organization_id, payment_number, member_id, subscription_id, branch_id,
    payment_method_id, cash_shift_id, amount, currency_code, status,
    payment_date, received_by, idempotency_key, notes
  ) VALUES (
    p_org_id, v_pay_num, v_sub.member_id, v_sub.id, v_sub.branch_id,
    v_method.id, p_cash_shift_id, round(p_amount, 2), p_currency_code, 'pending',
    now(), p_actor_user_id, p_idempotency_key, p_notes
  )
  RETURNING id INTO v_pay_id;

  SELECT * INTO v_comp
  FROM app_security.complete_payment_and_activate(p_org_id, v_pay_id, p_actor_user_id);

  IF p_cash_shift_id IS NOT NULL THEN
    INSERT INTO public.cash_shift_transactions (
      organization_id, branch_id, register_id, cash_shift_id,
      transaction_type, direction, amount, currency_code,
      reference_type, reference_id, reason, performed_by, idempotency_key
    ) VALUES (
      p_org_id, v_shift.branch_id, v_shift.register_id, v_shift.id,
      'cash_payment', 'in', round(p_amount, 2), p_currency_code,
      'payment', v_pay_id, 'Cash payment ' || v_pay_num, p_actor_user_id,
      'cash_pay:' || v_pay_id::text
    );
  END IF;

  SELECT * INTO v_docs
  FROM app_security.generate_invoice_and_receipt(p_org_id, v_pay_id, p_actor_user_id, p_correlation_id);

  RETURN QUERY SELECT
    v_pay_id, v_pay_num, v_comp.payment_status, v_comp.subscription_status,
    v_docs.invoice_id, v_docs.invoice_number, v_docs.receipt_id, v_docs.receipt_number, false;
END;
$$;

-- 12. Submit Bank Transfer (awaits verification; NO activation, NO invoice) ---
CREATE OR REPLACE FUNCTION app_security.submit_bank_transfer_payment(
  p_org_id uuid,
  p_subscription_id uuid,
  p_amount numeric,
  p_currency_code char(3),
  p_transaction_reference text,
  p_bank_name text,
  p_account_last4 text,
  p_transfer_date date,
  p_proof_storage_path text,
  p_proof_file_name text,
  p_proof_mime_type text,
  p_proof_size_bytes integer,
  p_actor_user_id uuid,
  p_notes text,
  p_idempotency_key text
)
RETURNS TABLE (
  payment_id uuid,
  payment_number text,
  payment_status text,
  replayed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing record;
  v_sub record;
  v_method record;
  v_require_proof boolean := true;
  v_pay_num text;
  v_pay_id uuid;
BEGIN
  SELECT p.* INTO v_existing
  FROM public.payments p
  WHERE p.organization_id = p_org_id AND p.idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN QUERY SELECT v_existing.id, v_existing.payment_number, v_existing.status, true;
    RETURN;
  END IF;

  IF p_transaction_reference IS NULL OR char_length(btrim(p_transaction_reference)) < 3 THEN
    RAISE EXCEPTION 'Bank transfer reference is required' USING ERRCODE = '23514';
  END IF;

  SELECT s.* INTO v_sub
  FROM public.membership_subscriptions s
  WHERE s.organization_id = p_org_id AND s.id = p_subscription_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subscription not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_sub.status <> 'pending_payment' THEN
    RAISE EXCEPTION 'Subscription is not awaiting payment (current: %)', v_sub.status
      USING ERRCODE = '23514';
  END IF;

  SELECT pm.* INTO v_method
  FROM public.payment_methods pm
  WHERE pm.organization_id = p_org_id AND pm.code = 'bank_transfer' AND pm.is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bank transfer payment method is not enabled' USING ERRCODE = '23514';
  END IF;

  SELECT COALESCE(fs.require_transfer_proof, true) INTO v_require_proof
  FROM public.organizations o
  LEFT JOIN public.financial_settings fs ON fs.organization_id = o.id
  WHERE o.id = p_org_id;

  IF v_require_proof AND (p_proof_storage_path IS NULL OR btrim(p_proof_storage_path) = '') THEN
    RAISE EXCEPTION 'Supporting proof upload is required for bank transfers' USING ERRCODE = '23514';
  END IF;

  v_pay_num := app_security.next_document_number(p_org_id, v_sub.branch_id, 'payment', now());

  INSERT INTO public.payments (
    organization_id, payment_number, member_id, subscription_id, branch_id,
    payment_method_id, amount, currency_code, status,
    transaction_reference, transfer_bank_name, transfer_account_last4, transfer_date,
    proof_storage_path, proof_file_name, proof_mime_type, proof_size_bytes,
    submitted_at, payment_date, received_by, idempotency_key, notes
  ) VALUES (
    p_org_id, v_pay_num, v_sub.member_id, v_sub.id, v_sub.branch_id,
    v_method.id, round(p_amount, 2), p_currency_code, 'awaiting_verification',
    btrim(p_transaction_reference), NULLIF(btrim(p_bank_name), ''), NULLIF(btrim(p_account_last4), ''), p_transfer_date,
    p_proof_storage_path, p_proof_file_name, p_proof_mime_type, p_proof_size_bytes,
    now(), now(), p_actor_user_id, p_idempotency_key, p_notes
  )
  RETURNING id INTO v_pay_id;

  INSERT INTO public.notifications (
    organization_id, branch_id, definition_code, member_id,
    entity_type, entity_id, channel, payload, dedupe_key
  )
  SELECT
    p_org_id, v_sub.branch_id, nd.code, v_sub.member_id,
    'payment', v_pay_id, nd.channel,
    jsonb_build_object(
      'payment_number', v_pay_num,
      'subscription_number', v_sub.subscription_number,
      'amount', round(p_amount, 2),
      'currency_code', p_currency_code,
      'transaction_reference', btrim(p_transaction_reference)
    ),
    'payment.transfer_pending:' || v_pay_id::text
  FROM public.notification_definitions nd
  WHERE nd.code = 'payment.transfer_awaiting_verification' AND nd.is_active = true
  ON CONFLICT (organization_id, dedupe_key) DO NOTHING;

  RETURN QUERY SELECT v_pay_id, v_pay_num, 'awaiting_verification'::text, false;
END;
$$;

-- 13. Verify Bank Transfer (SoD -> Complete -> Activate -> Invoice & Receipt) -
CREATE OR REPLACE FUNCTION app_security.verify_bank_transfer_payment(
  p_org_id uuid,
  p_payment_id uuid,
  p_verifier_id uuid,
  p_notes text DEFAULT NULL,
  p_correlation_id text DEFAULT NULL
)
RETURNS TABLE (
  payment_status text,
  subscription_status text,
  invoice_id uuid,
  invoice_number text,
  receipt_id uuid,
  receipt_number text,
  replayed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_pay record;
  v_enforce_sod boolean := true;
  v_comp record;
  v_docs record;
  v_sub_status text;
BEGIN
  SELECT p.* INTO v_pay
  FROM public.payments p
  WHERE p.organization_id = p_org_id AND p.id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found' USING ERRCODE = 'P0002';
  END IF;

  -- Idempotent return if already completed
  IF v_pay.status = 'completed' THEN
    SELECT s.status INTO v_sub_status FROM public.membership_subscriptions s WHERE s.id = v_pay.subscription_id;
    RETURN QUERY
    SELECT v_pay.status, COALESCE(v_sub_status, 'active'), i.id, i.invoice_number, r.id, r.receipt_number, true
    FROM public.payments p2
    LEFT JOIN public.invoices i ON i.payment_id = p2.id
    LEFT JOIN public.payment_receipts r ON r.payment_id = p2.id
    WHERE p2.id = v_pay.id;
    RETURN;
  END IF;

  IF v_pay.status NOT IN ('awaiting_verification', 'pending') THEN
    RAISE EXCEPTION 'Only awaiting_verification payments can be verified (current: %)', v_pay.status
      USING ERRCODE = '23514';
  END IF;

  SELECT COALESCE(fs.enforce_transfer_sod, true) INTO v_enforce_sod
  FROM public.organizations o
  LEFT JOIN public.financial_settings fs ON fs.organization_id = o.id
  WHERE o.id = p_org_id;

  IF v_enforce_sod AND v_pay.received_by = p_verifier_id THEN
    RAISE EXCEPTION 'Separation of duties violation: the employee who recorded this bank transfer cannot confirm it'
      USING ERRCODE = '42501';
  END IF;

  IF p_notes IS NOT NULL AND btrim(p_notes) <> '' THEN
    UPDATE public.payments
    SET notes = COALESCE(notes || E'\n', '') || 'Verification: ' || btrim(p_notes)
    WHERE id = v_pay.id;
  END IF;

  SELECT * INTO v_comp
  FROM app_security.complete_payment_and_activate(p_org_id, v_pay.id, p_verifier_id);

  SELECT * INTO v_docs
  FROM app_security.generate_invoice_and_receipt(p_org_id, v_pay.id, p_verifier_id, p_correlation_id);

  RETURN QUERY SELECT
    v_comp.payment_status, v_comp.subscription_status,
    v_docs.invoice_id, v_docs.invoice_number, v_docs.receipt_id, v_docs.receipt_number, false;
END;
$$;

-- 14. Reject Bank Transfer (SoD, no activation, no invoice/receipt) -----------
CREATE OR REPLACE FUNCTION app_security.reject_bank_transfer_payment(
  p_org_id uuid,
  p_payment_id uuid,
  p_reviewer_id uuid,
  p_reason text
)
RETURNS TABLE (
  payment_status text,
  subscription_status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_pay record;
  v_enforce_sod boolean := true;
  v_sub_status text;
  v_clean_reason text;
BEGIN
  v_clean_reason := btrim(COALESCE(p_reason, ''));
  IF char_length(v_clean_reason) < 3 THEN
    RAISE EXCEPTION 'Rejection reason is required' USING ERRCODE = '23514';
  END IF;

  SELECT p.* INTO v_pay
  FROM public.payments p
  WHERE p.organization_id = p_org_id AND p.id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_pay.status NOT IN ('awaiting_verification', 'pending') THEN
    RAISE EXCEPTION 'Only awaiting_verification payments can be rejected (current: %)', v_pay.status
      USING ERRCODE = '23514';
  END IF;

  SELECT COALESCE(fs.enforce_transfer_sod, true) INTO v_enforce_sod
  FROM public.organizations o
  LEFT JOIN public.financial_settings fs ON fs.organization_id = o.id
  WHERE o.id = p_org_id;

  IF v_enforce_sod AND v_pay.received_by = p_reviewer_id THEN
    RAISE EXCEPTION 'Separation of duties violation: the employee who recorded this bank transfer cannot reject it'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.payments
  SET status = 'rejected',
      failure_reason = v_clean_reason,
      rejection_reason = v_clean_reason,
      rejected_by = p_reviewer_id,
      rejected_at = now(),
      verified_by = p_reviewer_id,
      verified_at = now()
  WHERE id = v_pay.id;

  SELECT s.status INTO v_sub_status FROM public.membership_subscriptions s WHERE s.id = v_pay.subscription_id;

  INSERT INTO public.notifications (
    organization_id, branch_id, definition_code, member_id,
    entity_type, entity_id, channel, payload, dedupe_key
  )
  SELECT
    p_org_id, v_pay.branch_id, nd.code, v_pay.member_id,
    'payment', v_pay.id, nd.channel,
    jsonb_build_object('payment_number', v_pay.payment_number, 'reason', v_clean_reason),
    'payment.rejected:' || v_pay.id::text
  FROM public.notification_definitions nd
  WHERE nd.code = 'payment.transfer_rejected' AND nd.is_active = true
  ON CONFLICT (organization_id, dedupe_key) DO NOTHING;

  RETURN QUERY SELECT 'rejected'::text, COALESCE(v_sub_status, 'pending_payment');
END;
$$;

-- 15. Extended process_payment_refund overload (keeps 10-arg compatible) ------
CREATE OR REPLACE FUNCTION app_security.process_payment_refund(
  p_org_id uuid,
  p_payment_id uuid,
  p_refund_number text,
  p_amount numeric,
  p_currency char(3),
  p_reason text,
  p_reference text,
  p_approval_request_id uuid,
  p_processed_by uuid,
  p_idempotency_key text,
  p_refund_request_id uuid,
  p_cash_shift_id uuid,
  p_payment_method_id uuid
)
RETURNS TABLE (
  refund_id uuid,
  payment_status text,
  subscription_status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_pay record;
  v_sub record;
  v_existing_refund uuid;
  v_new_refund_id uuid;
  v_total_refunded numeric(12, 2);
  v_pay_next_status text;
  v_sub_next_status text;
BEGIN
  IF p_idempotency_key IS NOT NULL THEN
    SELECT r.id INTO v_existing_refund
    FROM public.payment_refunds r
    WHERE r.organization_id = p_org_id AND r.idempotency_key = p_idempotency_key;
    IF v_existing_refund IS NOT NULL THEN
      SELECT p.status INTO v_pay_next_status FROM public.payments p WHERE p.id = p_payment_id;
      SELECT s.status INTO v_sub_next_status
      FROM public.membership_subscriptions s
      JOIN public.payments p ON p.subscription_id = s.id
      WHERE p.id = p_payment_id;
      RETURN QUERY SELECT v_existing_refund, v_pay_next_status, v_sub_next_status;
      RETURN;
    END IF;
  END IF;

  SELECT p.* INTO v_pay
  FROM public.payments p
  WHERE p.organization_id = p_org_id AND p.id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT s.* INTO v_sub
  FROM public.membership_subscriptions s
  WHERE s.organization_id = p_org_id AND s.id = v_pay.subscription_id
  FOR UPDATE;

  INSERT INTO public.payment_refunds (
    organization_id, refund_number, payment_id, subscription_id, branch_id,
    amount, currency_code, reason, reference_number, approval_request_id,
    processed_by, idempotency_key, refund_request_id, cash_shift_id, payment_method_id
  ) VALUES (
    p_org_id, p_refund_number, v_pay.id, v_sub.id, v_pay.branch_id,
    round(p_amount, 2), p_currency, p_reason, p_reference, p_approval_request_id,
    p_processed_by, p_idempotency_key, p_refund_request_id, p_cash_shift_id,
    COALESCE(p_payment_method_id, v_pay.payment_method_id)
  )
  RETURNING id INTO v_new_refund_id;

  SELECT COALESCE(SUM(r.amount), 0) INTO v_total_refunded
  FROM public.payment_refunds r
  WHERE r.payment_id = v_pay.id;

  v_pay_next_status := v_pay.status;
  v_sub_next_status := v_sub.status;

  IF v_total_refunded >= v_pay.amount THEN
    PERFORM set_config('app.allow_refund_transition', 'true', true);
    UPDATE public.payments SET status = 'refunded' WHERE id = v_pay.id;
    PERFORM set_config('app.allow_refund_transition', 'false', true);
    v_pay_next_status := 'refunded';

    IF v_sub.status IN ('scheduled', 'active', 'frozen', 'suspended') THEN
      UPDATE public.membership_subscriptions
      SET payment_status = 'refunded',
          status = 'cancelled',
          status_reason = 'Full payment refunded: ' || p_reason,
          cancelled_at = now(),
          updated_by = p_processed_by
      WHERE id = v_sub.id;

      UPDATE public.subscription_entitlements
      SET status = 'cancelled'
      WHERE organization_id = p_org_id AND subscription_id = v_sub.id AND status IN ('pending', 'active', 'frozen');

      INSERT INTO public.subscription_status_history (
        organization_id, subscription_id, from_status, to_status,
        reason, source, actor_user_id, metadata
      ) VALUES (
        p_org_id, v_sub.id, v_sub.status, 'cancelled',
        p_reason, 'refund', p_processed_by,
        jsonb_build_object('refund_id', v_new_refund_id, 'payment_id', v_pay.id, 'amount', round(p_amount, 2))
      );

      v_sub_next_status := 'cancelled';
    END IF;
  END IF;

  UPDATE public.subscription_cancellation_requests
  SET refund_id = v_new_refund_id,
      status = 'cancellation_pending'
  WHERE organization_id = p_org_id
    AND subscription_id = v_sub.id
    AND status = 'refund_pending';

  INSERT INTO public.notifications (
    organization_id, branch_id, definition_code, member_id,
    entity_type, entity_id, channel, payload, dedupe_key
  )
  SELECT
    p_org_id, v_pay.branch_id, nd.code, v_pay.member_id,
    'payment_refund', v_new_refund_id, nd.channel,
    jsonb_build_object(
      'refund_number', p_refund_number,
      'payment_number', v_pay.payment_number,
      'amount', round(p_amount, 2),
      'currency_code', p_currency,
      'reason', p_reason
    ),
    'payment.refunded:' || v_new_refund_id::text
  FROM public.notification_definitions nd
  WHERE nd.code = 'payment.refunded' AND nd.is_active = true
  ON CONFLICT (organization_id, dedupe_key) DO NOTHING;

  RETURN QUERY SELECT v_new_refund_id, v_pay_next_status, v_sub_next_status;
END;
$$;

-- Keep original 10-arg signature forwarding cleanly
CREATE OR REPLACE FUNCTION app_security.process_payment_refund(
  p_org_id uuid,
  p_payment_id uuid,
  p_refund_number text,
  p_amount numeric,
  p_currency char(3),
  p_reason text,
  p_reference text,
  p_approval_request_id uuid,
  p_processed_by uuid,
  p_idempotency_key text
)
RETURNS TABLE (
  refund_id uuid,
  payment_status text,
  subscription_status text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT * FROM app_security.process_payment_refund(
    p_org_id, p_payment_id, p_refund_number, p_amount, p_currency,
    p_reason, p_reference, p_approval_request_id, p_processed_by, p_idempotency_key,
    NULL::uuid, NULL::uuid, NULL::uuid
  );
$$;

-- 16. Execute Approved Refund Request Atomically (+ Credit Note + Cash Out) --
CREATE OR REPLACE FUNCTION app_security.execute_refund_request_atomic(
  p_org_id uuid,
  p_refund_request_id uuid,
  p_cash_shift_id uuid,
  p_processed_by uuid,
  p_correlation_id text DEFAULT NULL
)
RETURNS TABLE (
  refund_id uuid,
  refund_number text,
  credit_note_id uuid,
  credit_note_number text,
  payment_status text,
  invoice_status text,
  subscription_status text,
  replayed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_req record;
  v_pay record;
  v_sub record;
  v_inv record;
  v_method record;
  v_fs record;
  v_shift record;
  v_emp record;
  v_refund_num text;
  v_ref_res record;
  v_total_refunded numeric(12, 2);
  v_cn_num text;
  v_cn_id uuid;
  v_cn_type text;
  v_inv_next_status text;
  v_prorated_tax numeric(12, 2) := 0.00;
  v_existing_cn record;
BEGIN
  SELECT rr.* INTO v_req
  FROM public.refund_requests rr
  WHERE rr.organization_id = p_org_id AND rr.id = p_refund_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Refund request not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_req.status = 'processed' AND v_req.refund_id IS NOT NULL THEN
    SELECT r.refund_number INTO v_refund_num FROM public.payment_refunds r WHERE r.id = v_req.refund_id;
    SELECT cn.id, cn.credit_note_number INTO v_existing_cn FROM public.credit_notes cn WHERE cn.refund_id = v_req.refund_id;
    RETURN QUERY SELECT
      v_req.refund_id,
      v_refund_num,
      v_existing_cn.id,
      v_existing_cn.credit_note_number,
      (SELECT p.status FROM public.payments p WHERE p.id = v_req.payment_id),
      (SELECT i.status FROM public.invoices i WHERE i.id = v_req.invoice_id),
      (SELECT s.status FROM public.membership_subscriptions s WHERE s.id = v_req.subscription_id),
      true;
    RETURN;
  END IF;

  IF v_req.status <> 'approved' THEN
    RAISE EXCEPTION 'Refund request must be approved before processing (current: %)', v_req.status
      USING ERRCODE = '23514';
  END IF;

  SELECT fs.* INTO v_fs FROM public.financial_settings fs WHERE fs.organization_id = p_org_id;
  IF COALESCE(v_fs.refunds_enabled, true) = false THEN
    RAISE EXCEPTION 'Refunds are disabled by organization policy' USING ERRCODE = '23514';
  END IF;

  SELECT p.* INTO v_pay FROM public.payments p WHERE p.organization_id = p_org_id AND p.id = v_req.payment_id FOR UPDATE;
  SELECT s.* INTO v_sub FROM public.membership_subscriptions s WHERE s.organization_id = p_org_id AND s.id = v_req.subscription_id FOR UPDATE;
  SELECT pm.* INTO v_method FROM public.payment_methods pm WHERE pm.organization_id = p_org_id AND pm.id = v_req.payment_method_id;

  IF v_fs.max_refundable_amount IS NOT NULL AND v_req.requested_amount > v_fs.max_refundable_amount THEN
    RAISE EXCEPTION 'Refund amount exceeds organization maximum (%)', v_fs.max_refundable_amount
      USING ERRCODE = '23514';
  END IF;

  IF v_fs.allow_refund_after_activation = false AND v_sub.activated_at IS NOT NULL THEN
    RAISE EXCEPTION 'Refunds are not permitted after subscription activation' USING ERRCODE = '23514';
  END IF;

  IF v_fs.refund_allowed_days IS NOT NULL AND v_pay.payment_date + (v_fs.refund_allowed_days || ' days')::interval < now() THEN
    RAISE EXCEPTION 'Refund window (% days) has expired', v_fs.refund_allowed_days
      USING ERRCODE = '23514';
  END IF;

  IF v_method.code = 'cash' THEN
    IF COALESCE(v_fs.allow_cash_refund, true) = false THEN
      RAISE EXCEPTION 'Cash refunds are disabled by policy' USING ERRCODE = '23514';
    END IF;
    IF p_cash_shift_id IS NULL THEN
      RAISE EXCEPTION 'An active open cash shift is required for cash refunds' USING ERRCODE = '23514';
    END IF;
    SELECT cs.* INTO v_shift FROM public.cash_shifts cs WHERE cs.organization_id = p_org_id AND cs.id = p_cash_shift_id FOR UPDATE;
    IF NOT FOUND OR v_shift.status <> 'open' THEN
      RAISE EXCEPTION 'Cash shift must be open for cash refunds' USING ERRCODE = '23514';
    END IF;
    IF v_shift.branch_id <> v_pay.branch_id OR v_shift.currency_code <> v_req.currency_code THEN
      RAISE EXCEPTION 'Cash shift branch or currency does not match refund' USING ERRCODE = '23514';
    END IF;
    SELECT e.user_id INTO v_emp FROM public.employees e WHERE e.organization_id = p_org_id AND e.id = v_shift.responsible_employee_id;
    IF v_emp.user_id IS DISTINCT FROM p_processed_by THEN
      RAISE EXCEPTION 'Only the responsible employee can disburse cash refunds on this shift' USING ERRCODE = '42501';
    END IF;
    IF app_security.compute_cash_shift_expected_balance(p_org_id, v_shift.id) < v_req.requested_amount THEN
      RAISE EXCEPTION 'Insufficient cash balance in shift drawer for refund' USING ERRCODE = '23514';
    END IF;
  ELSIF v_method.code = 'bank_transfer' THEN
    IF COALESCE(v_fs.allow_bank_transfer_refund, true) = false THEN
      RAISE EXCEPTION 'Bank transfer refunds are disabled by policy' USING ERRCODE = '23514';
    END IF;
  END IF;

  v_refund_num := app_security.next_document_number(p_org_id, v_pay.branch_id, 'refund', now());

  SELECT * INTO v_ref_res
  FROM app_security.process_payment_refund(
    p_org_id, v_pay.id, v_refund_num, v_req.requested_amount, v_req.currency_code,
    v_req.reason, v_req.reference_number, v_req.approval_request_id, p_processed_by,
    v_req.idempotency_key, v_req.id, p_cash_shift_id, v_req.payment_method_id
  );

  SELECT COALESCE(SUM(r.amount), 0) INTO v_total_refunded
  FROM public.payment_refunds r
  WHERE r.payment_id = v_pay.id;

  IF v_method.code = 'cash' AND p_cash_shift_id IS NOT NULL THEN
    INSERT INTO public.cash_shift_transactions (
      organization_id, branch_id, register_id, cash_shift_id,
      transaction_type, direction, amount, currency_code,
      reference_type, reference_id, reason, performed_by, idempotency_key
    ) VALUES (
      p_org_id, v_shift.branch_id, v_shift.register_id, v_shift.id,
      'cash_refund', 'out', v_req.requested_amount, v_req.currency_code,
      'payment_refund', v_ref_res.refund_id, 'Cash refund ' || v_refund_num, p_processed_by,
      'cash_ref:' || v_ref_res.refund_id::text
    );
  END IF;

  -- Issue Credit Note for EVERY refund (partial or full) when invoice exists
  SELECT i.* INTO v_inv
  FROM public.invoices i
  WHERE i.organization_id = p_org_id AND i.payment_id = v_pay.id
  FOR UPDATE;

  IF FOUND THEN
    v_cn_type := CASE WHEN v_total_refunded >= v_pay.amount THEN 'full_refund' ELSE 'partial_refund' END;
    v_inv_next_status := CASE WHEN v_total_refunded >= v_pay.amount THEN 'refunded' ELSE 'partially_refunded' END;
    IF v_inv.total_amount > 0 AND v_inv.tax_amount > 0 THEN
      v_prorated_tax := round((v_req.requested_amount / v_inv.total_amount) * v_inv.tax_amount, 2);
    END IF;

    v_cn_num := app_security.next_document_number(p_org_id, v_inv.branch_id, 'credit_note', now());

    INSERT INTO public.credit_notes (
      organization_id, branch_id, credit_note_number, invoice_id, payment_id,
      refund_id, member_id, note_type, amount, tax_amount, currency_code,
      reason, seller_snapshot, buyer_snapshot, issued_by
    ) VALUES (
      p_org_id, v_inv.branch_id, v_cn_num, v_inv.id, v_pay.id,
      v_ref_res.refund_id, v_inv.member_id, v_cn_type, v_req.requested_amount, v_prorated_tax, v_req.currency_code,
      v_req.reason, v_inv.seller_snapshot, v_inv.buyer_snapshot, p_processed_by
    )
    RETURNING id INTO v_cn_id;

    PERFORM set_config('app.allow_invoice_status_update', 'true', true);
    UPDATE public.invoices SET status = v_inv_next_status WHERE id = v_inv.id;
    PERFORM set_config('app.allow_invoice_status_update', 'false', true);

    INSERT INTO public.external_invoice_integrations (
      organization_id, branch_id, document_type, credit_note_id,
      provider_code, submission_status, idempotency_key
    ) VALUES (
      p_org_id, v_inv.branch_id, 'credit_note', v_cn_id,
      COALESCE(v_fs.einvoice_provider, 'egypt_eta'), 'not_submitted',
      'eii:credit_note:' || v_cn_id::text
    )
    ON CONFLICT (organization_id, idempotency_key) DO NOTHING;

    INSERT INTO public.integration_outbox_events (
      organization_id, branch_id, event_type, aggregate_type, aggregate_id,
      payload, idempotency_key, correlation_id
    ) VALUES (
      p_org_id, v_inv.branch_id, 'credit_note.issued', 'credit_note', v_cn_id,
      jsonb_build_object('creditNoteNumber', v_cn_num, 'invoiceId', v_inv.id, 'refundId', v_ref_res.refund_id, 'amount', v_req.requested_amount),
      'outbox:credit_note.issued:' || v_cn_id::text, p_correlation_id
    )
    ON CONFLICT (organization_id, idempotency_key) DO NOTHING;
  END IF;

  INSERT INTO public.financial_transactions (
    organization_id, branch_id, transaction_type, direction,
    amount, currency_code, payment_id, invoice_id, refund_id, credit_note_id, cash_shift_id,
    actor_user_id, correlation_id, idempotency_key, metadata
  ) VALUES (
    p_org_id, v_pay.branch_id, 'refund_issued', 'outflow',
    v_req.requested_amount, v_req.currency_code, v_pay.id, v_inv.id, v_ref_res.refund_id, v_cn_id, p_cash_shift_id,
    p_processed_by, p_correlation_id, 'ft_ref:' || v_ref_res.refund_id::text,
    jsonb_build_object('refundNumber', v_refund_num, 'creditNoteNumber', v_cn_num, 'reason', v_req.reason)
  )
  ON CONFLICT (organization_id, idempotency_key) DO NOTHING;

  UPDATE public.refund_requests
  SET status = 'processed',
      cash_shift_id = COALESCE(p_cash_shift_id, cash_shift_id),
      refund_id = v_ref_res.refund_id,
      processed_by = p_processed_by,
      processed_at = now()
  WHERE id = v_req.id;

  RETURN QUERY SELECT
    v_ref_res.refund_id, v_refund_num, v_cn_id, v_cn_num,
    v_ref_res.payment_status, v_inv_next_status, v_ref_res.subscription_status, false;
END;
$$;

-- 17. Controlled Invoice Void (issues invoice_void credit note) ---------------
CREATE OR REPLACE FUNCTION app_security.void_invoice_atomic(
  p_org_id uuid,
  p_invoice_id uuid,
  p_actor_id uuid,
  p_reason text,
  p_correlation_id text DEFAULT NULL
)
RETURNS TABLE (
  invoice_status text,
  credit_note_id uuid,
  credit_note_number text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_inv record;
  v_fs record;
  v_cn_num text;
  v_cn_id uuid;
  v_clean_reason text;
BEGIN
  v_clean_reason := btrim(COALESCE(p_reason, ''));
  IF char_length(v_clean_reason) < 3 THEN
    RAISE EXCEPTION 'Void reason is required' USING ERRCODE = '23514';
  END IF;

  SELECT i.* INTO v_inv
  FROM public.invoices i
  WHERE i.organization_id = p_org_id AND i.id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_inv.status <> 'issued' THEN
    RAISE EXCEPTION 'Only issued invoices without full refund/void can be voided (current: %)', v_inv.status
      USING ERRCODE = '23514';
  END IF;

  SELECT fs.* INTO v_fs FROM public.financial_settings fs WHERE fs.organization_id = p_org_id;
  v_cn_num := app_security.next_document_number(p_org_id, v_inv.branch_id, 'credit_note', now());

  INSERT INTO public.credit_notes (
    organization_id, branch_id, credit_note_number, invoice_id, payment_id,
    member_id, note_type, amount, tax_amount, currency_code,
    reason, seller_snapshot, buyer_snapshot, issued_by
  ) VALUES (
    p_org_id, v_inv.branch_id, v_cn_num, v_inv.id, v_inv.payment_id,
    v_inv.member_id, 'invoice_void', v_inv.total_amount, v_inv.tax_amount, v_inv.currency_code,
    v_clean_reason, v_inv.seller_snapshot, v_inv.buyer_snapshot, p_actor_id
  )
  RETURNING id INTO v_cn_id;

  PERFORM set_config('app.allow_invoice_status_update', 'true', true);
  UPDATE public.invoices
  SET status = 'voided',
      voided_by = p_actor_id,
      voided_at = now(),
      void_reason = v_clean_reason
  WHERE id = v_inv.id;
  PERFORM set_config('app.allow_invoice_status_update', 'false', true);

  INSERT INTO public.financial_transactions (
    organization_id, branch_id, transaction_type, direction,
    amount, currency_code, payment_id, invoice_id, credit_note_id,
    actor_user_id, correlation_id, idempotency_key, metadata
  ) VALUES (
    p_org_id, v_inv.branch_id, 'invoice_voided', 'neutral',
    v_inv.total_amount, v_inv.currency_code, v_inv.payment_id, v_inv.id, v_cn_id,
    p_actor_id, p_correlation_id, 'ft_void:' || v_inv.id::text,
    jsonb_build_object('invoiceNumber', v_inv.invoice_number, 'creditNoteNumber', v_cn_num, 'reason', v_clean_reason)
  )
  ON CONFLICT (organization_id, idempotency_key) DO NOTHING;

  INSERT INTO public.integration_outbox_events (
    organization_id, branch_id, event_type, aggregate_type, aggregate_id,
    payload, idempotency_key, correlation_id
  ) VALUES (
    p_org_id, v_inv.branch_id, 'invoice.voided', 'invoice', v_inv.id,
    jsonb_build_object('invoiceNumber', v_inv.invoice_number, 'creditNoteNumber', v_cn_num, 'reason', v_clean_reason),
    'outbox:invoice.voided:' || v_inv.id::text, p_correlation_id
  )
  ON CONFLICT (organization_id, idempotency_key) DO NOTHING;

  RETURN QUERY SELECT 'voided'::text, v_cn_id, v_cn_num;
END;
$$;

-- Strict execution lockdown ---------------------------------------------------
REVOKE ALL ON FUNCTION app_security.compute_cash_shift_expected_balance(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.open_cash_shift(uuid, uuid, uuid, uuid, uuid, numeric, char, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.record_cash_shift_movement(uuid, uuid, text, text, numeric, text, uuid, uuid, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.close_cash_shift_and_submit_reconciliation(uuid, uuid, numeric, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.decide_cash_reconciliation(uuid, uuid, text, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.generate_invoice_and_receipt(uuid, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.record_cash_payment_atomic(uuid, uuid, uuid, numeric, char, uuid, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.submit_bank_transfer_payment(uuid, uuid, numeric, char, text, text, text, date, text, text, text, integer, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.verify_bank_transfer_payment(uuid, uuid, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.reject_bank_transfer_payment(uuid, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.process_payment_refund(uuid, uuid, text, numeric, char, text, text, uuid, uuid, text, uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.process_payment_refund(uuid, uuid, text, numeric, char, text, text, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.execute_refund_request_atomic(uuid, uuid, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.void_invoice_atomic(uuid, uuid, uuid, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION app_security.compute_cash_shift_expected_balance(uuid, uuid) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.open_cash_shift(uuid, uuid, uuid, uuid, uuid, numeric, char, text, text) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.record_cash_shift_movement(uuid, uuid, text, text, numeric, text, uuid, uuid, uuid, text, text) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.close_cash_shift_and_submit_reconciliation(uuid, uuid, numeric, uuid, text) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.decide_cash_reconciliation(uuid, uuid, text, uuid, text) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.generate_invoice_and_receipt(uuid, uuid, uuid, text) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.record_cash_payment_atomic(uuid, uuid, uuid, numeric, char, uuid, text, text, text) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.submit_bank_transfer_payment(uuid, uuid, numeric, char, text, text, text, date, text, text, text, integer, uuid, text, text) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.verify_bank_transfer_payment(uuid, uuid, uuid, text, text) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.reject_bank_transfer_payment(uuid, uuid, uuid, text) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.process_payment_refund(uuid, uuid, text, numeric, char, text, text, uuid, uuid, text, uuid, uuid, uuid) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.process_payment_refund(uuid, uuid, text, numeric, char, text, text, uuid, uuid, text) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.execute_refund_request_atomic(uuid, uuid, uuid, uuid, text) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.void_invoice_atomic(uuid, uuid, uuid, text, text) TO service_role, postgres;

COMMIT;
