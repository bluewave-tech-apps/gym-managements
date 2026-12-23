-- =============================================================================
-- Migration: 20261225000500_update_subscription_entitlement_functions.sql
-- Purpose:
--   Update app_security.generate_subscription_entitlements() to read from the
--   new version-scoped public.membership_plan_entitlements table via
--   membership_subscriptions.plan_version_id (falling back to
--   membership_plans.current_published_version_id).
-- Dependencies: 20261225000300_membership_plan_entitlements_and_policies.sql
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION app_security.generate_subscription_entitlements(
  p_org_id uuid,
  p_subscription_id uuid,
  p_actor_id uuid DEFAULT NULL::uuid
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
  v_pe record;
  v_version_id uuid;
  v_limit_type text;
  v_raw_val text;
  v_qty integer;
  v_reset_policy text;
  v_reset_anchor text;
  v_carry_policy text;
  v_carry_limit integer;
  v_freeze_behavior text;
  v_ent_id uuid;
  v_ent_status text;
  v_valid_from date;
  v_valid_until date;
  v_period_end date;
  v_created integer := 0;
BEGIN
  SELECT s.* INTO v_sub
  FROM public.membership_subscriptions s
  WHERE s.organization_id = p_org_id AND s.id = p_subscription_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subscription not found' USING ERRCODE = 'P0002';
  END IF;

  v_version_id := v_sub.plan_version_id;
  IF v_version_id IS NULL THEN
    SELECT mp.current_published_version_id INTO v_version_id
    FROM public.membership_plans mp
    WHERE mp.organization_id = p_org_id AND mp.id = v_sub.plan_id;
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

    v_pe := NULL;
    IF v_version_id IS NOT NULL THEN
      SELECT pe.* INTO v_pe
      FROM public.membership_plan_entitlements pe
      WHERE pe.organization_id = p_org_id
        AND pe.plan_version_id = v_version_id
        AND pe.benefit_type_id = v_snap.benefit_type_id;
    END IF;

    v_raw_val := v_snap.config_value->>'value';
    v_limit_type := COALESCE(v_pe.limit_type, v_bt.default_limit_type, 'limited');
    v_reset_policy := COALESCE(v_pe.reset_policy, v_bt.default_reset_policy, 'never');
    IF v_reset_policy = 'subscription_period' THEN
      v_reset_policy := 'never';
    END IF;
    v_reset_anchor := COALESCE(v_pe.reset_anchor, v_bt.default_reset_anchor, 'subscription');
    v_carry_policy := COALESCE(v_pe.carry_forward_policy, v_bt.default_carry_forward_policy, 'none');
    v_carry_limit := COALESCE(v_pe.carry_forward_limit, v_bt.default_carry_forward_limit);
    v_freeze_behavior := COALESCE(v_pe.freeze_behavior, v_bt.default_freeze_behavior, 'pause_validity');

    IF v_snap.value_type = 'boolean' OR v_snap.value_type = 'branch_list' THEN
      v_limit_type := 'boolean';
      v_qty := NULL;
    ELSIF v_pe.id IS NOT NULL AND v_pe.is_unlimited = true THEN
      v_limit_type := 'unlimited';
      v_qty := NULL;
    ELSIF v_limit_type = 'unlimited' THEN
      v_qty := NULL;
    ELSIF v_pe.id IS NOT NULL AND v_pe.quantity IS NOT NULL THEN
      v_qty := v_pe.quantity;
      IF v_snap.benefit_code = 'daily_visit_limit' AND v_qty = 0 THEN
        v_limit_type := 'unlimited';
        v_qty := NULL;
      ELSE
        v_limit_type := 'limited';
      END IF;
    ELSE
      IF v_raw_val IS NOT NULL AND v_raw_val ~ '^\d+$' THEN
        v_qty := v_raw_val::integer;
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
      p_org_id, v_sub.id, v_pe.id, v_snap.benefit_type_id,
      v_snap.benefit_code, v_snap.benefit_name, v_snap.value_type,
      v_limit_type, v_qty, v_valid_from, v_valid_until,
      v_reset_policy, v_reset_anchor, v_carry_policy, v_carry_limit,
      v_freeze_behavior, COALESCE(v_pe.usage_rules, '{}'::jsonb) || COALESCE(v_snap.config_value, '{}'::jsonb), v_ent_status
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

REVOKE ALL ON FUNCTION app_security.generate_subscription_entitlements(uuid, uuid, uuid) FROM PUBLIC;

COMMIT;
