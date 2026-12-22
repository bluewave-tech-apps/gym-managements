-- =============================================================================
-- Migration 0010: Approval Policies, Requests, and Actions
-- Rollback: DROP TABLE IF EXISTS public.approval_actions,
--             public.approval_requests, public.approval_policies CASCADE;
-- =============================================================================

BEGIN;

CREATE TABLE public.approval_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  action_code text NOT NULL,
  required_role_id uuid REFERENCES public.roles(id) ON DELETE RESTRICT,
  required_permission_id uuid REFERENCES public.permissions(id) ON DELETE RESTRICT,
  approval_levels integer NOT NULL DEFAULT 1,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT approval_policies_org_action_key UNIQUE (organization_id, action_code),
  CONSTRAINT approval_policies_levels_chk CHECK (approval_levels BETWEEN 1 AND 5),
  CONSTRAINT approval_policies_req_chk CHECK (required_role_id IS NOT NULL OR required_permission_id IS NOT NULL)
);

COMMENT ON TABLE public.approval_policies IS 'Per-organization approval rules decoupled from RBAC execution permissions.';

CREATE TRIGGER trg_approval_policies_updated_at
  BEFORE UPDATE ON public.approval_policies
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

CREATE TABLE public.approval_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid,
  policy_id uuid REFERENCES public.approval_policies(id) ON DELETE RESTRICT,
  request_type text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  requested_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending',
  current_level integer NOT NULL DEFAULT 0,
  required_levels integer NOT NULL DEFAULT 1,
  request_payload jsonb NOT NULL,
  original_data_snapshot jsonb,
  original_snapshot_hash text,
  reason text NOT NULL,
  execution_status text NOT NULL DEFAULT 'not_executed',
  executed_at timestamptz,
  execution_error text,
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT approval_requests_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT approval_requests_status_chk CHECK (status IN ('pending', 'in_review', 'approved', 'rejected', 'cancelled')),
  CONSTRAINT approval_requests_exec_status_chk CHECK (execution_status IN ('not_executed', 'executed', 'execution_failed', 'skipped')),
  CONSTRAINT approval_requests_levels_chk CHECK (required_levels BETWEEN 1 AND 5 AND current_level BETWEEN 0 AND required_levels),
  CONSTRAINT approval_requests_reason_chk CHECK (char_length(btrim(reason)) >= 3)
);

COMMENT ON TABLE public.approval_requests IS 'Maker-checker approval requests with separate execution_status and stale snapshot protection.';

CREATE UNIQUE INDEX uq_approval_requests_idempotency
  ON public.approval_requests (organization_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX idx_approval_requests_pending
  ON public.approval_requests (organization_id, branch_id, created_at DESC)
  WHERE status IN ('pending', 'in_review');
CREATE INDEX idx_approval_requests_org_status
  ON public.approval_requests (organization_id, status, created_at DESC);
CREATE INDEX idx_approval_requests_requester
  ON public.approval_requests (requested_by, created_at DESC);

CREATE TRIGGER trg_approval_requests_updated_at
  BEFORE UPDATE ON public.approval_requests
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

CREATE TABLE public.approval_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  approval_request_id uuid NOT NULL REFERENCES public.approval_requests(id) ON DELETE RESTRICT,
  action text NOT NULL,
  step_level integer NOT NULL DEFAULT 1,
  action_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  comments text,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT approval_actions_action_chk
    CHECK (action IN ('submit', 'approve', 'reject', 'cancel', 'execute', 'execution_failed')),
  CONSTRAINT approval_actions_level_chk CHECK (step_level >= 1)
);

COMMENT ON TABLE public.approval_actions IS 'Immutable history of actions taken on approval requests.';

CREATE INDEX idx_approval_actions_request ON public.approval_actions (approval_request_id, created_at);
CREATE INDEX idx_approval_actions_actor ON public.approval_actions (action_by, created_at DESC);

-- Prevent self-approval / self-rejection (maker-checker invariant)
CREATE OR REPLACE FUNCTION app_security.enforce_approval_no_self_action()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_requested_by uuid;
BEGIN
  IF NEW.action IN ('approve', 'reject') THEN
    SELECT requested_by INTO v_requested_by
    FROM public.approval_requests
    WHERE id = NEW.approval_request_id;

    IF v_requested_by IS NOT NULL AND v_requested_by = NEW.action_by THEN
      RAISE EXCEPTION 'Self-approval or self-rejection is forbidden for approval request %',
        NEW.approval_request_id
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.enforce_approval_no_self_action() FROM PUBLIC;

CREATE TRIGGER trg_approval_actions_no_self
  BEFORE INSERT ON public.approval_actions
  FOR EACH ROW EXECUTE FUNCTION app_security.enforce_approval_no_self_action();

CREATE TRIGGER trg_approval_actions_immutable
  BEFORE UPDATE OR DELETE ON public.approval_actions
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

COMMIT;
