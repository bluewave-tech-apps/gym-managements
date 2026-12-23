-- =============================================================================
-- Migration 20261228000200: Class Scheduling Supporting Tables
-- Adds:
--   1. public.branch_closures (holidays, closures, special operating hours)
--   2. public.class_schedule_exceptions (structured recurring exceptions)
--   3. public.class_schedule_generation_logs (idempotent run tracking & retries)
--   4. public.class_schedule_change_logs (immutable detailed diff/audit history)
--   5. public.class_schedule_conflicts (persistent conflict detection & resolution)
--   6. public.class_scheduling_settings (org default + branch override; 9 groups)
-- Rollback: DROP TABLE IF EXISTS ... CASCADE for the 6 tables below.
-- =============================================================================

BEGIN;

-- 1. public.branch_closures ---------------------------------------------------
CREATE TABLE IF NOT EXISTS public.branch_closures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  closure_type text NOT NULL,
  title text NOT NULL,
  description text,
  start_date date NOT NULL,
  end_date date NOT NULL,
  is_full_day boolean NOT NULL DEFAULT true,
  special_open_time time(6),
  special_close_time time(6),
  is_recurring_yearly boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active',
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT bc_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT bc_branch_fk FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT bc_type_chk CHECK (closure_type IN ('holiday', 'closure', 'special_hours')),
  CONSTRAINT bc_title_chk CHECK (char_length(btrim(title)) >= 2 AND char_length(btrim(title)) <= 150),
  CONSTRAINT bc_dates_chk CHECK (end_date >= start_date),
  CONSTRAINT bc_status_chk CHECK (status IN ('active', 'inactive')),
  CONSTRAINT bc_hours_chk CHECK (
    (is_full_day = true AND special_open_time IS NULL AND special_close_time IS NULL)
    OR (
      is_full_day = false
      AND special_open_time IS NOT NULL
      AND special_close_time IS NOT NULL
      AND special_close_time > special_open_time
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_branch_closures_org_branch_dates
  ON public.branch_closures (organization_id, branch_id, start_date, end_date)
  WHERE status = 'active';

DROP TRIGGER IF EXISTS trg_branch_closures_updated_at ON public.branch_closures;
CREATE TRIGGER trg_branch_closures_updated_at
  BEFORE UPDATE ON public.branch_closures
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- 2. public.class_schedule_exceptions -----------------------------------------
CREATE TABLE IF NOT EXISTS public.class_schedule_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  schedule_id uuid NOT NULL,
  session_id uuid,
  occurrence_key text NOT NULL,
  occurrence_date date NOT NULL,
  exception_type text NOT NULL,
  override_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT cse_exc_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT cse_exc_branch_fk FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT cse_exc_schedule_fk FOREIGN KEY (organization_id, schedule_id)
    REFERENCES public.class_schedules(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT cse_exc_session_fk FOREIGN KEY (organization_id, session_id)
    REFERENCES public.class_sessions(organization_id, id) ON DELETE SET NULL,
  CONSTRAINT cse_exc_type_chk CHECK (exception_type IN (
    'skip', 'reschedule', 'change_trainer', 'change_facility',
    'change_capacity', 'change_duration', 'change_start_time', 'replace_session'
  )),
  CONSTRAINT cse_exc_status_chk CHECK (status IN ('active', 'reverted')),
  CONSTRAINT cse_exc_payload_obj_chk CHECK (jsonb_typeof(override_payload) = 'object'),
  CONSTRAINT cse_exc_reason_chk CHECK (char_length(btrim(reason)) >= 2)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_class_schedule_exceptions_active
  ON public.class_schedule_exceptions (schedule_id, occurrence_key, exception_type)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_class_schedule_exceptions_org_sched
  ON public.class_schedule_exceptions (organization_id, schedule_id, occurrence_date);

DROP TRIGGER IF EXISTS trg_class_schedule_exceptions_updated_at ON public.class_schedule_exceptions;
CREATE TRIGGER trg_class_schedule_exceptions_updated_at
  BEFORE UPDATE ON public.class_schedule_exceptions
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- 3. public.class_schedule_generation_logs ------------------------------------
CREATE TABLE IF NOT EXISTS public.class_schedule_generation_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  schedule_id uuid NOT NULL,
  trigger_source text NOT NULL DEFAULT 'manual',
  window_start date NOT NULL,
  window_end date NOT NULL,
  status text NOT NULL DEFAULT 'running',
  generated_count integer NOT NULL DEFAULT 0,
  skipped_count integer NOT NULL DEFAULT 0,
  conflict_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  error_details jsonb NOT NULL DEFAULT '[]'::jsonb,
  retry_of_log_id uuid,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  triggered_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,

  CONSTRAINT csgl_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT csgl_branch_fk FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT csgl_schedule_fk FOREIGN KEY (organization_id, schedule_id)
    REFERENCES public.class_schedules(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT csgl_retry_fk FOREIGN KEY (organization_id, retry_of_log_id)
    REFERENCES public.class_schedule_generation_logs(organization_id, id) ON DELETE SET NULL,
  CONSTRAINT csgl_trigger_chk CHECK (trigger_source IN ('manual', 'publish', 'cron', 'retry', 'series_update')),
  CONSTRAINT csgl_window_chk CHECK (window_end >= window_start),
  CONSTRAINT csgl_status_chk CHECK (status IN ('running', 'completed', 'partial_failure', 'failed')),
  CONSTRAINT csgl_counts_chk CHECK (
    generated_count >= 0 AND skipped_count >= 0 AND conflict_count >= 0 AND failed_count >= 0
  ),
  CONSTRAINT csgl_errors_arr_chk CHECK (jsonb_typeof(error_details) = 'array')
);

CREATE INDEX IF NOT EXISTS idx_csgl_org_sched_started
  ON public.class_schedule_generation_logs (organization_id, schedule_id, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_csgl_failed
  ON public.class_schedule_generation_logs (organization_id, status, started_at DESC)
  WHERE status IN ('failed', 'partial_failure');

-- 4. public.class_schedule_change_logs (Immutable) ----------------------------
CREATE TABLE IF NOT EXISTS public.class_schedule_change_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid,
  schedule_id uuid,
  session_id uuid,
  entity_type text NOT NULL,
  action text NOT NULL,
  change_scope text,
  field_changes jsonb NOT NULL DEFAULT '[]'::jsonb,
  affected_session_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  booking_impact_policy text,
  affected_booking_count integer NOT NULL DEFAULT 0,
  reason text,
  approval_request_id uuid REFERENCES public.approval_requests(id) ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  request_id text,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT cscl_branch_fk FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT cscl_schedule_fk FOREIGN KEY (organization_id, schedule_id)
    REFERENCES public.class_schedules(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT cscl_session_fk FOREIGN KEY (organization_id, session_id)
    REFERENCES public.class_sessions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT cscl_entity_type_chk CHECK (entity_type IN (
    'series', 'session', 'exception', 'trainer_assignment',
    'facility_assignment', 'conflict', 'settings'
  )),
  CONSTRAINT cscl_scope_chk CHECK (
    change_scope IS NULL OR change_scope IN (
      'this_session_only', 'this_and_future', 'all_future_unexecuted', 'entire_schedule'
    )
  ),
  CONSTRAINT cscl_booking_policy_chk CHECK (
    booking_impact_policy IS NULL OR booking_impact_policy IN (
      'PRESERVE_AND_NOTIFY', 'REQUIRE_CONFIRMATION', 'CANCEL_AND_NOTIFY'
    )
  ),
  CONSTRAINT cscl_changes_arr_chk CHECK (jsonb_typeof(field_changes) = 'array'),
  CONSTRAINT cscl_affected_cnt_chk CHECK (affected_booking_count >= 0)
);

CREATE INDEX IF NOT EXISTS idx_cscl_org_created
  ON public.class_schedule_change_logs (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_cscl_org_session
  ON public.class_schedule_change_logs (organization_id, session_id, created_at DESC)
  WHERE session_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_cscl_org_schedule
  ON public.class_schedule_change_logs (organization_id, schedule_id, created_at DESC)
  WHERE schedule_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_class_schedule_change_logs_immutable ON public.class_schedule_change_logs;
CREATE TRIGGER trg_class_schedule_change_logs_immutable
  BEFORE UPDATE OR DELETE ON public.class_schedule_change_logs
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

-- 5. public.class_schedule_conflicts ------------------------------------------
CREATE TABLE IF NOT EXISTS public.class_schedule_conflicts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  schedule_id uuid,
  session_id uuid,
  conflicting_session_id uuid,
  resource_type text NOT NULL,
  resource_id uuid,
  conflict_code text NOT NULL,
  severity text NOT NULL,
  status text NOT NULL DEFAULT 'open',
  fingerprint text NOT NULL,
  message text NOT NULL,
  suggested_resolution text,
  conflict_starts_at timestamptz,
  conflict_ends_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  responsible_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  resolution_note text,
  resolved_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  detected_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT csc_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT csc_branch_fk FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT csc_schedule_fk FOREIGN KEY (organization_id, schedule_id)
    REFERENCES public.class_schedules(organization_id, id) ON DELETE SET NULL,
  CONSTRAINT csc_session_fk FOREIGN KEY (organization_id, session_id)
    REFERENCES public.class_sessions(organization_id, id) ON DELETE SET NULL,
  CONSTRAINT csc_conflicting_session_fk FOREIGN KEY (organization_id, conflicting_session_id)
    REFERENCES public.class_sessions(organization_id, id) ON DELETE SET NULL,
  CONSTRAINT csc_resource_type_chk CHECK (resource_type IN (
    'trainer', 'facility', 'branch', 'capacity', 'equipment', 'timezone'
  )),
  CONSTRAINT csc_severity_chk CHECK (severity IN ('blocking', 'warning', 'informational')),
  CONSTRAINT csc_status_chk CHECK (status IN ('open', 'acknowledged', 'resolved', 'dismissed')),
  CONSTRAINT csc_meta_obj_chk CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_class_schedule_conflicts_active_fp
  ON public.class_schedule_conflicts (organization_id, fingerprint)
  WHERE status IN ('open', 'acknowledged');

CREATE INDEX IF NOT EXISTS idx_csc_org_branch_status
  ON public.class_schedule_conflicts (organization_id, branch_id, status, severity, detected_at DESC);

DROP TRIGGER IF EXISTS trg_class_schedule_conflicts_updated_at ON public.class_schedule_conflicts;
CREATE TRIGGER trg_class_schedule_conflicts_updated_at
  BEFORE UPDATE ON public.class_schedule_conflicts
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- 6. public.class_scheduling_settings (org default + optional branch override) -
-- Note: On branch override rows (branch_id IS NOT NULL), nullable override columns
-- fall back to the org default row. Org-locked columns MUST be NULL on branch rows.
CREATE TABLE IF NOT EXISTS public.class_scheduling_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid,

  -- 1. General Scheduling Settings
  is_enabled boolean,
  default_duration_minutes integer,
  default_capacity integer,
  default_generation_horizon_days integer,
  timezone_source text,
  allow_one_time_sessions boolean,
  allow_recurring_schedules boolean,
  allow_manual_sessions boolean,
  allow_replacement_sessions boolean,
  default_publish_as_draft boolean,

  -- 2. Recurrence Settings
  default_recurrence_window_days integer,
  max_recurrence_horizon_days integer,
  allowed_recurrence_types text[],
  max_occurrences_per_request integer,
  auto_generation_enabled boolean,
  auto_generation_interval_minutes integer,

  -- 3. Trainer Settings
  require_primary_trainer boolean,
  allow_multiple_trainers boolean,
  allow_assistant_trainers boolean,
  enforce_trainer_availability boolean,
  enforce_trainer_branch_assignment boolean,
  trainer_buffer_minutes integer,
  trainer_conflict_warning_policy text,

  -- 4. Facility Settings
  require_facility_assignment boolean,
  enforce_facility_capacity boolean,
  enforce_facility_compatibility boolean,
  setup_buffer_minutes integer,
  cleanup_buffer_minutes integer,
  enforce_facility_maintenance boolean,

  -- 5. Capacity Settings
  default_capacity_source text,
  allow_session_specific_capacity boolean,
  max_capacity_override_policy text,
  require_capacity_override_approval boolean,
  prevent_capacity_below_bookings boolean,

  -- 6. Booking Integration Settings
  default_booking_open_minutes_before integer,
  default_booking_close_minutes_before integer,
  default_booking_impact_policy text,
  notify_members_on_change boolean,
  require_confirmation_for_material_changes boolean,
  notify_waitlist_on_cancel_or_capacity boolean,

  -- 7. Cancellation Settings
  cancellation_reason_required boolean,
  min_cancellation_notice_minutes integer,
  require_late_cancellation_approval boolean,
  notify_staff_on_cancel boolean,

  -- 8. Cross-Branch Settings (ORG-LOCKED)
  allow_org_wide_scheduling boolean,
  allow_cross_branch_trainers boolean,
  allow_cross_branch_classes boolean,
  allow_shared_facilities boolean,

  -- 9. Audit & Security Settings (enable_audit_log & restrict_cross_branch_visibility ORG-LOCKED)
  enable_audit_log boolean,
  require_approval_for_critical_changes boolean,
  allow_warning_overrides boolean,
  restrict_cross_branch_visibility boolean,

  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT css_branch_fk FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT css_bounds_chk CHECK (
    (default_duration_minutes IS NULL OR (default_duration_minutes >= 5 AND default_duration_minutes <= 480))
    AND (default_capacity IS NULL OR (default_capacity >= 1 AND default_capacity <= 1000))
    AND (default_generation_horizon_days IS NULL OR (default_generation_horizon_days >= 1 AND default_generation_horizon_days <= 365))
    AND (default_recurrence_window_days IS NULL OR (default_recurrence_window_days >= 1 AND default_recurrence_window_days <= 365))
    AND (max_recurrence_horizon_days IS NULL OR (max_recurrence_horizon_days >= 1 AND max_recurrence_horizon_days <= 730))
    AND (max_occurrences_per_request IS NULL OR (max_occurrences_per_request >= 1 AND max_occurrences_per_request <= 500))
    AND (auto_generation_interval_minutes IS NULL OR (auto_generation_interval_minutes >= 15 AND auto_generation_interval_minutes <= 1440))
    AND (trainer_buffer_minutes IS NULL OR (trainer_buffer_minutes >= 0 AND trainer_buffer_minutes <= 240))
    AND (setup_buffer_minutes IS NULL OR (setup_buffer_minutes >= 0 AND setup_buffer_minutes <= 240))
    AND (cleanup_buffer_minutes IS NULL OR (cleanup_buffer_minutes >= 0 AND cleanup_buffer_minutes <= 240))
    AND (default_booking_open_minutes_before IS NULL OR default_booking_open_minutes_before >= 0)
    AND (default_booking_close_minutes_before IS NULL OR default_booking_close_minutes_before >= 0)
    AND (min_cancellation_notice_minutes IS NULL OR min_cancellation_notice_minutes >= 0)
  ),
  CONSTRAINT css_enums_chk CHECK (
    (timezone_source IS NULL OR timezone_source IN ('branch', 'organization'))
    AND (trainer_conflict_warning_policy IS NULL OR trainer_conflict_warning_policy IN ('block', 'warn'))
    AND (default_capacity_source IS NULL OR default_capacity_source IN ('class', 'facility', 'custom'))
    AND (max_capacity_override_policy IS NULL OR max_capacity_override_policy IN ('block', 'warn_with_permission', 'require_approval'))
    AND (default_booking_impact_policy IS NULL OR default_booking_impact_policy IN ('PRESERVE_AND_NOTIFY', 'REQUIRE_CONFIRMATION', 'CANCEL_AND_NOTIFY'))
    AND (
      allowed_recurrence_types IS NULL
      OR allowed_recurrence_types <@ ARRAY['one_time', 'daily', 'weekly', 'monthly']::text[]
    )
  ),
  -- Org-locked policies cannot be overridden at branch level
  CONSTRAINT css_org_locked_chk CHECK (
    branch_id IS NULL OR (
      allow_org_wide_scheduling IS NULL
      AND allow_cross_branch_trainers IS NULL
      AND allow_cross_branch_classes IS NULL
      AND allow_shared_facilities IS NULL
      AND enable_audit_log IS NULL
      AND restrict_cross_branch_visibility IS NULL
    )
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_css_org_default
  ON public.class_scheduling_settings (organization_id)
  WHERE branch_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_css_branch_override
  ON public.class_scheduling_settings (organization_id, branch_id)
  WHERE branch_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_class_scheduling_settings_updated_at ON public.class_scheduling_settings;
CREATE TRIGGER trg_class_scheduling_settings_updated_at
  BEFORE UPDATE ON public.class_scheduling_settings
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- Seed org default settings row for every existing organization (idempotent)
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
)
SELECT
  o.id, NULL,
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
FROM public.organizations o
ON CONFLICT (organization_id) WHERE branch_id IS NULL DO NOTHING;

COMMIT;
