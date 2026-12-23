-- =============================================================================
-- Migration 20261224000400: Atomic Entitlement, Branch Access, Freeze,
--   Payment, Refund & Cron Functions (app_security private schema)
-- =============================================================================

BEGIN;

-- 1. Helper: compute period end exclusive for a given start/policy/anchor -----
CREATE OR REPLACE FUNCTION app_security.compute_entitlement_period_end(
  p_period_start date,
  p_reset_policy text,
  p_reset_anchor text,
  p_max_end_exclusive date
)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_end date;
  v_dow int;
BEGIN
  IF p_reset_policy = 'never' THEN
    RETURN p_max_end_exclusive;
  ELSIF p_reset_policy = 'daily' THEN
    v_end := p_period_start + 1;
  ELSIF p_reset_policy = 'weekly' THEN
    IF p_reset_anchor = 'calendar' THEN
      -- ISO week boundary (Monday = 1 .. Sunday = 7)
      v_dow := EXTRACT(ISODOW FROM p_period_start)::int;
      v_end := p_period_start + (8 - v_dow);
    ELSE
      v_end := p_period_start + 7;
    END IF;
  ELSIF p_reset_policy = 'monthly' THEN
    IF p_reset_anchor = 'calendar' THEN
      v_end := (date_trunc('month', p_period_start::timestamp) + interval '1 month')::date;
    ELSE
      v_end := (p_period_start::timestamp + interval '1 month')::date;
    END IF;
  ELSE
    v_end := p_max_end_exclusive;
  END IF;

  IF v_end <= p_period_start THEN
    v_end := p_period_start + 1;
  END IF;

  RETURN LEAST(v_end, p_max_end_exclusive);
END;
$$;

-- 2. Materialize effective branch access (ALLOWED + DENIED rows) --------------
CREATE OR REPLACE FUNCTION app_security.materialize_subscription_branch_access(
  p_org_id uuid,
  p_subscription_id uuid,
  p_actor_id uuid DEFAULT NULL,
  p_reset_overrides boolean DEFAULT false,
  p_reason text DEFAULT 'Materialized effective branch access'
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sub record;
  v_member record;
  v_org_mode text;
  v_plan_mode text;
  v_allowed_ids uuid[];
  v_home_branch_id uuid;
  v_branch record;
  v_access_type text;
  v_source_type text;
  v_existing record;
  v_count int := 0;
  v_valid_from date;
  v_valid_until date;
BEGIN
  SELECT s.* INTO v_sub
  FROM public.membership_subscriptions s
  WHERE s.organization_id = p_org_id AND s.id = p_subscription_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subscription not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT m.id, m.registration_branch_id INTO v_member
  FROM public.members m
  WHERE m.organization_id = p_org_id AND m.id = v_sub.member_id;

  SELECT COALESCE(ms.multi_branch_access_mode, 'all_branches') INTO v_org_mode
  FROM public.membership_settings ms
  WHERE ms.organization_id = p_org_id;
  v_org_mode := COALESCE(v_org_mode, 'all_branches');

  v_plan_mode := COALESCE(v_sub.plan_snapshot->>'branchAvailabilityMode', 'all_branches');
  SELECT COALESCE(array_agg(x::uuid), ARRAY[]::uuid[]) INTO v_allowed_ids
  FROM jsonb_array_elements_text(COALESCE(v_sub.plan_snapshot->'allowedBranchIds', '[]'::jsonb)) AS x;

  v_home_branch_id := COALESCE(v_member.registration_branch_id, v_sub.branch_id);
  v_valid_from := v_sub.start_date;
  v_valid_until := v_sub.end_date + 1;

  FOR v_branch IN
    SELECT b.id FROM public.branches b
    WHERE b.organization_id = p_org_id AND b.status = 'active'
  LOOP
    -- Preserve explicit admin overrides unless reset requested
    SELECT sba.* INTO v_existing
    FROM public.subscription_branch_access sba
    WHERE sba.subscription_id = v_sub.id AND sba.branch_id = v_branch.id;

    IF FOUND AND v_existing.source_type = 'override' AND NOT p_reset_overrides THEN
      UPDATE public.subscription_branch_access
      SET valid_from = v_valid_from,
          valid_until_exclusive = v_valid_until,
          updated_by = COALESCE(p_actor_id, updated_by)
      WHERE id = v_existing.id;
      v_count := v_count + 1;
      CONTINUE;
    END IF;

    -- Precedence: Gym policy ceiling -> Plan branch policy
    IF v_org_mode = 'home_branch_only' AND v_branch.id <> v_home_branch_id THEN
      v_access_type := 'denied';
      v_source_type := 'gym_policy';
    ELSIF v_plan_mode = 'home_branch_only' AND v_branch.id <> v_home_branch_id THEN
      v_access_type := 'denied';
      v_source_type := 'plan';
    ELSIF v_plan_mode = 'selected_branches' AND NOT (v_branch.id = ANY(v_allowed_ids)) THEN
      v_access_type := 'denied';
      v_source_type := 'plan';
    ELSE
      v_access_type := 'allowed';
      v_source_type := 'plan';
    END IF;

    INSERT INTO public.subscription_branch_access (
      organization_id, subscription_id, branch_id, access_type, source_type,
      valid_from, valid_until_exclusive, reason, updated_by
    ) VALUES (
      p_org_id, v_sub.id, v_branch.id, v_access_type, v_source_type,
      v_valid_from, v_valid_until, p_reason, p_actor_id
    )
    ON CONFLICT (subscription_id, branch_id) DO UPDATE SET
      access_type = EXCLUDED.access_type,
      source_type = EXCLUDED.source_type,
      valid_from = EXCLUDED.valid_from,
      valid_until_exclusive = EXCLUDED.valid_until_exclusive,
      reason = EXCLUDED.reason,
      override_by = NULL,
      updated_by = EXCLUDED.updated_by;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

-- 3. Generate operational entitlements + initial period balances idempotently -
CREATE OR REPLACE FUNCTION app_security.generate_subscription_entitlements(
  p_org_id uuid,
  p_subscription_id uuid,
  p_actor_id uuid DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sub record;
  v_snap record;
  v_bt record;
  v_pb record;
  v_limit_type text;
  v_raw_val text;
  v_qty int;
  v_reset_policy text;
  v_reset_anchor text;
  v_carry_policy text;
  v_carry_limit int;
  v_freeze_behavior text;
  v_ent_id uuid;
  v_ent_status text;
  v_valid_from date;
  v_valid_until date;
  v_period_end date;
  v_created int := 0;
BEGIN
  SELECT s.* INTO v_sub
  FROM public.membership_subscriptions s
  WHERE s.organization_id = p_org_id AND s.id = p_subscription_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subscription not found' USING ERRCODE = 'P0002';
  END IF;

  v_valid_from := v_sub.start_date;
  v_valid_until := v_sub.end_date + 1;
  v_ent_status := CASE
    WHEN v_sub.status = 'active' THEN 'active'
    WHEN v_sub.status = 'frozen' THEN 'frozen'
    WHEN v_sub.status = 'scheduled' THEN 'pending'
    WHEN v_sub.status = 'expired' THEN 'expired'
    WHEN v_sub.status = 'cancelled' THEN 'cancelled'
    ELSE 'pending'
  END;

  FOR v_snap IN
    SELECT sbs.* FROM public.subscription_benefit_snapshots sbs
    WHERE sbs.organization_id = p_org_id
      AND sbs.subscription_id = v_sub.id
      AND sbs.is_enabled = true
  LOOP
    SELECT bt.* INTO v_bt
    FROM public.membership_benefit_types bt
    WHERE bt.id = v_snap.benefit_type_id;

    SELECT pb.* INTO v_pb
    FROM public.membership_plan_benefits pb
    WHERE pb.organization_id = p_org_id
      AND pb.plan_id = v_sub.plan_id
      AND pb.benefit_type_id = v_snap.benefit_type_id;

    v_raw_val := v_snap.config_value->>'value';
    v_limit_type := COALESCE(v_pb.limit_type, v_bt.default_limit_type, 'limited');
    v_reset_policy := COALESCE(v_pb.reset_policy, v_bt.default_reset_policy, 'never');
    v_reset_anchor := COALESCE(v_pb.reset_anchor, v_bt.default_reset_anchor, 'subscription');
    v_carry_policy := COALESCE(v_pb.carry_forward_policy, v_bt.default_carry_forward_policy, 'none');
    v_carry_limit := COALESCE(v_pb.carry_forward_limit, v_bt.default_carry_forward_limit);
    v_freeze_behavior := COALESCE(v_pb.freeze_behavior, v_bt.default_freeze_behavior, 'pause_validity');

    IF v_snap.value_type = 'boolean' OR v_snap.value_type = 'branch_list' THEN
      v_limit_type := 'boolean';
      v_qty := NULL;
    ELSIF v_limit_type = 'unlimited' THEN
      v_qty := NULL;
    ELSE
      IF v_raw_val IS NOT NULL AND v_raw_val ~ '^\d+$' THEN
        v_qty := v_raw_val::int;
        -- Treat 0 on daily_visit_limit as explicit unlimited
        IF v_snap.benefit_code = 'daily_visit_limit' AND v_qty = 0 THEN
          v_limit_type := 'unlimited';
          v_qty := NULL;
        ELSE
          v_limit_type := 'limited';
        END IF;
      ELSE
        v_limit_type := 'unlimited';
        v_qty := NULL;
      END IF;
    END IF;

    INSERT INTO public.subscription_entitlements (
      organization_id, subscription_id, plan_entitlement_id, entitlement_definition_id,
      entitlement_code_snapshot, entitlement_name_snapshot, value_type_snapshot,
      limit_type, total_quantity, valid_from, valid_until_exclusive,
      reset_policy, reset_anchor, carry_forward_policy, carry_forward_limit,
      freeze_behavior, rules_snapshot, status
    ) VALUES (
      p_org_id, v_sub.id, v_pb.id, v_snap.benefit_type_id,
      v_snap.benefit_code, v_snap.benefit_name, v_snap.value_type,
      v_limit_type, v_qty, v_valid_from, v_valid_until,
      v_reset_policy, v_reset_anchor, v_carry_policy, v_carry_limit,
      v_freeze_behavior, COALESCE(v_pb.rules_json, '{}'::jsonb) || v_snap.config_value, v_ent_status
    )
    ON CONFLICT (subscription_id, entitlement_code_snapshot) DO UPDATE SET
      status = EXCLUDED.status
    RETURNING id INTO v_ent_id;

    IF v_limit_type = 'limited' THEN
      v_period_end := app_security.compute_entitlement_period_end(
        v_valid_from, v_reset_policy, v_reset_anchor, v_valid_until
      );

      INSERT INTO public.subscription_entitlement_balances (
        organization_id, entitlement_id, period_start, period_end_exclusive,
        granted_quantity, reserved_quantity, consumed_quantity, adjusted_quantity
      ) VALUES (
        p_org_id, v_ent_id, v_valid_from, v_period_end,
        COALESCE(v_qty, 0), 0, 0, 0
      )
      ON CONFLICT (entitlement_id, period_start) DO NOTHING;

      IF FOUND AND COALESCE(v_qty, 0) > 0 THEN
        INSERT INTO public.entitlement_usage_ledger (
          organization_id, branch_id, subscription_id, member_id,
          benefit_type_id, benefit_code, delta, source_type, source_id,
          idempotency_key, reason, actor_user_id, entitlement_id,
          operation_type, quantity, reference_type, reference_id,
          period_start, period_end_exclusive, performed_by
        ) VALUES (
          p_org_id, v_sub.branch_id, v_sub.id, v_sub.member_id,
          v_snap.benefit_type_id, v_snap.benefit_code, v_qty, 'subscription_activation', v_sub.id,
          'grant:' || v_ent_id::text || ':' || v_valid_from::text,
          'Initial entitlement grant on subscription activation',
          p_actor_id, v_ent_id,
          'grant', v_qty, 'subscription', v_sub.id,
          v_valid_from, v_period_end, p_actor_id
        )
        ON CONFLICT (organization_id, idempotency_key) DO NOTHING;
      END IF;
    END IF;

    v_created := v_created + 1;
  END LOOP;

  RETURN v_created;
END;
$$;

-- 4. Atomic, concurrency-safe entitlement balance operation -------------------
CREATE OR REPLACE FUNCTION app_security.apply_entitlement_operation(
  p_org_id uuid,
  p_entitlement_id uuid,
  p_branch_id uuid,
  p_operation_type text,
  p_quantity integer,
  p_source_type text,
  p_reference_type text,
  p_reference_id uuid,
  p_idempotency_key text,
  p_period_date date DEFAULT NULL,
  p_actor_id uuid DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_adjustment_reference text DEFAULT NULL,
  p_approved_by uuid DEFAULT NULL,
  p_approved_at timestamptz DEFAULT NULL,
  p_reversed_entry_id uuid DEFAULT NULL,
  p_delta_sign integer DEFAULT NULL
)
RETURNS TABLE (
  ledger_id uuid,
  balance_id uuid,
  available_after integer,
  replayed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing record;
  v_ent record;
  v_sub record;
  v_bal record;
  v_date date;
  v_delta int;
  v_new_granted int;
  v_new_reserved int;
  v_new_consumed int;
  v_new_adjusted int;
  v_available int;
  v_ledger_id uuid;
  v_new_end date;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be a positive integer' USING ERRCODE = '23514';
  END IF;

  IF p_operation_type NOT IN ('grant', 'reserve', 'consume', 'release', 'adjustment', 'reversal', 'expire') THEN
    RAISE EXCEPTION 'Unsupported entitlement operation: %', p_operation_type USING ERRCODE = '23514';
  END IF;

  IF p_operation_type = 'adjustment' AND (p_reason IS NULL OR char_length(btrim(p_reason)) < 3) THEN
    RAISE EXCEPTION 'Manual adjustment requires a reason' USING ERRCODE = '23514';
  END IF;

  -- Idempotency replay check
  SELECT l.id INTO v_existing
  FROM public.entitlement_usage_ledger l
  WHERE l.organization_id = p_org_id
    AND l.idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN QUERY
    SELECT v_existing.id, NULL::uuid, NULL::integer, true;
    RETURN;
  END IF;

  SELECT e.* INTO v_ent
  FROM public.subscription_entitlements e
  WHERE e.organization_id = p_org_id AND e.id = p_entitlement_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subscription entitlement not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT s.* INTO v_sub
  FROM public.membership_subscriptions s
  WHERE s.organization_id = p_org_id AND s.id = v_ent.subscription_id;

  IF p_operation_type IN ('reserve', 'consume') THEN
    IF v_ent.status <> 'active' THEN
      RAISE EXCEPTION 'Entitlement is not active (current: %)', v_ent.status USING ERRCODE = '23514';
    END IF;
    IF v_sub.status <> 'active' THEN
      RAISE EXCEPTION 'Subscription is not active (current: %)', v_sub.status USING ERRCODE = '23514';
    END IF;
  END IF;

  v_date := COALESCE(p_period_date, app_security.branch_local_today(p_org_id, p_branch_id));

  IF p_operation_type IN ('reserve', 'consume') THEN
    IF v_date < v_ent.valid_from OR v_date >= v_ent.valid_until_exclusive THEN
      RAISE EXCEPTION 'Entitlement is not valid on %', v_date USING ERRCODE = '23514';
    END IF;
  END IF;

  -- Handle unlimited entitlements cleanly (ledger recorded, no finite balance cap)
  IF v_ent.limit_type = 'unlimited' THEN
    v_delta := CASE
      WHEN p_operation_type IN ('reserve', 'consume', 'expire') THEN -p_quantity
      WHEN p_operation_type = 'adjustment' THEN COALESCE(p_delta_sign, 1) * p_quantity
      ELSE p_quantity
    END;

    INSERT INTO public.entitlement_usage_ledger (
      organization_id, branch_id, subscription_id, member_id,
      benefit_type_id, benefit_code, delta, source_type, source_id,
      idempotency_key, reason, actor_user_id, entitlement_id,
      operation_type, quantity, reference_type, reference_id,
      performed_by, adjustment_reason, adjustment_reference,
      approved_by, approved_at, reversed_entry_id
    ) VALUES (
      p_org_id, p_branch_id, v_sub.id, v_sub.member_id,
      v_ent.entitlement_definition_id, v_ent.entitlement_code_snapshot, v_delta, p_source_type, p_reference_id,
      p_idempotency_key, p_reason, p_actor_id, v_ent.id,
      p_operation_type, p_quantity, p_reference_type, p_reference_id,
      p_actor_id, CASE WHEN p_operation_type = 'adjustment' THEN p_reason ELSE NULL END,
      p_adjustment_reference, p_approved_by, p_approved_at, p_reversed_entry_id
    )
    RETURNING id INTO v_ledger_id;

    RETURN QUERY SELECT v_ledger_id, NULL::uuid, NULL::integer, false;
    RETURN;
  END IF;

  IF v_ent.limit_type <> 'limited' THEN
    RAISE EXCEPTION 'Boolean entitlements cannot be balance-adjusted' USING ERRCODE = '23514';
  END IF;

  -- Locate balance period row (with row lock)
  SELECT b.* INTO v_bal
  FROM public.subscription_entitlement_balances b
  WHERE b.organization_id = p_org_id
    AND b.entitlement_id = v_ent.id
    AND v_date >= b.period_start
    AND v_date < b.period_end_exclusive
  FOR UPDATE;

  IF NOT FOUND THEN
    -- Create period bucket if within entitlement validity
    IF v_date < v_ent.valid_from OR v_date >= v_ent.valid_until_exclusive THEN
      -- Fall back to latest period for release/reversal/adjustment
      SELECT b.* INTO v_bal
      FROM public.subscription_entitlement_balances b
      WHERE b.organization_id = p_org_id AND b.entitlement_id = v_ent.id
      ORDER BY b.period_start DESC
      LIMIT 1
      FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'No balance period found for entitlement' USING ERRCODE = 'P0002';
      END IF;
    ELSE
      v_new_end := app_security.compute_entitlement_period_end(
        v_date, v_ent.reset_policy, v_ent.reset_anchor, v_ent.valid_until_exclusive
      );
      INSERT INTO public.subscription_entitlement_balances (
        organization_id, entitlement_id, period_start, period_end_exclusive,
        granted_quantity, reserved_quantity, consumed_quantity, adjusted_quantity
      ) VALUES (
        p_org_id, v_ent.id, v_date, v_new_end, COALESCE(v_ent.total_quantity, 0), 0, 0, 0
      )
      ON CONFLICT (entitlement_id, period_start) DO NOTHING;

      SELECT b.* INTO v_bal
      FROM public.subscription_entitlement_balances b
      WHERE b.organization_id = p_org_id
        AND b.entitlement_id = v_ent.id
        AND v_date >= b.period_start
        AND v_date < b.period_end_exclusive
      FOR UPDATE;
    END IF;
  END IF;

  v_new_granted := v_bal.granted_quantity;
  v_new_reserved := v_bal.reserved_quantity;
  v_new_consumed := v_bal.consumed_quantity;
  v_new_adjusted := v_bal.adjusted_quantity;

  IF p_operation_type = 'grant' THEN
    v_new_granted := v_new_granted + p_quantity;
    v_delta := p_quantity;
  ELSIF p_operation_type = 'reserve' THEN
    IF (v_new_granted + v_new_adjusted - v_new_reserved - v_new_consumed) < p_quantity THEN
      RAISE EXCEPTION 'Insufficient entitlement balance available' USING ERRCODE = '23514';
    END IF;
    v_new_reserved := v_new_reserved + p_quantity;
    v_delta := -p_quantity;
  ELSIF p_operation_type = 'consume' THEN
    -- If converting an existing reservation, decrement reserved; otherwise consume directly from available
    IF p_source_type = 'guest_pass' OR p_reversed_entry_id IS NOT NULL OR p_delta_sign = 0 THEN
      IF v_new_reserved < p_quantity THEN
        RAISE EXCEPTION 'Insufficient reserved balance to consume' USING ERRCODE = '23514';
      END IF;
      v_new_reserved := v_new_reserved - p_quantity;
      v_new_consumed := v_new_consumed + p_quantity;
      v_delta := -p_quantity;
    ELSE
      IF (v_new_granted + v_new_adjusted - v_new_reserved - v_new_consumed) < p_quantity THEN
        RAISE EXCEPTION 'Insufficient entitlement balance available' USING ERRCODE = '23514';
      END IF;
      v_new_consumed := v_new_consumed + p_quantity;
      v_delta := -p_quantity;
    END IF;
  ELSIF p_operation_type = 'release' THEN
    IF v_new_reserved < p_quantity THEN
      RAISE EXCEPTION 'Cannot release more than reserved balance' USING ERRCODE = '23514';
    END IF;
    v_new_reserved := v_new_reserved - p_quantity;
    v_delta := p_quantity;
  ELSIF p_operation_type = 'adjustment' THEN
    v_delta := COALESCE(p_delta_sign, 1) * p_quantity;
    v_new_adjusted := v_new_adjusted + v_delta;
    IF (v_new_granted + v_new_adjusted) < (v_new_reserved + v_new_consumed) THEN
      RAISE EXCEPTION 'Adjustment would result in a negative available balance' USING ERRCODE = '23514';
    END IF;
  ELSIF p_operation_type = 'reversal' THEN
    IF v_new_consumed < p_quantity THEN
      RAISE EXCEPTION 'Cannot reverse more than consumed quantity' USING ERRCODE = '23514';
    END IF;
    v_new_consumed := v_new_consumed - p_quantity;
    v_delta := p_quantity;
  ELSIF p_operation_type = 'expire' THEN
    v_delta := -p_quantity;
    v_new_adjusted := v_new_adjusted - p_quantity;
    IF (v_new_granted + v_new_adjusted) < (v_new_reserved + v_new_consumed) THEN
      RAISE EXCEPTION 'Expire quantity exceeds unused balance' USING ERRCODE = '23514';
    END IF;
  END IF;

  UPDATE public.subscription_entitlement_balances
  SET granted_quantity = v_new_granted,
      reserved_quantity = v_new_reserved,
      consumed_quantity = v_new_consumed,
      adjusted_quantity = v_new_adjusted
  WHERE id = v_bal.id;

  v_available := v_new_granted + v_new_adjusted - v_new_reserved - v_new_consumed;

  INSERT INTO public.entitlement_usage_ledger (
    organization_id, branch_id, subscription_id, member_id,
    benefit_type_id, benefit_code, delta, source_type, source_id,
    idempotency_key, reason, actor_user_id, entitlement_id,
    operation_type, quantity, reference_type, reference_id,
    period_start, period_end_exclusive, performed_by,
    adjustment_reason, adjustment_reference, approved_by, approved_at, reversed_entry_id
  ) VALUES (
    p_org_id, p_branch_id, v_sub.id, v_sub.member_id,
    v_ent.entitlement_definition_id, v_ent.entitlement_code_snapshot, v_delta, p_source_type, p_reference_id,
    p_idempotency_key, p_reason, p_actor_id, v_ent.id,
    p_operation_type, p_quantity, p_reference_type, p_reference_id,
    v_bal.period_start, v_bal.period_end_exclusive, p_actor_id,
    CASE WHEN p_operation_type = 'adjustment' THEN p_reason ELSE NULL END,
    p_adjustment_reference, p_approved_by, p_approved_at, p_reversed_entry_id
  )
  RETURNING id INTO v_ledger_id;

  RETURN QUERY SELECT v_ledger_id, v_bal.id, v_available, false;
END;
$$;

-- 5. Apply per-entitlement freeze/resume adjustments atomically ---------------
CREATE OR REPLACE FUNCTION app_security.apply_freeze_to_entitlements(
  p_org_id uuid,
  p_subscription_id uuid,
  p_days_delta integer,
  p_mode text -- 'freeze' | 'complete' | 'early_resume'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ent record;
BEGIN
  FOR v_ent IN
    SELECT e.* FROM public.subscription_entitlements e
    WHERE e.organization_id = p_org_id
      AND e.subscription_id = p_subscription_id
      AND e.status IN ('active', 'frozen')
    FOR UPDATE
  LOOP
    IF p_mode = 'freeze' THEN
      IF v_ent.freeze_behavior = 'pause_validity' THEN
        UPDATE public.subscription_entitlements
        SET status = 'frozen',
            valid_until_exclusive = valid_until_exclusive + p_days_delta
        WHERE id = v_ent.id;

        -- Shift subscription-anchored active balance period end
        IF v_ent.reset_anchor = 'subscription' THEN
          UPDATE public.subscription_entitlement_balances
          SET period_end_exclusive = period_end_exclusive + p_days_delta
          WHERE entitlement_id = v_ent.id
            AND period_end_exclusive >= current_date;
        END IF;
      ELSIF v_ent.freeze_behavior = 'preserve_balance' THEN
        UPDATE public.subscription_entitlements
        SET status = 'frozen',
            valid_until_exclusive = valid_until_exclusive + p_days_delta
        WHERE id = v_ent.id;

        IF v_ent.reset_anchor = 'subscription' THEN
          UPDATE public.subscription_entitlement_balances
          SET period_end_exclusive = period_end_exclusive + p_days_delta
          WHERE entitlement_id = v_ent.id
            AND period_end_exclusive >= current_date;
        END IF;
      END IF;
      -- continue_validity: status stays active, validity unchanged
    ELSIF p_mode IN ('complete', 'early_resume') THEN
      IF v_ent.freeze_behavior IN ('pause_validity', 'preserve_balance') THEN
        UPDATE public.subscription_entitlements
        SET status = 'active',
            valid_until_exclusive = GREATEST(valid_from + 1, valid_until_exclusive + p_days_delta)
        WHERE id = v_ent.id;

        IF p_days_delta <> 0 AND v_ent.reset_anchor = 'subscription' THEN
          UPDATE public.subscription_entitlement_balances
          SET period_end_exclusive = GREATEST(period_start + 1, period_end_exclusive + p_days_delta)
          WHERE entitlement_id = v_ent.id
            AND period_end_exclusive >= current_date;
        END IF;
      END IF;
    END IF;
  END LOOP;
END;
$$;

-- 6. Replace complete_payment_and_activate to also generate entitlements + branch access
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

  IF v_pay.status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending payments can be completed (current: %)', v_pay.status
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

  -- Materialize entitlements, initial period balances, and branch access atomically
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

-- 7. Coordinate process_payment_refund with cancellation requests + entitlements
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
    processed_by, idempotency_key
  ) VALUES (
    p_org_id, p_refund_number, v_pay.id, v_sub.id, v_pay.branch_id,
    p_amount, p_currency, p_reason, p_reference, p_approval_request_id,
    p_processed_by, p_idempotency_key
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
        jsonb_build_object('refund_id', v_new_refund_id, 'payment_id', v_pay.id, 'amount', p_amount)
      );

      v_sub_next_status := 'cancelled';
    END IF;
  END IF;

  -- Link refund to any refund_pending cancellation request on this subscription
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
      'amount', p_amount,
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

-- 8. Extended idempotent lifecycle tick (activations, freezes, resets, guest passes, expiry)
CREATE OR REPLACE FUNCTION app_security.run_membership_lifecycle_tick()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_activated int := 0;
  v_freezes_started int := 0;
  v_unfrozen int := 0;
  v_resets int := 0;
  v_guest_expired int := 0;
  v_expired int := 0;
  v_expiring_notified int := 0;
  v_row record;
  v_today date;
  v_exp_days int;
  v_low_thresh int;
  v_next_end date;
  v_carry int;
  v_grant int;
  v_unused int;
BEGIN
  -- A. Activate scheduled subscriptions whose start_date <= branch-local today
  FOR v_row IN
    SELECT s.id, s.organization_id, s.branch_id, s.member_id, s.subscription_number, s.start_date, s.end_date
    FROM public.membership_subscriptions s
    JOIN public.members m
      ON m.organization_id = s.organization_id AND m.id = s.member_id
    WHERE s.status = 'scheduled'
      AND s.payment_status = 'completed'
      AND m.status NOT IN ('blocked', 'suspended', 'archived')
    FOR UPDATE OF s SKIP LOCKED
  LOOP
    v_today := app_security.branch_local_today(v_row.organization_id, v_row.branch_id);
    IF v_row.start_date <= v_today THEN
      UPDATE public.membership_subscriptions
      SET status = 'active',
          actual_start_date = COALESCE(actual_start_date, v_row.start_date),
          activated_at = COALESCE(activated_at, now())
      WHERE id = v_row.id;

      PERFORM app_security.generate_subscription_entitlements(v_row.organization_id, v_row.id, NULL);
      PERFORM app_security.materialize_subscription_branch_access(
        v_row.organization_id, v_row.id, NULL, false, 'Scheduled activation materialization'
      );

      UPDATE public.subscription_entitlements
      SET status = 'active'
      WHERE organization_id = v_row.organization_id AND subscription_id = v_row.id AND status = 'pending';

      INSERT INTO public.subscription_status_history (
        organization_id, subscription_id, from_status, to_status, reason, source
      ) VALUES (
        v_row.organization_id, v_row.id, 'scheduled', 'active', 'Scheduled start date reached', 'system_job'
      );

      INSERT INTO public.notifications (
        organization_id, branch_id, definition_code, member_id,
        entity_type, entity_id, channel, payload, dedupe_key
      )
      SELECT
        v_row.organization_id, v_row.branch_id, nd.code, v_row.member_id,
        'subscription', v_row.id, nd.channel,
        jsonb_build_object('subscription_number', v_row.subscription_number, 'start_date', v_row.start_date, 'end_date', v_row.end_date),
        'subscription.activated:' || v_row.id::text
      FROM public.notification_definitions nd
      WHERE nd.code = 'subscription.activated' AND nd.is_active = true
      ON CONFLICT (organization_id, dedupe_key) DO NOTHING;

      v_activated := v_activated + 1;
    END IF;
  END LOOP;

  -- B1. Start approved freezes whose start_date <= branch-local today
  FOR v_row IN
    SELECT f.id AS freeze_id, f.subscription_id, f.organization_id, f.branch_id, f.planned_days,
           f.start_date AS freeze_start, f.end_date AS freeze_end,
           s.member_id, s.subscription_number, s.end_date AS sub_end
    FROM public.membership_freezes f
    JOIN public.membership_subscriptions s
      ON s.organization_id = f.organization_id AND s.id = f.subscription_id
    WHERE f.status = 'approved' AND s.status = 'active'
    FOR UPDATE OF f, s SKIP LOCKED
  LOOP
    v_today := app_security.branch_local_today(v_row.organization_id, v_row.branch_id);
    IF v_row.freeze_start <= v_today THEN
      UPDATE public.membership_freezes SET status = 'active' WHERE id = v_row.freeze_id;
      UPDATE public.membership_subscriptions
      SET status = 'frozen', end_date = v_row.sub_end + v_row.planned_days
      WHERE id = v_row.subscription_id;
      PERFORM app_security.apply_freeze_to_entitlements(v_row.organization_id, v_row.subscription_id, v_row.planned_days, 'freeze');
      UPDATE public.subscription_branch_access
      SET valid_until_exclusive = v_row.sub_end + v_row.planned_days + 1
      WHERE organization_id = v_row.organization_id AND subscription_id = v_row.subscription_id;

      INSERT INTO public.subscription_status_history (
        organization_id, subscription_id, from_status, to_status, reason, source, metadata
      ) VALUES (
        v_row.organization_id, v_row.subscription_id, 'active', 'frozen',
        'Approved freeze start date reached', 'system_job', jsonb_build_object('freeze_id', v_row.freeze_id)
      );
      v_freezes_started := v_freezes_started + 1;
    END IF;
  END LOOP;

  -- B2. Complete active freezes whose end_date < branch-local today -> resume active
  FOR v_row IN
    SELECT f.id AS freeze_id, f.subscription_id, f.organization_id, f.branch_id, f.planned_days, f.end_date AS freeze_end,
           s.member_id, s.subscription_number
    FROM public.membership_freezes f
    JOIN public.membership_subscriptions s
      ON s.organization_id = f.organization_id AND s.id = f.subscription_id
    WHERE f.status = 'active' AND s.status = 'frozen'
    FOR UPDATE OF f, s SKIP LOCKED
  LOOP
    v_today := app_security.branch_local_today(v_row.organization_id, v_row.branch_id);
    IF v_row.freeze_end < v_today THEN
      UPDATE public.membership_freezes
      SET status = 'completed', actual_days = v_row.planned_days
      WHERE id = v_row.freeze_id;

      UPDATE public.membership_subscriptions
      SET status = 'active'
      WHERE id = v_row.subscription_id;

      PERFORM app_security.apply_freeze_to_entitlements(v_row.organization_id, v_row.subscription_id, 0, 'complete');

      INSERT INTO public.subscription_status_history (
        organization_id, subscription_id, from_status, to_status, reason, source, metadata
      ) VALUES (
        v_row.organization_id, v_row.subscription_id, 'frozen', 'active',
        'Freeze period completed', 'system_job', jsonb_build_object('freeze_id', v_row.freeze_id)
      );

      INSERT INTO public.notifications (
        organization_id, branch_id, definition_code, member_id,
        entity_type, entity_id, channel, payload, dedupe_key
      )
      SELECT
        v_row.organization_id, v_row.branch_id, nd.code, v_row.member_id,
        'subscription', v_row.subscription_id, nd.channel,
        jsonb_build_object('subscription_number', v_row.subscription_number, 'freeze_id', v_row.freeze_id),
        'subscription.freeze_ended:' || v_row.freeze_id::text
      FROM public.notification_definitions nd
      WHERE nd.code = 'subscription.freeze_ended' AND nd.is_active = true
      ON CONFLICT (organization_id, dedupe_key) DO NOTHING;

      v_unfrozen := v_unfrozen + 1;
    END IF;
  END LOOP;

  -- C. Roll/reset period-based entitlement balances idempotently (skip frozen)
  FOR v_row IN
    SELECT e.id AS ent_id, e.organization_id, e.subscription_id, e.entitlement_definition_id,
           e.entitlement_code_snapshot, e.total_quantity, e.reset_policy, e.reset_anchor,
           e.carry_forward_policy, e.carry_forward_limit, e.valid_until_exclusive,
           s.branch_id, s.member_id,
           b.period_start, b.period_end_exclusive, b.granted_quantity,
           b.reserved_quantity, b.consumed_quantity, b.adjusted_quantity
    FROM public.subscription_entitlements e
    JOIN public.membership_subscriptions s
      ON s.organization_id = e.organization_id AND s.id = e.subscription_id
    JOIN LATERAL (
      SELECT seb.* FROM public.subscription_entitlement_balances seb
      WHERE seb.entitlement_id = e.id
      ORDER BY seb.period_start DESC
      LIMIT 1
    ) b ON true
    WHERE e.status = 'active'
      AND s.status = 'active'
      AND e.limit_type = 'limited'
      AND e.reset_policy <> 'never'
      AND b.period_end_exclusive < e.valid_until_exclusive
    FOR UPDATE OF e SKIP LOCKED
  LOOP
    v_today := app_security.branch_local_today(v_row.organization_id, v_row.branch_id);
    IF v_row.period_end_exclusive <= v_today THEN
      v_unused := GREATEST(0, v_row.granted_quantity + v_row.adjusted_quantity - v_row.reserved_quantity - v_row.consumed_quantity);
      v_carry := 0;
      IF v_row.carry_forward_policy = 'allowed' THEN
        v_carry := CASE
          WHEN v_row.carry_forward_limit IS NOT NULL THEN LEAST(v_unused, v_row.carry_forward_limit)
          ELSE v_unused
        END;
      END IF;
      v_grant := COALESCE(v_row.total_quantity, 0) + v_carry;
      v_next_end := app_security.compute_entitlement_period_end(
        v_row.period_end_exclusive, v_row.reset_policy, v_row.reset_anchor, v_row.valid_until_exclusive
      );

      INSERT INTO public.subscription_entitlement_balances (
        organization_id, entitlement_id, period_start, period_end_exclusive,
        granted_quantity, reserved_quantity, consumed_quantity, adjusted_quantity
      ) VALUES (
        v_row.organization_id, v_row.ent_id, v_row.period_end_exclusive, v_next_end,
        v_grant, 0, 0, 0
      )
      ON CONFLICT (entitlement_id, period_start) DO NOTHING;

      IF FOUND AND v_grant > 0 THEN
        INSERT INTO public.entitlement_usage_ledger (
          organization_id, branch_id, subscription_id, member_id,
          benefit_type_id, benefit_code, delta, source_type, source_id,
          idempotency_key, reason, entitlement_id,
          operation_type, quantity, reference_type, reference_id,
          period_start, period_end_exclusive
        ) VALUES (
          v_row.organization_id, v_row.branch_id, v_row.subscription_id, v_row.member_id,
          v_row.entitlement_definition_id, v_row.entitlement_code_snapshot, v_grant, 'period_reset', v_row.ent_id,
          'reset:' || v_row.ent_id::text || ':' || v_row.period_end_exclusive::text,
          'Scheduled period entitlement reset' || CASE WHEN v_carry > 0 THEN ' (carry-forward: ' || v_carry || ')' ELSE '' END,
          v_row.ent_id, 'grant', v_grant, 'entitlement', v_row.ent_id,
          v_row.period_end_exclusive, v_next_end
        )
        ON CONFLICT (organization_id, idempotency_key) DO NOTHING;
        v_resets := v_resets + 1;
      END IF;
    END IF;
  END LOOP;

  -- D. Expire unused issued guest passes and release their reserved balance
  FOR v_row IN
    SELECT gp.id, gp.organization_id, gp.entitlement_id, gp.subscription_id, s.branch_id, gp.valid_until_exclusive
    FROM public.subscription_guest_passes gp
    JOIN public.membership_subscriptions s
      ON s.organization_id = gp.organization_id AND s.id = gp.subscription_id
    WHERE gp.status = 'issued'
    FOR UPDATE OF gp SKIP LOCKED
  LOOP
    v_today := app_security.branch_local_today(v_row.organization_id, v_row.branch_id);
    IF v_row.valid_until_exclusive <= v_today THEN
      UPDATE public.subscription_guest_passes SET status = 'expired' WHERE id = v_row.id;
      PERFORM app_security.apply_entitlement_operation(
        v_row.organization_id, v_row.entitlement_id, v_row.branch_id,
        'release', 1, 'guest_pass', 'guest_pass', v_row.id,
        'guest_pass_expire_release:' || v_row.id::text, v_today, NULL,
        'Auto-release reservation on guest pass expiry'
      );
      v_guest_expired := v_guest_expired + 1;
    END IF;
  END LOOP;

  -- E. Expire active/suspended subscriptions where end_date < branch-local today
  FOR v_row IN
    SELECT s.id, s.organization_id, s.branch_id, s.member_id, s.subscription_number, s.status, s.end_date
    FROM public.membership_subscriptions s
    WHERE s.status IN ('active', 'suspended')
    FOR UPDATE OF s SKIP LOCKED
  LOOP
    v_today := app_security.branch_local_today(v_row.organization_id, v_row.branch_id);
    IF v_row.end_date < v_today THEN
      UPDATE public.membership_subscriptions
      SET status = 'expired', expired_at = COALESCE(expired_at, now())
      WHERE id = v_row.id;

      UPDATE public.subscription_entitlements
      SET status = 'expired'
      WHERE organization_id = v_row.organization_id AND subscription_id = v_row.id AND status IN ('pending', 'active', 'frozen');

      INSERT INTO public.subscription_status_history (
        organization_id, subscription_id, from_status, to_status, reason, source
      ) VALUES (
        v_row.organization_id, v_row.id, v_row.status, 'expired', 'Subscription end date passed', 'system_job'
      );

      INSERT INTO public.notifications (
        organization_id, branch_id, definition_code, member_id,
        entity_type, entity_id, channel, payload, dedupe_key
      )
      SELECT
        v_row.organization_id, v_row.branch_id, nd.code, v_row.member_id,
        'subscription', v_row.id, nd.channel,
        jsonb_build_object('subscription_number', v_row.subscription_number, 'end_date', v_row.end_date),
        'subscription.expired:' || v_row.id::text || ':' || v_row.end_date::text
      FROM public.notification_definitions nd
      WHERE nd.code = 'subscription.expired' AND nd.is_active = true
      ON CONFLICT (organization_id, dedupe_key) DO NOTHING;

      v_expired := v_expired + 1;
    ELSE
      -- Queue expiring_soon notification
      SELECT COALESCE(ms.expiring_soon_days, 7), COALESCE(ms.low_entitlement_balance_threshold, 2)
      INTO v_exp_days, v_low_thresh
      FROM public.membership_settings ms
      WHERE ms.organization_id = v_row.organization_id;
      v_exp_days := COALESCE(v_exp_days, 7);
      v_low_thresh := COALESCE(v_low_thresh, 2);

      IF v_row.status = 'active' AND v_row.end_date <= (v_today + v_exp_days) THEN
        INSERT INTO public.notifications (
          organization_id, branch_id, definition_code, member_id,
          entity_type, entity_id, channel, payload, dedupe_key
        )
        SELECT
          v_row.organization_id, v_row.branch_id, nd.code, v_row.member_id,
          'subscription', v_row.id, nd.channel,
          jsonb_build_object(
            'subscription_number', v_row.subscription_number,
            'end_date', v_row.end_date,
            'days_remaining', (v_row.end_date - v_today)
          ),
          'subscription.expiring_soon:' || v_row.id::text || ':' || v_row.end_date::text
        FROM public.notification_definitions nd
        WHERE nd.code = 'subscription.expiring_soon' AND nd.is_active = true
        ON CONFLICT (organization_id, dedupe_key) DO NOTHING;

        IF FOUND THEN
          v_expiring_notified := v_expiring_notified + 1;
        END IF;
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'executed_at', now(),
    'activated', v_activated,
    'freezes_started', v_freezes_started,
    'unfrozen', v_unfrozen,
    'entitlement_resets', v_resets,
    'guest_passes_expired', v_guest_expired,
    'expired', v_expired,
    'expiring_notified', v_expiring_notified
  );
END;
$$;

-- Strict privilege lockdown
REVOKE ALL ON FUNCTION app_security.compute_entitlement_period_end(date, text, text, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.materialize_subscription_branch_access(uuid, uuid, uuid, boolean, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.generate_subscription_entitlements(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.apply_entitlement_operation(uuid, uuid, uuid, text, integer, text, text, uuid, text, date, uuid, text, text, uuid, timestamptz, uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.apply_freeze_to_entitlements(uuid, uuid, integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.complete_payment_and_activate(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.process_payment_refund(uuid, uuid, text, numeric, char, text, text, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.run_membership_lifecycle_tick() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION app_security.compute_entitlement_period_end(date, text, text, date) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.materialize_subscription_branch_access(uuid, uuid, uuid, boolean, text) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.generate_subscription_entitlements(uuid, uuid, uuid) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.apply_entitlement_operation(uuid, uuid, uuid, text, integer, text, text, uuid, text, date, uuid, text, text, uuid, timestamptz, uuid, integer) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.apply_freeze_to_entitlements(uuid, uuid, integer, text) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.complete_payment_and_activate(uuid, uuid, uuid) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.process_payment_refund(uuid, uuid, text, numeric, char, text, text, uuid, uuid, text) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.run_membership_lifecycle_tick() TO service_role, postgres;

COMMIT;
