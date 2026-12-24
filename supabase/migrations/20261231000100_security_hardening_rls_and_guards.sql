-- =============================================================================
-- Migration 20261231000100: Comprehensive Security Hardening (RLS, Guards, Integrity)
--
-- Remediates:
--   SEC-A3:  Fix guard_app_users_self_update() role check + column-level UPDATE grant
--   SEC-A4:  Revoke direct authenticated INSERT/UPDATE/DELETE on roles & role_permissions
--   SEC-A5:  Branch-scoped sensitive member subtable RLS + member_guardians can_view_member
--   SEC-M14: Exclude token_hash from authenticated SELECT grants on user_invitations / member_credentials
--   SEC-M15: Column guard on employee_registration_requests self-cancel + narrow app_users_select
--   SEC-M16: BEFORE TRUNCATE triggers + REVOKE TRUNCATE on immutable logs + audit_logs/security_events branch FKs
--   SEC-M17: REVOKE ALL FROM PUBLIC on 6 SECURITY DEFINER functions
--   SEC-M19: Fix unassigned v_shift bug in record_cash_payment_atomic + stronger guard_reconciliation_sod()
--   SEC-L7:  Tighten offline_payment_intents.currency CHECK to ISO uppercase '^[A-Z]{3}$'
--
-- Rollback Strategy:
--   Each section can be reversed by restoring prior policy/grant definitions from
--   migrations 20261222001300, 20261223000500, and 20261227000600 inside a transaction.
--   Do NOT weaken guards in production without compensating server-side controls.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. SEC-A3: Fix guard_app_users_self_update() + column-level UPDATE grants
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_security.guard_app_users_self_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_authenticated_caller boolean :=
    COALESCE(current_setting('role', true), '') = 'authenticated'
    OR COALESCE(
      NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
      ''
    ) = 'authenticated';
BEGIN
  IF v_is_authenticated_caller AND NOT app_security.is_platform_admin(auth.uid()) THEN
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW.email IS DISTINCT FROM OLD.email
      OR NEW.status IS DISTINCT FROM OLD.status
      OR NEW.status_reason IS DISTINCT FROM OLD.status_reason
      OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Forbidden: cannot modify protected identity fields (id, email, status, status_reason)'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_app_users_self_update() FROM PUBLIC, anon, authenticated;

REVOKE UPDATE ON public.app_users FROM authenticated;
GRANT UPDATE (full_name, display_name, phone, avatar_url, preferred_locale)
  ON public.app_users TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. SEC-A4: Block direct PostgREST privilege escalation on roles & role_permissions
-- -----------------------------------------------------------------------------
REVOKE INSERT, UPDATE, DELETE ON public.roles FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.role_permissions FROM authenticated;

CREATE OR REPLACE FUNCTION app_security.guard_system_role_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_authenticated_caller boolean :=
    COALESCE(current_setting('role', true), '') = 'authenticated'
    OR COALESCE(
      NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
      ''
    ) = 'authenticated';
BEGIN
  IF v_is_authenticated_caller AND OLD.is_system = true AND NOT app_security.is_platform_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Forbidden: system roles cannot be modified'
      USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_system_role_mutation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_roles_guard_system_mutation ON public.roles;
CREATE TRIGGER trg_roles_guard_system_mutation
  BEFORE UPDATE OR DELETE ON public.roles
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_system_role_mutation();

-- -----------------------------------------------------------------------------
-- 3. SEC-A5: Branch-scoped sensitive member subtable authorization helper & RLS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_security.can_view_member_sensitive(
  p_org_id uuid,
  p_member_id uuid,
  p_permission text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_reg_branch uuid;
  v_pref_branch uuid;
BEGIN
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;
  IF app_security.is_platform_admin(v_uid) THEN
    RETURN true;
  END IF;

  -- Check org-wide permission first (branch_id = NULL)
  IF app_security.has_permission_for_user(v_uid, p_org_id, p_permission, NULL) THEN
    RETURN true;
  END IF;

  SELECT m.registration_branch_id, m.preferred_branch_id
  INTO v_reg_branch, v_pref_branch
  FROM public.members m
  WHERE m.organization_id = p_org_id
    AND m.id = p_member_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF v_reg_branch IS NOT NULL
     AND app_security.has_permission_for_user(v_uid, p_org_id, p_permission, v_reg_branch) THEN
    RETURN true;
  END IF;

  IF v_pref_branch IS NOT NULL
     AND v_pref_branch IS DISTINCT FROM v_reg_branch
     AND app_security.has_permission_for_user(v_uid, p_org_id, p_permission, v_pref_branch) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION app_security.can_view_member_sensitive(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_security.can_view_member_sensitive(uuid, uuid, text) TO authenticated, service_role, postgres;

-- member_status_history
DROP POLICY IF EXISTS msh_select ON public.member_status_history;
CREATE POLICY msh_select ON public.member_status_history
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR (
      app_security.can_view_member(organization_id, member_id)
      AND (
        app_security.can_view_member_sensitive(organization_id, member_id, 'members.view_history')
        OR app_security.can_view_member_sensitive(organization_id, member_id, 'audit.view')
      )
    )
  );

-- member_addresses
DROP POLICY IF EXISTS mad_select ON public.member_addresses;
CREATE POLICY mad_select ON public.member_addresses
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.organization_id = member_addresses.organization_id
        AND m.id = member_addresses.member_id
        AND m.user_id = auth.uid()
    )
    OR (
      app_security.can_view_member(organization_id, member_id)
      AND app_security.can_view_member_sensitive(organization_id, member_id, 'members.view_sensitive')
    )
  );

-- member_emergency_contacts
DROP POLICY IF EXISTS mec_select ON public.member_emergency_contacts;
CREATE POLICY mec_select ON public.member_emergency_contacts
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.organization_id = member_emergency_contacts.organization_id
        AND m.id = member_emergency_contacts.member_id
        AND m.user_id = auth.uid()
    )
    OR (
      app_security.can_view_member(organization_id, member_id)
      AND app_security.can_view_member_sensitive(organization_id, member_id, 'members.view_sensitive')
    )
  );

-- member_guardians (fix missing member/branch scope via guardian relationship)
DROP POLICY IF EXISTS mg_select ON public.member_guardians;
CREATE POLICY mg_select ON public.member_guardians
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.member_guardian_relationships mgr
      WHERE mgr.organization_id = member_guardians.organization_id
        AND mgr.guardian_id = member_guardians.id
        AND app_security.can_view_member(mgr.organization_id, mgr.member_id)
        AND (
          app_security.can_view_member_sensitive(mgr.organization_id, mgr.member_id, 'members.manage_guardians')
          OR app_security.can_view_member_sensitive(mgr.organization_id, mgr.member_id, 'members.view_sensitive')
        )
    )
  );

-- member_guardian_relationships
DROP POLICY IF EXISTS mgr_select ON public.member_guardian_relationships;
CREATE POLICY mgr_select ON public.member_guardian_relationships
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.organization_id = member_guardian_relationships.organization_id
        AND m.id = member_guardian_relationships.member_id
        AND m.user_id = auth.uid()
    )
    OR (
      app_security.can_view_member(organization_id, member_id)
      AND (
        app_security.can_view_member_sensitive(organization_id, member_id, 'members.manage_guardians')
        OR app_security.can_view_member_sensitive(organization_id, member_id, 'members.view_sensitive')
      )
    )
  );

-- member_medical_profiles (STRICT branch-scoped members.view_medical)
DROP POLICY IF EXISTS mmp_select ON public.member_medical_profiles;
CREATE POLICY mmp_select ON public.member_medical_profiles
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR (
      app_security.can_view_member(organization_id, member_id)
      AND app_security.can_view_member_sensitive(organization_id, member_id, 'members.view_medical')
    )
  );

-- member_documents
DROP POLICY IF EXISTS md_select ON public.member_documents;
CREATE POLICY md_select ON public.member_documents
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.organization_id = member_documents.organization_id
        AND m.id = member_documents.member_id
        AND m.user_id = auth.uid()
    )
    OR (
      app_security.can_view_member(organization_id, member_id)
      AND app_security.can_view_member_sensitive(organization_id, member_id, 'members.view_documents')
    )
  );

-- member_notes
DROP POLICY IF EXISTS mn_select ON public.member_notes;
CREATE POLICY mn_select ON public.member_notes
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR (
      app_security.can_view_member(organization_id, member_id)
      AND (
        (
          visibility = 'internal'
          AND (
            app_security.can_view_member_sensitive(organization_id, member_id, 'members.view_notes')
            OR app_security.can_view_member_sensitive(organization_id, member_id, 'members.manage_notes')
          )
        )
        OR (
          visibility = 'restricted'
          AND (
            app_security.can_view_member_sensitive(organization_id, member_id, 'members.manage_notes')
            OR app_security.can_view_member_sensitive(organization_id, member_id, 'members.view_sensitive')
          )
        )
      )
    )
  );

-- -----------------------------------------------------------------------------
-- 4. SEC-M14: Exclude token_hash columns from authenticated SELECT privileges
-- -----------------------------------------------------------------------------
REVOKE SELECT ON public.user_invitations FROM authenticated;
DO $$
DECLARE
  v_cols text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
  INTO v_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'user_invitations'
    AND column_name <> 'token_hash';

  IF v_cols IS NOT NULL THEN
    EXECUTE format('GRANT SELECT (%s) ON public.user_invitations TO authenticated', v_cols);
  END IF;
END $$;

REVOKE SELECT ON public.member_credentials FROM authenticated;
DO $$
DECLARE
  v_cols text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
  INTO v_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'member_credentials'
    AND column_name <> 'token_hash';

  IF v_cols IS NOT NULL THEN
    EXECUTE format('GRANT SELECT (%s) ON public.member_credentials TO authenticated', v_cols);
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 5. SEC-M15: Column guard on registration self-cancel + narrow app_users_select
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_security.guard_reg_request_self_cancel()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_authenticated_caller boolean :=
    COALESCE(current_setting('role', true), '') = 'authenticated'
    OR COALESCE(
      NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
      ''
    ) = 'authenticated';
BEGIN
  IF v_is_authenticated_caller
     AND OLD.applicant_user_id = auth.uid()
     AND NOT app_security.is_platform_admin(auth.uid())
     AND NOT app_security.has_permission_any_scope(OLD.organization_id, 'employees.requests.review') THEN
    IF NEW.status <> 'cancelled'
      OR OLD.status <> 'pending'
      OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
      OR NEW.applicant_user_id IS DISTINCT FROM OLD.applicant_user_id
      OR NEW.requested_branch_id IS DISTINCT FROM OLD.requested_branch_id
      OR NEW.requested_job_title IS DISTINCT FROM OLD.requested_job_title
      OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
      OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
      OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
      OR NEW.created_employee_id IS DISTINCT FROM OLD.created_employee_id THEN
      RAISE EXCEPTION 'Forbidden: applicants may only cancel their own pending request'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_reg_request_self_cancel() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_emp_reg_req_guard_self_cancel ON public.employee_registration_requests;
CREATE TRIGGER trg_emp_reg_req_guard_self_cancel
  BEFORE UPDATE ON public.employee_registration_requests
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_reg_request_self_cancel();

-- Restrict app_users_select so ordinary members cannot enumerate org PII
DROP POLICY IF EXISTS app_users_select ON public.app_users;
CREATE POLICY app_users_select ON public.app_users
  FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR app_security.is_platform_admin(auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.organization_memberships om
      WHERE om.user_id = app_users.id
        AND om.status IN ('active', 'pending')
        AND (
          app_security.has_permission_any_scope(om.organization_id, 'employees.view')
          OR app_security.has_permission_any_scope(om.organization_id, 'members.view')
        )
    )
  );

-- Minimal safe profile view for within-org display names / avatars only
CREATE OR REPLACE VIEW public.org_member_profiles_safe AS
SELECT
  u.id,
  om.organization_id,
  u.display_name,
  u.avatar_url
FROM public.app_users u
JOIN public.organization_memberships om ON om.user_id = u.id
WHERE om.status = 'active'
  AND u.status = 'active'
  AND app_security.has_active_membership(om.organization_id, auth.uid());

GRANT SELECT ON public.org_member_profiles_safe TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. SEC-M16: BEFORE TRUNCATE guards, REVOKE TRUNCATE, and audit branch FKs
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_security.prevent_log_truncate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Forbidden: immutable table % cannot be truncated', TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION app_security.prevent_log_truncate() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  v_tbl text;
  v_immutable_tables text[] := ARRAY[
    'audit_logs',
    'audit_log_changes',
    'security_events',
    'approval_actions',
    'subscription_status_history',
    'subscription_benefit_snapshots',
    'member_status_history',
    'entitlement_usage_ledger',
    'membership_plan_approval_logs',
    'membership_plan_audit_logs',
    'cash_shift_transactions',
    'financial_transactions',
    'payment_refunds',
    'class_schedule_change_logs',
    'class_schedule_generation_logs',
    'member_program_status_history',
    'member_program_extensions',
    'training_program_audit_logs',
    'trainer_program_reviews'
  ];
BEGIN
  FOREACH v_tbl IN ARRAY v_immutable_tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = v_tbl
    ) THEN
      EXECUTE format('REVOKE TRUNCATE ON TABLE public.%I FROM authenticated, anon, service_role', v_tbl);
      EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_no_truncate ON public.%I', v_tbl, v_tbl);
      EXECUTE format(
        'CREATE TRIGGER trg_%I_no_truncate BEFORE TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION app_security.prevent_log_truncate()',
        v_tbl,
        v_tbl
      );
    END IF;
  END LOOP;
END $$;

-- Add row-level immutability to class_schedule_generation_logs
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'class_schedule_generation_logs'
  ) THEN
    DROP TRIGGER IF EXISTS trg_class_sched_gen_logs_immutable ON public.class_schedule_generation_logs;
    CREATE TRIGGER trg_class_sched_gen_logs_immutable
      BEFORE UPDATE OR DELETE ON public.class_schedule_generation_logs
      FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();
  END IF;
END $$;

-- Composite branch FKs on audit_logs & security_events (NOT VALID to avoid failing on historical rows)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_audit_logs_org_branch'
  ) THEN
    ALTER TABLE public.audit_logs
      ADD CONSTRAINT fk_audit_logs_org_branch
      FOREIGN KEY (organization_id, branch_id)
      REFERENCES public.branches (organization_id, id)
      NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_security_events_org_branch'
  ) THEN
    ALTER TABLE public.security_events
      ADD CONSTRAINT fk_security_events_org_branch
      FOREIGN KEY (organization_id, branch_id)
      REFERENCES public.branches (organization_id, id)
      NOT VALID;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 7. SEC-M17: Revoke default PUBLIC EXECUTE on 6 uncovered SECURITY DEFINER functions
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_sig text;
  v_sigs text[] := ARRAY[
    'app_security.sync_session_trainer_before_insert()',
    'app_security.sync_session_trainers_after_update()',
    'app_security.bootstrap_org_operations_defaults(uuid)',
    'app_security.guard_training_program_version_immutable()',
    'app_security.guard_training_program_version_child_immutable()',
    'app_security.guard_member_training_program_integrity()'
  ];
BEGIN
  FOREACH v_sig IN ARRAY v_sigs LOOP
    IF to_regprocedure(v_sig) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', v_sig);
    END IF;
  END LOOP;
  IF to_regprocedure('app_security.bootstrap_org_operations_defaults(uuid)') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION app_security.bootstrap_org_operations_defaults(uuid)
      TO service_role, postgres;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 8. SEC-M19: Fix unassigned v_shift bug + harden guard_reconciliation_sod()
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_security.guard_reconciliation_sod()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_enforce boolean := true;
  v_shift_opened_by uuid;
  v_responsible_user_id uuid;
BEGIN
  IF NEW.status IN ('approved', 'rejected') AND NEW.reviewed_by IS NOT NULL THEN
    SELECT COALESCE(fs.enforce_reconciliation_sod, true)
    INTO v_enforce
    FROM public.financial_settings fs
    WHERE fs.organization_id = NEW.organization_id;

    IF v_enforce THEN
      IF NEW.reviewed_by = NEW.submitted_by THEN
        RAISE EXCEPTION 'Reconciliation submitter cannot review or approve their own submission'
          USING ERRCODE = '42501';
      END IF;

      SELECT cs.opened_by, e.user_id
      INTO v_shift_opened_by, v_responsible_user_id
      FROM public.cash_shifts cs
      LEFT JOIN public.employees e
        ON e.organization_id = cs.organization_id AND e.id = cs.responsible_employee_id
      WHERE cs.organization_id = NEW.organization_id
        AND cs.id = NEW.cash_shift_id;

      IF NEW.reviewed_by IS NOT DISTINCT FROM v_shift_opened_by
         OR (v_responsible_user_id IS NOT NULL AND NEW.reviewed_by = v_responsible_user_id) THEN
        RAISE EXCEPTION 'Shift opener or responsible cashier cannot review or approve this reconciliation'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_reconciliation_sod() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_security.record_cash_payment_atomic(
  p_org_id uuid,
  p_subscription_id uuid,
  p_cash_shift_id uuid,
  p_amount numeric,
  p_currency_code char(3),
  p_actor_user_id uuid,
  p_notes text,
  p_idempotency_key text,
  p_correlation_id text DEFAULT NULL
)
RETURNS TABLE (
  payment_id uuid,
  payment_number text,
  payment_status text,
  subscription_status text,
  invoice_id uuid,
  invoice_number text,
  receipt_id uuid,
  receipt_number text,
  replayed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing record;
  v_sub record;
  v_method record;
  v_shift record;
  v_emp record;
  v_pay_num text;
  v_pay_id uuid;
  v_comp record;
  v_docs record;
  v_require_shift boolean := true;
  v_shift_loaded boolean := false;
BEGIN
  -- Idempotency replay
  SELECT p.* INTO v_existing
  FROM public.payments p
  WHERE p.organization_id = p_org_id AND p.idempotency_key = p_idempotency_key;

  IF FOUND THEN
    SELECT s.status INTO v_sub FROM public.membership_subscriptions s WHERE s.id = v_existing.subscription_id;
    RETURN QUERY
    SELECT
      v_existing.id,
      v_existing.payment_number,
      v_existing.status,
      COALESCE(v_sub.status, 'unknown'),
      i.id,
      i.invoice_number,
      r.id,
      r.receipt_number,
      true
    FROM public.payments p2
    LEFT JOIN public.invoices i ON i.payment_id = p2.id
    LEFT JOIN public.payment_receipts r ON r.payment_id = p2.id
    WHERE p2.id = v_existing.id;
    RETURN;
  END IF;

  SELECT s.* INTO v_sub
  FROM public.membership_subscriptions s
  WHERE s.organization_id = p_org_id AND s.id = p_subscription_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subscription not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_sub.status <> 'pending_payment' THEN
    RAISE EXCEPTION 'Subscription is not awaiting payment (current: %)', v_sub.status
      USING ERRCODE = '23514';
  END IF;

  SELECT pm.* INTO v_method
  FROM public.payment_methods pm
  WHERE pm.organization_id = p_org_id AND pm.code = 'cash' AND pm.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cash payment method is not enabled' USING ERRCODE = '23514';
  END IF;

  SELECT COALESCE(fs.require_open_shift_for_cash, true)
  INTO v_require_shift
  FROM public.organizations o
  LEFT JOIN public.financial_settings fs ON fs.organization_id = o.id
  WHERE o.id = p_org_id;

  IF v_require_shift AND p_cash_shift_id IS NULL THEN
    RAISE EXCEPTION 'An active cash register shift is required for cash payments'
      USING ERRCODE = '23514';
  END IF;

  -- Validate & load shift whenever p_cash_shift_id is provided (prevents unassigned v_shift crash)
  IF p_cash_shift_id IS NOT NULL THEN
    SELECT cs.* INTO v_shift
    FROM public.cash_shifts cs
    WHERE cs.organization_id = p_org_id AND cs.id = p_cash_shift_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Cash shift not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_shift.status <> 'open' THEN
      RAISE EXCEPTION 'Cash shift is not open (current: %)', v_shift.status
        USING ERRCODE = '23514';
    END IF;

    IF v_shift.branch_id <> v_sub.branch_id THEN
      RAISE EXCEPTION 'Cash shift belongs to a different branch than the subscription'
        USING ERRCODE = '23514';
    END IF;

    IF v_shift.currency_code <> v_sub.currency_code THEN
      RAISE EXCEPTION 'Cash shift currency (%) does not match subscription currency (%)',
        v_shift.currency_code, v_sub.currency_code
        USING ERRCODE = '23514';
    END IF;

    SELECT e.user_id INTO v_emp
    FROM public.employees e
    WHERE e.organization_id = p_org_id AND e.id = v_shift.responsible_employee_id;

    IF v_emp.user_id IS DISTINCT FROM p_actor_user_id THEN
      RAISE EXCEPTION 'Only the responsible employee can record cash payments on this shift'
        USING ERRCODE = '42501';
    END IF;

    v_shift_loaded := true;
  END IF;

  v_pay_num := app_security.next_document_number(p_org_id, v_sub.branch_id, 'payment', now());

  INSERT INTO public.payments (
    organization_id, payment_number, member_id, subscription_id, branch_id,
    payment_method_id, cash_shift_id, amount, currency_code, status,
    payment_date, received_by, idempotency_key, notes
  ) VALUES (
    p_org_id, v_pay_num, v_sub.member_id, v_sub.id, v_sub.branch_id,
    v_method.id, p_cash_shift_id, round(p_amount, 2), p_currency_code, 'pending',
    now(), p_actor_user_id, p_idempotency_key, p_notes
  )
  RETURNING id INTO v_pay_id;

  SELECT * INTO v_comp
  FROM app_security.complete_payment_and_activate(p_org_id, v_pay_id, p_actor_user_id);

  IF v_shift_loaded THEN
    INSERT INTO public.cash_shift_transactions (
      organization_id, branch_id, register_id, cash_shift_id,
      transaction_type, direction, amount, currency_code,
      reference_type, reference_id, reason, performed_by, idempotency_key
    ) VALUES (
      p_org_id, v_shift.branch_id, v_shift.register_id, v_shift.id,
      'cash_payment', 'in', round(p_amount, 2), p_currency_code,
      'payment', v_pay_id, 'Cash payment ' || v_pay_num, p_actor_user_id,
      'cash_pay:' || v_pay_id::text
    );
  END IF;

  SELECT * INTO v_docs
  FROM app_security.generate_invoice_and_receipt(p_org_id, v_pay_id, p_actor_user_id, p_correlation_id);

  RETURN QUERY SELECT
    v_pay_id, v_pay_num, v_comp.payment_status, v_comp.subscription_status,
    v_docs.invoice_id, v_docs.invoice_number, v_docs.receipt_id, v_docs.receipt_number, false;
END;
$$;

REVOKE ALL ON FUNCTION app_security.record_cash_payment_atomic(uuid, uuid, uuid, numeric, char, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_security.record_cash_payment_atomic(uuid, uuid, uuid, numeric, char, uuid, text, text, text) TO service_role, postgres;

-- -----------------------------------------------------------------------------
-- 9. SEC-L7: Tighten offline_payment_intents.currency CHECK constraint
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'offline_payment_intents'
  ) THEN
    ALTER TABLE public.offline_payment_intents
      DROP CONSTRAINT IF EXISTS offline_payment_intents_currency_check;
    ALTER TABLE public.offline_payment_intents
      ADD CONSTRAINT offline_payment_intents_currency_iso_check
      CHECK (currency ~ '^[A-Z]{3}$') NOT VALID;
  END IF;
END $$;

COMMIT;
