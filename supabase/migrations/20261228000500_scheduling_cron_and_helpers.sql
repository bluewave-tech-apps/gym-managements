-- =============================================================================
-- Migration 20261228000500: Scheduling Helpers, Due-Generation Cron & Bootstrap
-- - app_security.resolve_scheduling_settings(org_id, branch_id)
-- - app_security.enqueue_due_schedule_generations() + pg_cron job (every 30m)
-- - Extends app_security.bootstrap_org_operations_defaults(org_id)
-- Rollback: SELECT cron.unschedule('scheduling-generation-due-tick');
-- =============================================================================

BEGIN;

-- 1. Helper: resolve merged org default + optional branch override settings
CREATE OR REPLACE FUNCTION app_security.resolve_scheduling_settings(
  p_org_id uuid,
  p_branch_id uuid DEFAULT NULL
)
RETURNS public.class_scheduling_settings
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_org public.class_scheduling_settings;
  v_br  public.class_scheduling_settings;
  v_out public.class_scheduling_settings;
BEGIN
  SELECT * INTO v_org
  FROM public.class_scheduling_settings
  WHERE organization_id = p_org_id AND branch_id IS NULL;

  IF p_branch_id IS NULL THEN
    RETURN v_org;
  END IF;

  SELECT * INTO v_br
  FROM public.class_scheduling_settings
  WHERE organization_id = p_org_id AND branch_id = p_branch_id;

  IF NOT FOUND THEN
    RETURN v_org;
  END IF;

  v_out := v_org;
  v_out.id := v_br.id;
  v_out.branch_id := v_br.branch_id;
  v_out.is_enabled := COALESCE(v_br.is_enabled, v_org.is_enabled);
  v_out.default_duration_minutes := COALESCE(v_br.default_duration_minutes, v_org.default_duration_minutes);
  v_out.default_capacity := COALESCE(v_br.default_capacity, v_org.default_capacity);
  v_out.default_generation_horizon_days := COALESCE(v_br.default_generation_horizon_days, v_org.default_generation_horizon_days);
  v_out.timezone_source := COALESCE(v_br.timezone_source, v_org.timezone_source);
  v_out.allow_one_time_sessions := COALESCE(v_br.allow_one_time_sessions, v_org.allow_one_time_sessions);
  v_out.allow_recurring_schedules := COALESCE(v_br.allow_recurring_schedules, v_org.allow_recurring_schedules);
  v_out.allow_manual_sessions := COALESCE(v_br.allow_manual_sessions, v_org.allow_manual_sessions);
  v_out.allow_replacement_sessions := COALESCE(v_br.allow_replacement_sessions, v_org.allow_replacement_sessions);
  v_out.default_publish_as_draft := COALESCE(v_br.default_publish_as_draft, v_org.default_publish_as_draft);
  v_out.default_recurrence_window_days := COALESCE(v_br.default_recurrence_window_days, v_org.default_recurrence_window_days);
  v_out.max_recurrence_horizon_days := COALESCE(v_br.max_recurrence_horizon_days, v_org.max_recurrence_horizon_days);
  v_out.allowed_recurrence_types := COALESCE(v_br.allowed_recurrence_types, v_org.allowed_recurrence_types);
  v_out.max_occurrences_per_request := COALESCE(v_br.max_occurrences_per_request, v_org.max_occurrences_per_request);
  v_out.auto_generation_enabled := COALESCE(v_br.auto_generation_enabled, v_org.auto_generation_enabled);
  v_out.auto_generation_interval_minutes := COALESCE(v_br.auto_generation_interval_minutes, v_org.auto_generation_interval_minutes);
  v_out.require_primary_trainer := COALESCE(v_br.require_primary_trainer, v_org.require_primary_trainer);
  v_out.allow_multiple_trainers := COALESCE(v_br.allow_multiple_trainers, v_org.allow_multiple_trainers);
  v_out.allow_assistant_trainers := COALESCE(v_br.allow_assistant_trainers, v_org.allow_assistant_trainers);
  v_out.enforce_trainer_availability := COALESCE(v_br.enforce_trainer_availability, v_org.enforce_trainer_availability);
  v_out.enforce_trainer_branch_assignment := COALESCE(v_br.enforce_trainer_branch_assignment, v_org.enforce_trainer_branch_assignment);
  v_out.trainer_buffer_minutes := COALESCE(v_br.trainer_buffer_minutes, v_org.trainer_buffer_minutes);
  v_out.trainer_conflict_warning_policy := COALESCE(v_br.trainer_conflict_warning_policy, v_org.trainer_conflict_warning_policy);
  v_out.require_facility_assignment := COALESCE(v_br.require_facility_assignment, v_org.require_facility_assignment);
  v_out.enforce_facility_capacity := COALESCE(v_br.enforce_facility_capacity, v_org.enforce_facility_capacity);
  v_out.enforce_facility_compatibility := COALESCE(v_br.enforce_facility_compatibility, v_org.enforce_facility_compatibility);
  v_out.setup_buffer_minutes := COALESCE(v_br.setup_buffer_minutes, v_org.setup_buffer_minutes);
  v_out.cleanup_buffer_minutes := COALESCE(v_br.cleanup_buffer_minutes, v_org.cleanup_buffer_minutes);
  v_out.enforce_facility_maintenance := COALESCE(v_br.enforce_facility_maintenance, v_org.enforce_facility_maintenance);
  v_out.default_capacity_source := COALESCE(v_br.default_capacity_source, v_org.default_capacity_source);
  v_out.allow_session_specific_capacity := COALESCE(v_br.allow_session_specific_capacity, v_org.allow_session_specific_capacity);
  v_out.max_capacity_override_policy := COALESCE(v_br.max_capacity_override_policy, v_org.max_capacity_override_policy);
  v_out.require_capacity_override_approval := COALESCE(v_br.require_capacity_override_approval, v_org.require_capacity_override_approval);
  v_out.prevent_capacity_below_bookings := COALESCE(v_br.prevent_capacity_below_bookings, v_org.prevent_capacity_below_bookings);
  v_out.default_booking_open_minutes_before := COALESCE(v_br.default_booking_open_minutes_before, v_org.default_booking_open_minutes_before);
  v_out.default_booking_close_minutes_before := COALESCE(v_br.default_booking_close_minutes_before, v_org.default_booking_close_minutes_before);
  v_out.default_booking_impact_policy := COALESCE(v_br.default_booking_impact_policy, v_org.default_booking_impact_policy);
  v_out.notify_members_on_change := COALESCE(v_br.notify_members_on_change, v_org.notify_members_on_change);
  v_out.require_confirmation_for_material_changes := COALESCE(v_br.require_confirmation_for_material_changes, v_org.require_confirmation_for_material_changes);
  v_out.notify_waitlist_on_cancel_or_capacity := COALESCE(v_br.notify_waitlist_on_cancel_or_capacity, v_org.notify_waitlist_on_cancel_or_capacity);
  v_out.cancellation_reason_required := COALESCE(v_br.cancellation_reason_required, v_org.cancellation_reason_required);
  v_out.min_cancellation_notice_minutes := COALESCE(v_br.min_cancellation_notice_minutes, v_org.min_cancellation_notice_minutes);
  v_out.require_late_cancellation_approval := COALESCE(v_br.require_late_cancellation_approval, v_org.require_late_cancellation_approval);
  v_out.notify_staff_on_cancel := COALESCE(v_br.notify_staff_on_cancel, v_org.notify_staff_on_cancel);
  v_out.require_approval_for_critical_changes := COALESCE(v_br.require_approval_for_critical_changes, v_org.require_approval_for_critical_changes);
  v_out.allow_warning_overrides := COALESCE(v_br.allow_warning_overrides, v_org.allow_warning_overrides);
  -- Org-locked fields remain strictly v_org.*
  RETURN v_out;
END;
$$;

REVOKE ALL ON FUNCTION app_security.resolve_scheduling_settings(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_security.resolve_scheduling_settings(uuid, uuid) TO service_role, postgres;

-- 2. Enqueue due recurring series generation jobs into integration_outbox_events
-- Single source of truth for RRULE/DST remains in TypeScript!
CREATE OR REPLACE FUNCTION app_security.enqueue_due_schedule_generations()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row record;
  v_eff public.class_scheduling_settings;
  v_today date;
  v_horizon integer;
  v_target_end date;
  v_enqueued integer := 0;
BEGIN
  FOR v_row IN
    SELECT s.id, s.organization_id, s.branch_id, s.recurrence_type, s.end_date,
           s.generation_horizon_days, s.last_generated_until
    FROM public.class_schedules s
    WHERE s.status = 'active'
      AND s.recurrence_type <> 'one_time'
  LOOP
    v_eff := app_security.resolve_scheduling_settings(v_row.organization_id, v_row.branch_id);
    IF COALESCE(v_eff.is_enabled, true) IS FALSE
       OR COALESCE(v_eff.auto_generation_enabled, true) IS FALSE THEN
      CONTINUE;
    END IF;

    v_today := app_security.branch_local_today(v_row.organization_id, v_row.branch_id);
    v_horizon := COALESCE(v_row.generation_horizon_days, v_eff.default_generation_horizon_days, 60);
    v_target_end := v_today + v_horizon;

    IF v_row.end_date IS NOT NULL AND v_row.end_date < v_target_end THEN
      v_target_end := v_row.end_date;
    END IF;

    IF v_row.last_generated_until IS NULL OR v_row.last_generated_until < v_target_end THEN
      INSERT INTO public.integration_outbox_events (
        organization_id, branch_id, event_type, aggregate_type, aggregate_id,
        payload, status, idempotency_key
      ) VALUES (
        v_row.organization_id, v_row.branch_id,
        'class_schedule.generation_due', 'class_schedule', v_row.id,
        jsonb_build_object(
          'schedule_id', v_row.id,
          'branch_today', v_today,
          'target_end_date', v_target_end,
          'horizon_days', v_horizon
        ),
        'pending',
        'sched_gen_due:' || v_row.id || ':' || to_char(v_today, 'YYYY-MM-DD')
      )
      ON CONFLICT (organization_id, idempotency_key) DO NOTHING;

      IF FOUND THEN
        UPDATE public.class_schedules
        SET generation_due_at = now()
        WHERE id = v_row.id AND organization_id = v_row.organization_id;
        v_enqueued := v_enqueued + 1;
      END IF;
    END IF;
  END LOOP;

  RETURN v_enqueued;
END;
$$;

REVOKE ALL ON FUNCTION app_security.enqueue_due_schedule_generations() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_security.enqueue_due_schedule_generations() TO service_role, postgres;

-- Schedule pg_cron tick every 30 minutes (idempotent reschedule)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule('scheduling-generation-due-tick')
    WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'scheduling-generation-due-tick');

    PERFORM cron.schedule(
      'scheduling-generation-due-tick',
      '*/30 * * * *',
      $cron$SELECT app_security.enqueue_due_schedule_generations();$cron$
    );
  END IF;
END $$;

-- 3. Extend bootstrap_org_operations_defaults to include scheduling settings & approval policies
CREATE OR REPLACE FUNCTION app_security.bootstrap_org_operations_defaults(p_org_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.booking_policies (organization_id, branch_id, name, is_default)
  VALUES (p_org_id, NULL, 'Default Organization Booking Policy', true)
  ON CONFLICT (organization_id) WHERE is_default = true AND branch_id IS NULL DO NOTHING;

  INSERT INTO public.access_policies (organization_id, branch_id)
  VALUES (p_org_id, NULL)
  ON CONFLICT (organization_id) WHERE branch_id IS NULL DO NOTHING;

  INSERT INTO public.departments (organization_id, code, name) VALUES
    (p_org_id, 'OPS', 'Operations'),
    (p_org_id, 'TRAIN', 'Training & Coaching'),
    (p_org_id, 'FRONT', 'Front Desk'),
    (p_org_id, 'MAINT', 'Facilities & Maintenance'),
    (p_org_id, 'ADMIN', 'Administration')
  ON CONFLICT (organization_id, code) DO NOTHING;

  INSERT INTO public.class_scheduling_settings (
    organization_id, branch_id,
    is_enabled, default_duration_minutes, default_capacity, default_generation_horizon_days,
    timezone_source, allow_one_time_sessions, allow_recurring_schedules, allow_manual_sessions,
    allow_replacement_sessions, default_publish_as_draft,
    default_recurrence_window_days, max_recurrence_horizon_days, allowed_recurrence_types,
    max_occurrences_per_request, auto_generation_enabled, auto_generation_interval_minutes,
    require_primary_trainer, allow_multiple_trainers, allow_assistant_trainers,
    enforce_trainer_availability, enforce_trainer_branch_assignment, trainer_buffer_minutes,
    trainer_conflict_warning_policy,
    require_facility_assignment, enforce_facility_capacity, enforce_facility_compatibility,
    setup_buffer_minutes, cleanup_buffer_minutes, enforce_facility_maintenance,
    default_capacity_source, allow_session_specific_capacity, max_capacity_override_policy,
    require_capacity_override_approval, prevent_capacity_below_bookings,
    default_booking_open_minutes_before, default_booking_close_minutes_before,
    default_booking_impact_policy, notify_members_on_change, require_confirmation_for_material_changes,
    notify_waitlist_on_cancel_or_capacity,
    cancellation_reason_required, min_cancellation_notice_minutes,
    require_late_cancellation_approval, notify_staff_on_cancel,
    allow_org_wide_scheduling, allow_cross_branch_trainers, allow_cross_branch_classes, allow_shared_facilities,
    enable_audit_log, require_approval_for_critical_changes, allow_warning_overrides, restrict_cross_branch_visibility
  ) VALUES (
    p_org_id, NULL,
    true, 60, 20, 60,
    'branch', true, true, true,
    true, false,
    60, 365, ARRAY['one_time', 'daily', 'weekly', 'monthly']::text[],
    200, true, 360,
    true, true, true,
    true, true, 0,
    'block',
    true, true, true,
    0, 0, true,
    'class', true, 'require_approval',
    true, true,
    10080, 15,
    'PRESERVE_AND_NOTIFY', true, false,
    true,
    true, 120,
    true, true,
    true, false, true, false,
    true, true, true, true
  )
  ON CONFLICT (organization_id) WHERE branch_id IS NULL DO NOTHING;

  INSERT INTO public.approval_policies (organization_id, action_code, required_permission_id, approval_levels, is_active)
  SELECT p_org_id, v.action_code, p.id, 1, true
  FROM (VALUES
    ('class_scheduling.late_cancel'),
    ('class_scheduling.capacity_override'),
    ('class_scheduling.warning_override'),
    ('class_scheduling.critical_change')
  ) AS v(action_code)
  JOIN public.permissions p ON p.code = 'class_scheduling.approve_changes'
  ON CONFLICT (organization_id, action_code) DO NOTHING;
END;
$$;

COMMIT;
