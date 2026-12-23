-- =============================================================================
-- Migration 20261229000700: Lifecycle, Pause Periods, Extensions & Audit Logs
-- - All history and audit tables are append-only (enforced via prevent_log_mutation
--   trigger in migration 000800).
-- - Pause periods are decoupled from planned_end_date (manual extension only).
-- =============================================================================

BEGIN;

-- 1. Member Program Status History (append-only) ------------------------------
CREATE TABLE IF NOT EXISTS public.member_program_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  member_program_id uuid NOT NULL,
  from_status text,
  to_status text NOT NULL,
  reason text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  changed_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mpsh_program_fk
    FOREIGN KEY (organization_id, member_program_id)
    REFERENCES public.member_training_programs(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mpsh_from_chk CHECK (from_status IS NULL OR from_status IN ('scheduled', 'active', 'paused', 'completed', 'cancelled')),
  CONSTRAINT mpsh_to_chk CHECK (to_status IN ('scheduled', 'active', 'paused', 'completed', 'cancelled'))
);

CREATE INDEX IF NOT EXISTS idx_mpsh_program
  ON public.member_program_status_history (member_program_id, created_at DESC);

-- 2. Member Program Pause Periods (at most 1 open pause per program) ----------
CREATE TABLE IF NOT EXISTS public.member_program_pause_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  member_program_id uuid NOT NULL,
  paused_at timestamptz NOT NULL DEFAULT now(),
  paused_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  pause_reason text,
  resumed_at timestamptz,
  resumed_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  resume_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mppp_program_fk
    FOREIGN KEY (organization_id, member_program_id)
    REFERENCES public.member_training_programs(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mppp_times_chk CHECK (resumed_at IS NULL OR resumed_at >= paused_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_mppp_one_open_pause
  ON public.member_program_pause_periods (member_program_id)
  WHERE resumed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_mppp_program
  ON public.member_program_pause_periods (member_program_id, paused_at DESC);

COMMENT ON TABLE public.member_program_pause_periods IS 'Manual pause/resume history. Pausing a program never automatically extends planned_end_date.';

-- 3. Member Program Extensions (append-only) ----------------------------------
CREATE TABLE IF NOT EXISTS public.member_program_extensions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  member_program_id uuid NOT NULL,
  previous_planned_end_date date NOT NULL,
  new_planned_end_date date NOT NULL,
  extension_days integer NOT NULL,
  reason text,
  extended_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mpext_program_fk
    FOREIGN KEY (organization_id, member_program_id)
    REFERENCES public.member_training_programs(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mpext_dates_chk CHECK (new_planned_end_date > previous_planned_end_date),
  CONSTRAINT mpext_days_chk CHECK (extension_days >= 1 AND extension_days = (new_planned_end_date - previous_planned_end_date))
);

CREATE INDEX IF NOT EXISTS idx_mpext_program
  ON public.member_program_extensions (member_program_id, created_at DESC);

-- 4. Training Program Audit Logs (append-only, program-scoped diff timeline) --
CREATE TABLE IF NOT EXISTS public.training_program_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid,
  member_program_id uuid,
  program_id uuid,
  entity_type text NOT NULL,
  entity_id uuid,
  action text NOT NULL,
  old_values jsonb,
  new_values jsonb,
  reason text,
  changed_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT tpal_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT tpal_member_prog_fk
    FOREIGN KEY (organization_id, member_program_id)
    REFERENCES public.member_training_programs(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT tpal_program_fk
    FOREIGN KEY (organization_id, program_id)
    REFERENCES public.training_programs(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT tpal_entity_chk CHECK (char_length(btrim(entity_type)) BETWEEN 2 AND 80),
  CONSTRAINT tpal_action_chk CHECK (char_length(btrim(action)) BETWEEN 2 AND 80)
);

CREATE INDEX IF NOT EXISTS idx_tpal_org_created
  ON public.training_program_audit_logs (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tpal_member_program
  ON public.training_program_audit_logs (member_program_id, created_at DESC)
  WHERE member_program_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tpal_program
  ON public.training_program_audit_logs (program_id, created_at DESC)
  WHERE program_id IS NOT NULL;

COMMENT ON TABLE public.training_program_audit_logs IS 'Append-only domain audit trail for template edits, snapshot customizations, trainer changes, and lifecycle actions. Paired with central public.audit_logs.';

COMMIT;
