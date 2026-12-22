-- =============================================================================
-- Migration 0022: Atomic Lifecycle Functions & pg_cron Scheduler
-- =============================================================================

BEGIN;

-- 1. Branch-local "today" date helper -----------------------------------------
CREATE OR REPLACE FUNCTION app_security.branch_local_today(
  p_org_id uuid,
  p_branch_id uuid
)
RETURNS date
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (now() AT TIME ZONE COALESCE(b.timezone, o.timezone, 'UTC'))::date
  FROM public.organizations o
  LEFT JOIN public.branches b
    ON b.organization_id = o.id
   AND b.id = p_branch_id
  WHERE o.id = p_org_id;
$$;

-- 2. Atomic payment completion -> subscription scheduled / active -------------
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
  WHERE p.organization_id = p_org_id
    AND p.id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT s.* INTO v_sub
  FROM public.membership_subscriptions s
  WHERE s.organization_id = p_org_id
    AND s.id = v_pay.subscription_id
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
  SET
    status = 'completed',
    verified_by = p_verified_by,
    verified_at = now()
  WHERE id = v_pay.id;

  UPDATE public.membership_subscriptions
  SET
    payment_status = 'completed',
    status = v_next_status,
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

  -- Queue deduplicated payment & subscription notifications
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

-- 3. Atomic refund execution (respects immutability trigger flag) --------------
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
    WHERE r.organization_id = p_org_id
      AND r.idempotency_key = p_idempotency_key;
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
  WHERE p.organization_id = p_org_id
    AND p.id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT s.* INTO v_sub
  FROM public.membership_subscriptions s
  WHERE s.organization_id = p_org_id
    AND s.id = v_pay.subscription_id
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
      SET
        payment_status = 'refunded',
        status = 'cancelled',
        status_reason = 'Full payment refunded: ' || p_reason,
        cancelled_at = now(),
        updated_by = p_processed_by
      WHERE id = v_sub.id;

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

-- 4. Automated idempotent lifecycle tick (invoked by pg_cron & manual ops) ----
CREATE OR REPLACE FUNCTION app_security.run_membership_lifecycle_tick()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_activated int := 0;
  v_unfrozen int := 0;
  v_expired int := 0;
  v_expiring_notified int := 0;
  v_row record;
  v_today date;
  v_exp_days int;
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
      SET status = 'active', activated_at = COALESCE(activated_at, now())
      WHERE id = v_row.id;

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

  -- B. End active freezes whose end_date < branch-local today -> resume active
  FOR v_row IN
    SELECT f.id AS freeze_id, f.subscription_id, f.organization_id, f.branch_id, f.planned_days, f.end_date AS freeze_end,
           s.member_id, s.subscription_number, s.end_date AS sub_end
    FROM public.membership_freezes f
    JOIN public.membership_subscriptions s
      ON s.organization_id = f.organization_id AND s.id = f.subscription_id
    WHERE f.status = 'active'
      AND s.status = 'frozen'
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

  -- C. Expire active subscriptions where end_date < branch-local today
  FOR v_row IN
    SELECT s.id, s.organization_id, s.branch_id, s.member_id, s.subscription_number, s.end_date
    FROM public.membership_subscriptions s
    WHERE s.status = 'active'
    FOR UPDATE OF s SKIP LOCKED
  LOOP
    v_today := app_security.branch_local_today(v_row.organization_id, v_row.branch_id);
    IF v_row.end_date < v_today THEN
      UPDATE public.membership_subscriptions
      SET status = 'expired'
      WHERE id = v_row.id;

      INSERT INTO public.subscription_status_history (
        organization_id, subscription_id, from_status, to_status, reason, source
      ) VALUES (
        v_row.organization_id, v_row.id, 'active', 'expired', 'Subscription end date passed', 'system_job'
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
      -- D. Queue deduplicated expiring_soon notification
      SELECT COALESCE(ms.expiring_soon_days, 7) INTO v_exp_days
      FROM public.membership_settings ms
      WHERE ms.organization_id = v_row.organization_id;
      v_exp_days := COALESCE(v_exp_days, 7);

      IF v_row.end_date <= (v_today + v_exp_days) THEN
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
    'unfrozen', v_unfrozen,
    'expired', v_expired,
    'expiring_notified', v_expiring_notified
  );
END;
$$;

REVOKE ALL ON FUNCTION app_security.branch_local_today(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.complete_payment_and_activate(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.process_payment_refund(uuid, uuid, text, numeric, char, text, text, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.run_membership_lifecycle_tick() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION app_security.branch_local_today(uuid, uuid) TO authenticated, service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.complete_payment_and_activate(uuid, uuid, uuid) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.process_payment_refund(uuid, uuid, text, numeric, char, text, text, uuid, uuid, text) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.run_membership_lifecycle_tick() TO service_role, postgres;

-- 5. Schedule pg_cron job idempotently (every 15 minutes) ---------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    PERFORM cron.unschedule(jobid)
    FROM cron.job
    WHERE jobname = 'membership-lifecycle-tick';

    PERFORM cron.schedule(
      'membership-lifecycle-tick',
      '*/15 * * * *',
      $job$SELECT app_security.run_membership_lifecycle_tick();$job$
    );
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron schedule skipped: %', SQLERRM;
END;
$$;

COMMIT;
