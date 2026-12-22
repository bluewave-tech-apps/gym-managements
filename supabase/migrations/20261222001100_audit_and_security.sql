-- =============================================================================
-- Migration 0011: Immutable Audit Logs, Audit Changes, and Security Events
-- Rollback: DROP TABLE IF EXISTS public.audit_log_changes, public.audit_logs,
--             public.security_events CASCADE;
-- =============================================================================

BEGIN;

CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid,
  actor_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  source text NOT NULL DEFAULT 'backend',
  approval_request_id uuid REFERENCES public.approval_requests(id) ON DELETE SET NULL,
  request_id text,
  ip_address inet,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT audit_logs_source_chk CHECK (source IN ('backend', 'database_trigger', 'supabase_auth', 'system_job'))
);

COMMENT ON TABLE public.audit_logs IS 'Append-only immutable audit trail of business data changes.';

CREATE INDEX idx_audit_logs_org_created
  ON public.audit_logs (organization_id, created_at DESC);
CREATE INDEX idx_audit_logs_org_entity
  ON public.audit_logs (organization_id, entity_type, entity_id, created_at DESC);
CREATE INDEX idx_audit_logs_actor_created
  ON public.audit_logs (actor_user_id, created_at DESC)
  WHERE actor_user_id IS NOT NULL;
CREATE INDEX idx_audit_logs_request_id
  ON public.audit_logs (request_id)
  WHERE request_id IS NOT NULL;

CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

-- Per-field audit diffs -------------------------------------------------------
CREATE TABLE public.audit_log_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audit_log_id uuid NOT NULL REFERENCES public.audit_logs(id) ON DELETE RESTRICT,
  field_name text NOT NULL,
  old_value jsonb,
  new_value jsonb
);

COMMENT ON TABLE public.audit_log_changes IS 'Append-only redacted old/new field values attached to audit_logs.';

CREATE INDEX idx_audit_log_changes_log ON public.audit_log_changes (audit_log_id);

CREATE TRIGGER trg_audit_log_changes_immutable
  BEFORE UPDATE OR DELETE ON public.audit_log_changes
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

-- Separate security event log -------------------------------------------------
CREATE TABLE public.security_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid,
  actor_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  severity text NOT NULL DEFAULT 'info',
  target_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  request_id text,
  ip_address inet,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT security_events_type_chk CHECK (event_type IN (
    'login_failed',
    'login_succeeded',
    'suspicious_auth',
    'unauthorized_access',
    'permission_denied',
    'account_suspended',
    'account_reactivated',
    'org_suspended',
    'invitation_created',
    'invitation_revoked',
    'invitation_abuse',
    'role_assigned',
    'role_revoked',
    'role_modified',
    'override_changed',
    'privilege_escalation_attempt',
    'self_approval_attempt',
    'mfa_enrolled',
    'mfa_disabled',
    'mfa_challenge_failed',
    'password_changed',
    'password_reset',
    'admin_security_op'
  )),
  CONSTRAINT security_events_severity_chk CHECK (severity IN ('info', 'low', 'medium', 'high', 'critical')),
  CONSTRAINT security_events_metadata_obj_chk CHECK (jsonb_typeof(metadata) = 'object')
);

COMMENT ON TABLE public.security_events IS 'Append-only security event stream separated from business audit_logs.';

CREATE INDEX idx_security_events_org_created
  ON public.security_events (organization_id, created_at DESC);
CREATE INDEX idx_security_events_type_severity
  ON public.security_events (event_type, severity, created_at DESC);
CREATE INDEX idx_security_events_actor_created
  ON public.security_events (actor_user_id, created_at DESC)
  WHERE actor_user_id IS NOT NULL;
CREATE INDEX idx_security_events_target_created
  ON public.security_events (target_user_id, created_at DESC)
  WHERE target_user_id IS NOT NULL;

CREATE TRIGGER trg_security_events_immutable
  BEFORE UPDATE OR DELETE ON public.security_events
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

COMMIT;
