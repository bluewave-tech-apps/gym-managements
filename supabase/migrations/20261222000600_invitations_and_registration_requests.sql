-- =============================================================================
-- Migration 0006: User Invitations and Employee Registration Requests
-- Rollback: DROP TABLE IF EXISTS public.employee_registration_requests,
--             public.user_invitations CASCADE;
-- =============================================================================

BEGIN;

CREATE TABLE public.user_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  email extensions.citext NOT NULL,
  invitation_type text NOT NULL,
  employee_id uuid,
  member_id uuid,
  intended_role_ids uuid[] NOT NULL DEFAULT '{}',
  intended_branch_ids uuid[] NOT NULL DEFAULT '{}',
  invited_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  accepted_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  resend_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT user_invitations_token_hash_key UNIQUE (token_hash),
  CONSTRAINT user_invitations_employee_fk
    FOREIGN KEY (organization_id, employee_id)
    REFERENCES public.employees(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT user_invitations_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT user_invitations_type_chk CHECK (invitation_type IN ('employee', 'member')),
  CONSTRAINT user_invitations_target_chk CHECK (
    (invitation_type = 'employee' AND employee_id IS NOT NULL AND member_id IS NULL) OR
    (invitation_type = 'member' AND member_id IS NOT NULL AND employee_id IS NULL)
  ),
  CONSTRAINT user_invitations_status_chk CHECK (status IN ('pending', 'accepted', 'expired', 'revoked')),
  CONSTRAINT user_invitations_resend_chk CHECK (resend_count >= 0),
  CONSTRAINT user_invitations_token_len_chk CHECK (char_length(token_hash) >= 64)
);

COMMENT ON TABLE public.user_invitations IS 'Single-use, time-limited, SHA-256 hashed invitations for employee and member onboarding.';
COMMENT ON COLUMN public.user_invitations.token_hash IS 'SHA-256 hex digest of CSPRNG token. Raw token is never stored.';

-- Prevent duplicate active invitations for the same org + email + purpose
CREATE UNIQUE INDEX uq_invitations_pending_target
  ON public.user_invitations (organization_id, email, invitation_type)
  WHERE status = 'pending';

CREATE INDEX idx_invitations_pending_token
  ON public.user_invitations (token_hash)
  WHERE status = 'pending';
CREATE INDEX idx_invitations_org_status
  ON public.user_invitations (organization_id, status, expires_at);

CREATE TRIGGER trg_user_invitations_updated_at
  BEFORE UPDATE ON public.user_invitations
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- Controlled employee self-registration request queue ------------------------
CREATE TABLE public.employee_registration_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  applicant_user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  requested_branch_id uuid,
  requested_job_title text NOT NULL,
  notes text,
  status text NOT NULL DEFAULT 'pending',
  reviewed_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  rejection_reason text,
  created_employee_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT emp_reg_req_branch_fk
    FOREIGN KEY (organization_id, requested_branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT emp_reg_req_employee_fk
    FOREIGN KEY (organization_id, created_employee_id)
    REFERENCES public.employees(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT emp_reg_req_status_chk CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  CONSTRAINT emp_reg_req_job_len_chk CHECK (char_length(btrim(requested_job_title)) BETWEEN 2 AND 120),
  CONSTRAINT emp_reg_req_rejection_reason_chk
    CHECK (status <> 'rejected' OR (rejection_reason IS NOT NULL AND char_length(btrim(rejection_reason)) >= 3))
);

COMMENT ON TABLE public.employee_registration_requests IS 'Pending employee self-registration queue. Grants zero permissions until approved by an authorized manager.';

CREATE UNIQUE INDEX uq_emp_reg_req_pending_applicant
  ON public.employee_registration_requests (organization_id, applicant_user_id)
  WHERE status = 'pending';

CREATE INDEX idx_emp_reg_req_org_status
  ON public.employee_registration_requests (organization_id, status, created_at DESC);
CREATE INDEX idx_emp_reg_req_applicant
  ON public.employee_registration_requests (applicant_user_id, created_at DESC);

CREATE TRIGGER trg_employee_registration_requests_updated_at
  BEFORE UPDATE ON public.employee_registration_requests
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMIT;
