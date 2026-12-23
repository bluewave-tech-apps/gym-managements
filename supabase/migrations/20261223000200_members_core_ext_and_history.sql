-- =============================================================================
-- Migration 20261223000200: Members Core Extensions, Status History, Merges, Import Jobs & Security Fixes
-- Rollback:
--   DROP TABLE IF EXISTS public.member_import_jobs, public.member_merges, public.member_status_history CASCADE;
-- =============================================================================

BEGIN;

-- 1. Additive extensions on public.members ------------------------------------
ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS middle_name text,
  ADD COLUMN IF NOT EXISTS nationality_country_id uuid REFERENCES public.geo_countries(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS preferred_branch_id uuid,
  ADD COLUMN IF NOT EXISTS preferred_contact_method text NOT NULL DEFAULT 'phone',
  ADD COLUMN IF NOT EXISTS merged_into_member_id uuid,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

ALTER TABLE public.members
  DROP CONSTRAINT IF EXISTS members_preferred_branch_fk,
  DROP CONSTRAINT IF EXISTS members_preferred_contact_method_chk,
  DROP CONSTRAINT IF EXISTS members_merged_into_fk,
  DROP CONSTRAINT IF EXISTS members_not_merged_into_self_chk;

ALTER TABLE public.members
  ADD CONSTRAINT members_preferred_branch_fk
    FOREIGN KEY (organization_id, preferred_branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT members_preferred_contact_method_chk
    CHECK (preferred_contact_method IN ('phone', 'email', 'whatsapp')),
  ADD CONSTRAINT members_merged_into_fk
    FOREIGN KEY (organization_id, merged_into_member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT members_not_merged_into_self_chk
    CHECK (merged_into_member_id IS NULL OR merged_into_member_id <> id);

CREATE INDEX IF NOT EXISTS idx_members_org_preferred_branch
  ON public.members (organization_id, preferred_branch_id)
  WHERE preferred_branch_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_members_org_merged_into
  ON public.members (organization_id, merged_into_member_id)
  WHERE merged_into_member_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_members_org_dob
  ON public.members (organization_id, date_of_birth)
  WHERE date_of_birth IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_members_org_gender
  ON public.members (organization_id, gender)
  WHERE gender IS NOT NULL;

COMMENT ON COLUMN public.members.preferred_branch_id IS 'Optional preferred home branch metadata; does NOT govern branch access authorization.';
COMMENT ON COLUMN public.members.registration_branch_id IS 'Branch where the member originally registered; metadata only (members are organization-owned).';
COMMENT ON COLUMN public.members.merged_into_member_id IS 'When non-null, indicates this archived record was merged into the referenced surviving member.';
COMMENT ON COLUMN public.members.deleted_at IS 'Soft-delete timestamp for archived/merged records; never physically delete referenced history.';

-- 2. Fix guard_members_self_update() to protect all 0016+ identity columns ----
CREATE OR REPLACE FUNCTION app_security.guard_members_self_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF current_user = 'authenticated'
     AND NOT app_security.is_platform_admin(auth.uid())
     AND NOT app_security.has_permission_any_scope(OLD.organization_id, 'members.update') THEN
    IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
      OR NEW.user_id IS DISTINCT FROM OLD.user_id
      OR NEW.member_number IS DISTINCT FROM OLD.member_number
      OR NEW.first_name IS DISTINCT FROM OLD.first_name
      OR NEW.middle_name IS DISTINCT FROM OLD.middle_name
      OR NEW.last_name IS DISTINCT FROM OLD.last_name
      OR NEW.primary_phone IS DISTINCT FROM OLD.primary_phone
      OR NEW.email IS DISTINCT FROM OLD.email
      OR NEW.national_id IS DISTINCT FROM OLD.national_id
      OR NEW.nationality_country_id IS DISTINCT FROM OLD.nationality_country_id
      OR NEW.registration_branch_id IS DISTINCT FROM OLD.registration_branch_id
      OR NEW.preferred_branch_id IS DISTINCT FROM OLD.preferred_branch_id
      OR NEW.status IS DISTINCT FROM OLD.status
      OR NEW.status_reason IS DISTINCT FROM OLD.status_reason
      OR NEW.joined_at IS DISTINCT FROM OLD.joined_at
      OR NEW.archived_at IS DISTINCT FROM OLD.archived_at
      OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
      OR NEW.merged_into_member_id IS DISTINCT FROM OLD.merged_into_member_id
      OR NEW.created_by IS DISTINCT FROM OLD.created_by
      OR NEW.updated_by IS DISTINCT FROM OLD.updated_by THEN
      RAISE EXCEPTION 'Forbidden: members cannot modify protected profile fields'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_members_self_update() FROM PUBLIC;

-- 3. Member Status History (append-only) --------------------------------------
CREATE TABLE IF NOT EXISTS public.member_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  member_id uuid NOT NULL,
  old_status text,
  new_status text NOT NULL,
  reason text,
  notes text,
  effective_at timestamptz NOT NULL DEFAULT now(),
  changed_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT msh_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT msh_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT msh_old_status_chk
    CHECK (old_status IS NULL OR old_status IN ('pending', 'active', 'inactive', 'blocked', 'suspended', 'archived')),
  CONSTRAINT msh_new_status_chk
    CHECK (new_status IN ('pending', 'active', 'inactive', 'blocked', 'suspended', 'archived'))
);

CREATE INDEX IF NOT EXISTS idx_msh_org_member_created
  ON public.member_status_history (organization_id, member_id, created_at DESC);

CREATE TRIGGER trg_member_status_history_immutable
  BEFORE UPDATE OR DELETE ON public.member_status_history
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

COMMENT ON TABLE public.member_status_history IS 'Immutable audit trail of every member profile status transition (independent of subscription status).';

-- Idempotent backfill of initial status history for existing members
INSERT INTO public.member_status_history (organization_id, member_id, old_status, new_status, reason, effective_at, changed_by, created_at)
SELECT m.organization_id, m.id, NULL, m.status, COALESCE(m.status_reason, 'Initial member status (backfilled)'), m.created_at, m.created_by, m.created_at
FROM public.members m
WHERE NOT EXISTS (
  SELECT 1 FROM public.member_status_history h
  WHERE h.organization_id = m.organization_id AND h.member_id = m.id
);

-- 4. Member Merges Ledger (append-only) ---------------------------------------
CREATE TABLE IF NOT EXISTS public.member_merges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  source_member_id uuid NOT NULL,
  target_member_id uuid NOT NULL,
  reason text NOT NULL,
  summary_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  merged_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  merged_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mm_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mm_source_fk
    FOREIGN KEY (organization_id, source_member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mm_target_fk
    FOREIGN KEY (organization_id, target_member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mm_diff_members_chk CHECK (source_member_id <> target_member_id),
  CONSTRAINT mm_reason_chk CHECK (char_length(btrim(reason)) >= 5),
  CONSTRAINT mm_summary_obj_chk CHECK (jsonb_typeof(summary_json) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_member_merges_org_target
  ON public.member_merges (organization_id, target_member_id, merged_at DESC);

CREATE TRIGGER trg_member_merges_immutable
  BEFORE UPDATE OR DELETE ON public.member_merges
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

COMMENT ON TABLE public.member_merges IS 'Immutable ledger recording transactional member duplicate merges and reassigned record counts.';

-- 5. Member Import Jobs -------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.member_import_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  file_name text NOT NULL,
  file_format text NOT NULL,
  total_rows integer NOT NULL DEFAULT 0,
  imported_rows integer NOT NULL DEFAULT 0,
  skipped_rows integer NOT NULL DEFAULT 0,
  failed_rows integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  column_mapping jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_report jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mij_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mij_format_chk CHECK (file_format IN ('csv', 'xlsx')),
  CONSTRAINT mij_status_chk CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  CONSTRAINT mij_counts_chk CHECK (total_rows >= 0 AND imported_rows >= 0 AND skipped_rows >= 0 AND failed_rows >= 0),
  CONSTRAINT mij_mapping_obj_chk CHECK (jsonb_typeof(column_mapping) = 'object'),
  CONSTRAINT mij_errors_arr_chk CHECK (jsonb_typeof(error_report) = 'array')
);

CREATE INDEX IF NOT EXISTS idx_member_import_jobs_org_created
  ON public.member_import_jobs (organization_id, created_at DESC);

CREATE TRIGGER trg_member_import_jobs_updated_at
  BEFORE UPDATE ON public.member_import_jobs
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.member_import_jobs IS 'Tracks CSV/Excel member import jobs, column mappings, counts, and row-level error reports.';

-- 6. Widen security_events event_type CHECK -----------------------------------
ALTER TABLE public.security_events
  DROP CONSTRAINT IF EXISTS security_events_type_chk;

ALTER TABLE public.security_events
  ADD CONSTRAINT security_events_type_chk CHECK (event_type IN (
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
    'admin_security_op',
    'qr_credential_revoked',
    'qr_credential_issued',
    'forged_qr_attempt',
    'access_override_used',
    'payment_tamper_attempt',
    'discount_threshold_exceeded',
    'medical_profile_viewed',
    'medical_profile_updated',
    'member_duplicate_overridden',
    'member_merged',
    'member_exported',
    'member_imported',
    'member_document_downloaded'
  ));

COMMIT;
