-- =============================================================================
-- Migration: 20261225000400_plan_builder_approval_versioning_audit.sql
-- Purpose:
--   Dedicated Membership Plans approval workflow, publication history, and
--   immutable audit trail (mirroring major lifecycle events to public.audit_logs):
--   1. membership_plan_approval_requests
--   2. membership_plan_approval_logs (immutable)
--   3. membership_plan_publications (immutable)
--   4. membership_plan_audit_logs (immutable)
--   5. Transactional workflow functions in app_security schema:
--      - log_plan_audit
--      - validate_plan_version_publishable
--      - create_plan_draft_version
--      - submit_plan_version_for_approval
--      - decide_plan_approval_request
--      - publish_plan_version
--      - unpublish_plan_version
--      - archive_membership_plan
--      - evaluate_plan_branch_access
--   6. Change-capture trigger writing membership_plan_audit_logs on draft edits.
-- Dependencies: 20261225000300_membership_plan_entitlements_and_policies.sql
-- =============================================================================

BEGIN;

-- 1. Approval requests
CREATE TABLE public.membership_plan_approval_requests (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id           uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  membership_plan_id        uuid NOT NULL,
  plan_version_id           uuid NOT NULL,
  status                    text NOT NULL DEFAULT 'pending',
  requested_by              uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  requested_at              timestamptz NOT NULL DEFAULT now(),
  request_comments          text NULL,
  decided_by                uuid NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  decided_at                timestamptz NULL,
  decision_comments         text NULL,
  require_approval_snapshot boolean NOT NULL DEFAULT true,
  request_snapshot          jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mpar_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mpar_plan_fk FOREIGN KEY (organization_id, membership_plan_id)
    REFERENCES public.membership_plans(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mpar_version_fk FOREIGN KEY (organization_id, plan_version_id)
    REFERENCES public.membership_plan_versions(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT mpar_status_chk CHECK (
    status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text])
  ),
  CONSTRAINT mpar_no_self_decision_chk CHECK (
    decided_by IS NULL OR decided_by <> requested_by
  ),
  CONSTRAINT mpar_snapshot_obj_chk CHECK (jsonb_typeof(request_snapshot) = 'object')
);

-- At most one active pending approval request per plan version
CREATE UNIQUE INDEX uq_mpar_one_pending_per_version
  ON public.membership_plan_approval_requests (plan_version_id)
  WHERE status = 'pending';

CREATE TRIGGER trg_mpar_updated_at
  BEFORE UPDATE ON public.membership_plan_approval_requests
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- 2. Approval logs (immutable append-only)
CREATE TABLE public.membership_plan_approval_logs (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id     uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  approval_request_id uuid NOT NULL,
  membership_plan_id  uuid NOT NULL,
  plan_version_id     uuid NOT NULL,
  actor_user_id       uuid NULL REFERENCES public.app_users(id) ON DELETE SET NULL,
  action              text NOT NULL,
  before_status       text NULL,
  after_status        text NULL,
  comments            text NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mpal_request_fk FOREIGN KEY (organization_id, approval_request_id)
    REFERENCES public.membership_plan_approval_requests(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mpal_plan_fk FOREIGN KEY (organization_id, membership_plan_id)
    REFERENCES public.membership_plans(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mpal_version_fk FOREIGN KEY (organization_id, plan_version_id)
    REFERENCES public.membership_plan_versions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mpal_action_chk CHECK (
    action = ANY (ARRAY['submitted'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text, 'commented'::text])
  )
);

CREATE TRIGGER trg_mpal_immutable
  BEFORE UPDATE OR DELETE ON public.membership_plan_approval_logs
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

-- 3. Publication history (immutable append-only)
CREATE TABLE public.membership_plan_publications (
  id                            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id               uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  membership_plan_id            uuid NOT NULL,
  plan_version_id               uuid NOT NULL,
  previous_published_version_id uuid NULL,
  action                        text NOT NULL,
  published_by                  uuid NULL REFERENCES public.app_users(id) ON DELETE SET NULL,
  notes                         text NULL,
  snapshot                      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at                    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mppub_plan_fk FOREIGN KEY (organization_id, membership_plan_id)
    REFERENCES public.membership_plans(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mppub_version_fk FOREIGN KEY (organization_id, plan_version_id)
    REFERENCES public.membership_plan_versions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mppub_prev_version_fk FOREIGN KEY (organization_id, previous_published_version_id)
    REFERENCES public.membership_plan_versions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mppub_action_chk CHECK (
    action = ANY (ARRAY['published'::text, 'unpublished'::text, 'superseded'::text])
  ),
  CONSTRAINT mppub_snapshot_obj_chk CHECK (jsonb_typeof(snapshot) = 'object')
);

CREATE TRIGGER trg_mppub_immutable
  BEFORE UPDATE OR DELETE ON public.membership_plan_publications
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

-- 4. Plan audit logs (immutable append-only)
CREATE TABLE public.membership_plan_audit_logs (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id    uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  membership_plan_id uuid NOT NULL,
  plan_version_id    uuid NULL,
  actor_user_id      uuid NULL REFERENCES public.app_users(id) ON DELETE SET NULL,
  action             text NOT NULL,
  entity_type        text NOT NULL,
  entity_id          uuid NULL,
  before_data        jsonb NULL,
  after_data         jsonb NULL,
  reason             text NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mpaud_plan_fk FOREIGN KEY (organization_id, membership_plan_id)
    REFERENCES public.membership_plans(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mpaud_version_fk FOREIGN KEY (organization_id, plan_version_id)
    REFERENCES public.membership_plan_versions(organization_id, id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_mpaud_immutable
  BEFORE UPDATE OR DELETE ON public.membership_plan_audit_logs
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

-- 5. Centralized audit helper (writes plan audit log + optionally mirrors to global audit_logs)
CREATE OR REPLACE FUNCTION app_security.log_plan_audit(
  p_org_id uuid,
  p_plan_id uuid,
  p_version_id uuid,
  p_actor_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_before jsonb DEFAULT NULL,
  p_after jsonb DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_mirror_global boolean DEFAULT true,
  p_source text DEFAULT 'backend'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_audit_id uuid;
  v_safe_source text;
BEGIN
  INSERT INTO public.membership_plan_audit_logs (
    organization_id, membership_plan_id, plan_version_id, actor_user_id,
    action, entity_type, entity_id, before_data, after_data, reason
  ) VALUES (
    p_org_id, p_plan_id, p_version_id, p_actor_id,
    p_action, p_entity_type, p_entity_id, p_before, p_after, p_reason
  )
  RETURNING id INTO v_audit_id;

  IF p_mirror_global THEN
    v_safe_source := CASE
      WHEN p_source IN ('backend', 'database_trigger', 'supabase_auth', 'system_job') THEN p_source
      ELSE 'backend'
    END;
    INSERT INTO public.audit_logs (
      organization_id, actor_user_id, action, entity_type, entity_id, source
    ) VALUES (
      p_org_id, p_actor_id, p_action, p_entity_type, COALESCE(p_entity_id, p_plan_id), v_safe_source
    );
  END IF;

  RETURN v_audit_id;
END;
$$;

REVOKE ALL ON FUNCTION app_security.log_plan_audit(uuid, uuid, uuid, uuid, text, text, uuid, jsonb, jsonb, text, boolean, text) FROM PUBLIC;

-- 6. Validate publish readiness
CREATE OR REPLACE FUNCTION app_security.validate_plan_version_publishable(
  p_org_id uuid,
  p_version_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ver record;
  v_price_count integer;
  v_cust_count integer;
  v_branch_count integer;
  v_channel_count integer;
BEGIN
  SELECT * INTO v_ver
  FROM public.membership_plan_versions
  WHERE organization_id = p_org_id AND id = p_version_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Plan version not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT count(*) INTO v_price_count
  FROM public.membership_plan_prices
  WHERE organization_id = p_org_id
    AND plan_version_id = p_version_id
    AND is_active = true;

  IF v_price_count = 0 THEN
    RAISE EXCEPTION 'At least one active price is required before submitting or publishing a plan version.'
      USING ERRCODE = '22023';
  END IF;

  IF v_ver.customer_eligibility_mode = 'selected' THEN
    SELECT count(*) INTO v_cust_count
    FROM public.membership_plan_customer_types
    WHERE organization_id = p_org_id AND plan_version_id = p_version_id;

    IF v_cust_count = 0 THEN
      RAISE EXCEPTION 'At least one customer type must be selected when customer_eligibility_mode is "selected".'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  IF v_ver.branch_availability_mode = 'selected_branches' THEN
    SELECT count(*) INTO v_branch_count
    FROM public.membership_plan_branch_access
    WHERE organization_id = p_org_id
      AND plan_version_id = p_version_id
      AND access_rule = 'allow';

    IF v_branch_count = 0 THEN
      RAISE EXCEPTION 'At least one allowed branch must be configured when branch_availability_mode is "selected_branches".'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  SELECT count(*) INTO v_channel_count
  FROM public.membership_plan_sales_channels
  WHERE organization_id = p_org_id
    AND plan_version_id = p_version_id
    AND is_enabled = true;

  IF v_channel_count = 0 THEN
    RAISE EXCEPTION 'At least one sales channel must be enabled before publishing a plan version.'
      USING ERRCODE = '22023';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION app_security.validate_plan_version_publishable(uuid, uuid) FROM PUBLIC;

-- 7. Clone an existing version into a new draft version
CREATE OR REPLACE FUNCTION app_security.create_plan_draft_version(
  p_org_id uuid,
  p_plan_id uuid,
  p_source_version_id uuid,
  p_actor_id uuid,
  p_change_summary text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_src record;
  v_next_num integer;
  v_new_id uuid;
BEGIN
  PERFORM 1 FROM public.membership_plans
  WHERE organization_id = p_org_id AND id = p_plan_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Membership plan not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_src
  FROM public.membership_plan_versions
  WHERE organization_id = p_org_id
    AND membership_plan_id = p_plan_id
    AND id = p_source_version_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Source plan version not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT COALESCE(MAX(version_number), 0) + 1 INTO v_next_num
  FROM public.membership_plan_versions
  WHERE membership_plan_id = p_plan_id;

  INSERT INTO public.membership_plan_versions (
    organization_id, membership_plan_id, version_number, status,
    name_snapshot, description_snapshot,
    duration_value, duration_unit, start_date_policy, allow_custom_duration,
    branch_availability_mode, customer_eligibility_mode, class_consumption_mode,
    effective_from, effective_until, change_summary, created_by
  ) VALUES (
    p_org_id, p_plan_id, v_next_num, 'draft',
    v_src.name_snapshot, v_src.description_snapshot,
    v_src.duration_value, v_src.duration_unit, v_src.start_date_policy, v_src.allow_custom_duration,
    v_src.branch_availability_mode, v_src.customer_eligibility_mode, v_src.class_consumption_mode,
    v_src.effective_from, v_src.effective_until, p_change_summary, p_actor_id
  )
  RETURNING id INTO v_new_id;

  -- Clone prices
  INSERT INTO public.membership_plan_prices (
    organization_id, plan_version_id, currency_id, amount, original_amount,
    min_allowed_price, default_discount_amount, tax_rate_percent, tax_inclusive,
    is_active, valid_from, valid_until
  )
  SELECT
    p_org_id, v_new_id, currency_id, amount, original_amount,
    min_allowed_price, default_discount_amount, tax_rate_percent, tax_inclusive,
    is_active, valid_from, valid_until
  FROM public.membership_plan_prices
  WHERE organization_id = p_org_id AND plan_version_id = p_source_version_id;

  -- Clone entitlements
  INSERT INTO public.membership_plan_entitlements (
    organization_id, plan_version_id, benefit_type_id, is_enabled, is_optional,
    is_unlimited, quantity, limit_type, reset_policy, reset_anchor,
    carry_forward_policy, carry_forward_limit, freeze_behavior, usage_rules, config_value
  )
  SELECT
    p_org_id, v_new_id, benefit_type_id, is_enabled, is_optional,
    is_unlimited, quantity, limit_type, reset_policy, reset_anchor,
    carry_forward_policy, carry_forward_limit, freeze_behavior, usage_rules, config_value
  FROM public.membership_plan_entitlements
  WHERE organization_id = p_org_id AND plan_version_id = p_source_version_id;

  -- Clone freeze policy
  INSERT INTO public.membership_plan_freeze_policies (
    organization_id, plan_version_id, is_enabled, max_freeze_count,
    max_freeze_days, min_freeze_days, max_single_freeze_days, requires_approval, freeze_fee_amount
  )
  SELECT
    p_org_id, v_new_id, is_enabled, max_freeze_count,
    max_freeze_days, min_freeze_days, max_single_freeze_days, requires_approval, freeze_fee_amount
  FROM public.membership_plan_freeze_policies
  WHERE organization_id = p_org_id AND plan_version_id = p_source_version_id;

  -- Clone guest pass policy
  INSERT INTO public.membership_plan_guest_pass_policies (
    organization_id, plan_version_id, is_enabled, is_unlimited, quantity,
    reset_policy, max_per_guest_per_month, same_branch_only, requires_approval, guest_restrictions
  )
  SELECT
    p_org_id, v_new_id, is_enabled, is_unlimited, quantity,
    reset_policy, max_per_guest_per_month, same_branch_only, requires_approval, guest_restrictions
  FROM public.membership_plan_guest_pass_policies
  WHERE organization_id = p_org_id AND plan_version_id = p_source_version_id;

  -- Clone class policy
  INSERT INTO public.membership_plan_class_policies (
    organization_id, plan_version_id, is_enabled, consumption_mode,
    no_show_consumes, late_cancel_consumes, max_bookings_per_day, max_bookings_per_week,
    advance_booking_days, cancellation_deadline_minutes, allow_waitlist, notes
  )
  SELECT
    p_org_id, v_new_id, is_enabled, consumption_mode,
    no_show_consumes, late_cancel_consumes, max_bookings_per_day, max_bookings_per_week,
    advance_booking_days, cancellation_deadline_minutes, allow_waitlist, notes
  FROM public.membership_plan_class_policies
  WHERE organization_id = p_org_id AND plan_version_id = p_source_version_id;

  -- Clone branch access
  INSERT INTO public.membership_plan_branch_access (
    organization_id, plan_version_id, branch_id, access_rule, can_sell, can_access
  )
  SELECT p_org_id, v_new_id, branch_id, access_rule, can_sell, can_access
  FROM public.membership_plan_branch_access
  WHERE organization_id = p_org_id AND plan_version_id = p_source_version_id;

  -- Clone customer eligibility
  INSERT INTO public.membership_plan_customer_types (
    organization_id, plan_version_id, customer_type_id
  )
  SELECT p_org_id, v_new_id, customer_type_id
  FROM public.membership_plan_customer_types
  WHERE organization_id = p_org_id AND plan_version_id = p_source_version_id;

  -- Clone restrictions
  INSERT INTO public.membership_plan_restrictions (
    organization_id, plan_version_id, min_age, max_age, gender_restriction,
    max_active_subscriptions_per_member, max_total_sales, new_members_only,
    allow_renewal, allow_upgrade, allow_downgrade, purchase_window_start, purchase_window_end
  )
  SELECT
    p_org_id, v_new_id, min_age, max_age, gender_restriction,
    max_active_subscriptions_per_member, max_total_sales, new_members_only,
    allow_renewal, allow_upgrade, allow_downgrade, purchase_window_start, purchase_window_end
  FROM public.membership_plan_restrictions
  WHERE organization_id = p_org_id AND plan_version_id = p_source_version_id;

  -- Clone sales channels
  INSERT INTO public.membership_plan_sales_channels (
    organization_id, plan_version_id, channel_code, is_enabled, available_from, available_until
  )
  SELECT p_org_id, v_new_id, channel_code, is_enabled, available_from, available_until
  FROM public.membership_plan_sales_channels
  WHERE organization_id = p_org_id AND plan_version_id = p_source_version_id;

  PERFORM app_security.log_plan_audit(
    p_org_id, p_plan_id, v_new_id, p_actor_id,
    'membership_plan.version_created', 'membership_plan_version', v_new_id,
    jsonb_build_object('source_version_id', p_source_version_id, 'source_version_number', v_src.version_number),
    jsonb_build_object('version_number', v_next_num, 'status', 'draft'),
    p_change_summary, true, 'backend'
  );

  RETURN v_new_id;
END;
$$;

REVOKE ALL ON FUNCTION app_security.create_plan_draft_version(uuid, uuid, uuid, uuid, text) FROM PUBLIC;

-- 8. Submit version for approval
CREATE OR REPLACE FUNCTION app_security.submit_plan_version_for_approval(
  p_org_id uuid,
  p_version_id uuid,
  p_actor_id uuid,
  p_comments text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ver record;
  v_req_approval boolean := false;
  v_request_id uuid;
BEGIN
  SELECT * INTO v_ver
  FROM public.membership_plan_versions
  WHERE organization_id = p_org_id AND id = p_version_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Plan version not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_ver.status NOT IN ('draft', 'rejected') THEN
    RAISE EXCEPTION 'Only draft or rejected versions can be submitted for approval (current status: %).', v_ver.status
      USING ERRCODE = '22023';
  END IF;

  PERFORM app_security.validate_plan_version_publishable(p_org_id, p_version_id);

  SELECT COALESCE(require_membership_plan_approval, false) INTO v_req_approval
  FROM public.membership_settings
  WHERE organization_id = p_org_id;

  UPDATE public.membership_plan_versions
  SET status = 'pending_approval'
  WHERE id = p_version_id;

  INSERT INTO public.membership_plan_approval_requests (
    organization_id, membership_plan_id, plan_version_id, status,
    requested_by, request_comments, require_approval_snapshot, request_snapshot
  ) VALUES (
    p_org_id, v_ver.membership_plan_id, p_version_id, 'pending',
    p_actor_id, p_comments, v_req_approval,
    jsonb_build_object(
      'version_number', v_ver.version_number,
      'name_snapshot', v_ver.name_snapshot,
      'duration_value', v_ver.duration_value,
      'duration_unit', v_ver.duration_unit
    )
  )
  RETURNING id INTO v_request_id;

  INSERT INTO public.membership_plan_approval_logs (
    organization_id, approval_request_id, membership_plan_id, plan_version_id,
    actor_user_id, action, before_status, after_status, comments
  ) VALUES (
    p_org_id, v_request_id, v_ver.membership_plan_id, p_version_id,
    p_actor_id, 'submitted', v_ver.status, 'pending_approval', p_comments
  );

  PERFORM app_security.log_plan_audit(
    p_org_id, v_ver.membership_plan_id, p_version_id, p_actor_id,
    'membership_plan.submitted_for_approval', 'membership_plan_approval_request', v_request_id,
    jsonb_build_object('status', v_ver.status),
    jsonb_build_object('status', 'pending_approval', 'approval_request_id', v_request_id),
    p_comments, true, 'backend'
  );

  RETURN v_request_id;
END;
$$;

REVOKE ALL ON FUNCTION app_security.submit_plan_version_for_approval(uuid, uuid, uuid, text) FROM PUBLIC;

-- 9. Decide approval request (maker-checker enforced)
CREATE OR REPLACE FUNCTION app_security.decide_plan_approval_request(
  p_org_id uuid,
  p_request_id uuid,
  p_decision text,
  p_actor_id uuid,
  p_comments text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_req record;
  v_target_ver_status text;
BEGIN
  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Decision must be "approved" or "rejected".' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_req
  FROM public.membership_plan_approval_requests
  WHERE organization_id = p_org_id AND id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Approval request not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Approval request is already % and cannot be decided again.', v_req.status
      USING ERRCODE = '22023';
  END IF;

  IF v_req.requested_by = p_actor_id THEN
    RAISE EXCEPTION 'Maker-checker violation: requester cannot approve or reject their own plan version.'
      USING ERRCODE = '42501';
  END IF;

  v_target_ver_status := p_decision;

  UPDATE public.membership_plan_approval_requests
  SET status = p_decision,
      decided_by = p_actor_id,
      decided_at = now(),
      decision_comments = p_comments
  WHERE id = p_request_id;

  UPDATE public.membership_plan_versions
  SET status = v_target_ver_status,
      approved_by = CASE WHEN p_decision = 'approved' THEN p_actor_id ELSE approved_by END,
      approved_at = CASE WHEN p_decision = 'approved' THEN now() ELSE approved_at END
  WHERE id = v_req.plan_version_id;

  INSERT INTO public.membership_plan_approval_logs (
    organization_id, approval_request_id, membership_plan_id, plan_version_id,
    actor_user_id, action, before_status, after_status, comments
  ) VALUES (
    p_org_id, p_request_id, v_req.membership_plan_id, v_req.plan_version_id,
    p_actor_id, p_decision, 'pending_approval', v_target_ver_status, p_comments
  );

  PERFORM app_security.log_plan_audit(
    p_org_id, v_req.membership_plan_id, v_req.plan_version_id, p_actor_id,
    'membership_plan.' || p_decision, 'membership_plan_approval_request', p_request_id,
    jsonb_build_object('status', 'pending_approval'),
    jsonb_build_object('status', v_target_ver_status, 'comments', p_comments),
    p_comments, true, 'backend'
  );

  RETURN v_target_ver_status;
END;
$$;

REVOKE ALL ON FUNCTION app_security.decide_plan_approval_request(uuid, uuid, text, uuid, text) FROM PUBLIC;

-- 10. Publish plan version
CREATE OR REPLACE FUNCTION app_security.publish_plan_version(
  p_org_id uuid,
  p_version_id uuid,
  p_actor_id uuid,
  p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ver record;
  v_plan record;
  v_req_approval boolean := false;
  v_has_pending boolean := false;
  v_prev_pub_id uuid;
  v_pub_id uuid;
BEGIN
  SELECT * INTO v_ver
  FROM public.membership_plan_versions
  WHERE organization_id = p_org_id AND id = p_version_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Plan version not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_plan
  FROM public.membership_plans
  WHERE organization_id = p_org_id AND id = v_ver.membership_plan_id
  FOR UPDATE;

  IF v_ver.status IN ('published', 'superseded', 'archived') THEN
    RAISE EXCEPTION 'Plan version is already %.', v_ver.status USING ERRCODE = '22023';
  END IF;

  IF v_ver.status = 'rejected' THEN
    RAISE EXCEPTION 'Rejected plan versions cannot be published directly. Revise and resubmit.'
      USING ERRCODE = '22023';
  END IF;

  -- Check if an active pending approval request exists (never silently bypass existing requests)
  SELECT EXISTS (
    SELECT 1 FROM public.membership_plan_approval_requests
    WHERE plan_version_id = p_version_id AND status = 'pending'
  ) INTO v_has_pending;

  IF v_has_pending THEN
    RAISE EXCEPTION 'This plan version has a pending approval request and cannot be published until decided.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(require_membership_plan_approval, false) INTO v_req_approval
  FROM public.membership_settings
  WHERE organization_id = p_org_id;

  IF v_req_approval AND v_ver.status <> 'approved' THEN
    RAISE EXCEPTION 'Plan approval is required by organization settings. Submit and approve this version before publishing.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT v_req_approval AND v_ver.status NOT IN ('draft', 'approved') THEN
    RAISE EXCEPTION 'Cannot publish plan version in status "%".', v_ver.status
      USING ERRCODE = '22023';
  END IF;

  PERFORM app_security.validate_plan_version_publishable(p_org_id, p_version_id);

  v_prev_pub_id := v_plan.current_published_version_id;

  -- Supersede previous published version (remains immutable)
  IF v_prev_pub_id IS NOT NULL AND v_prev_pub_id <> p_version_id THEN
    UPDATE public.membership_plan_versions
    SET status = 'superseded'
    WHERE id = v_prev_pub_id AND status = 'published';

    INSERT INTO public.membership_plan_publications (
      organization_id, membership_plan_id, plan_version_id, previous_published_version_id,
      action, published_by, notes, snapshot
    ) VALUES (
      p_org_id, v_plan.id, v_prev_pub_id, NULL,
      'superseded', p_actor_id, 'Superseded by version ' || v_ver.version_number::text,
      jsonb_build_object('superseded_by_version_id', p_version_id)
    );
  END IF;

  UPDATE public.membership_plan_versions
  SET status = 'published',
      published_by = p_actor_id,
      published_at = now()
  WHERE id = p_version_id;

  UPDATE public.membership_plans
  SET current_published_version_id = p_version_id,
      status = 'active',
      updated_by = p_actor_id
  WHERE id = v_plan.id;

  INSERT INTO public.membership_plan_publications (
    organization_id, membership_plan_id, plan_version_id, previous_published_version_id,
    action, published_by, notes, snapshot
  ) VALUES (
    p_org_id, v_plan.id, p_version_id, v_prev_pub_id,
    'published', p_actor_id, p_notes,
    jsonb_build_object('version_number', v_ver.version_number, 'name_snapshot', v_ver.name_snapshot)
  )
  RETURNING id INTO v_pub_id;

  PERFORM app_security.log_plan_audit(
    p_org_id, v_plan.id, p_version_id, p_actor_id,
    'membership_plan.published', 'membership_plan_publication', v_pub_id,
    jsonb_build_object('previous_published_version_id', v_prev_pub_id),
    jsonb_build_object('published_version_id', p_version_id, 'version_number', v_ver.version_number),
    p_notes, true, 'backend'
  );

  RETURN v_pub_id;
END;
$$;

REVOKE ALL ON FUNCTION app_security.publish_plan_version(uuid, uuid, uuid, text) FROM PUBLIC;

-- 11. Unpublish plan (keeps version immutable for historical subscriptions)
CREATE OR REPLACE FUNCTION app_security.unpublish_plan_version(
  p_org_id uuid,
  p_plan_id uuid,
  p_actor_id uuid,
  p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_plan record;
  v_pub_id uuid;
BEGIN
  SELECT * INTO v_plan
  FROM public.membership_plans
  WHERE organization_id = p_org_id AND id = p_plan_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Membership plan not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_plan.current_published_version_id IS NULL THEN
    RAISE EXCEPTION 'Membership plan has no published version to unpublish.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.membership_plans
  SET status = 'inactive',
      updated_by = p_actor_id
  WHERE id = p_plan_id;

  INSERT INTO public.membership_plan_publications (
    organization_id, membership_plan_id, plan_version_id, previous_published_version_id,
    action, published_by, notes, snapshot
  ) VALUES (
    p_org_id, p_plan_id, v_plan.current_published_version_id, NULL,
    'unpublished', p_actor_id, p_notes,
    jsonb_build_object('status', 'inactive')
  )
  RETURNING id INTO v_pub_id;

  PERFORM app_security.log_plan_audit(
    p_org_id, p_plan_id, v_plan.current_published_version_id, p_actor_id,
    'membership_plan.unpublished', 'membership_plan_publication', v_pub_id,
    jsonb_build_object('status', v_plan.status),
    jsonb_build_object('status', 'inactive'),
    p_notes, true, 'backend'
  );

  RETURN v_pub_id;
END;
$$;

REVOKE ALL ON FUNCTION app_security.unpublish_plan_version(uuid, uuid, uuid, text) FROM PUBLIC;

-- 12. Archive membership plan (never deletes historical versions)
CREATE OR REPLACE FUNCTION app_security.archive_membership_plan(
  p_org_id uuid,
  p_plan_id uuid,
  p_actor_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_plan record;
BEGIN
  SELECT * INTO v_plan
  FROM public.membership_plans
  WHERE organization_id = p_org_id AND id = p_plan_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Membership plan not found.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.membership_plans
  SET status = 'archived',
      archived_at = COALESCE(archived_at, now()),
      updated_by = p_actor_id
  WHERE id = p_plan_id;

  PERFORM app_security.log_plan_audit(
    p_org_id, p_plan_id, v_plan.current_published_version_id, p_actor_id,
    'membership_plan.archived', 'membership_plan', p_plan_id,
    jsonb_build_object('status', v_plan.status),
    jsonb_build_object('status', 'archived'),
    p_reason, true, 'backend'
  );
END;
$$;

REVOKE ALL ON FUNCTION app_security.archive_membership_plan(uuid, uuid, uuid, text) FROM PUBLIC;

-- 13. Branch access evaluator combining gym-wide setting + plan version rule
CREATE OR REPLACE FUNCTION app_security.evaluate_plan_branch_access(
  p_org_id uuid,
  p_plan_version_id uuid,
  p_target_branch_id uuid,
  p_home_branch_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_gym_mode text;
  v_plan_mode text;
  v_rule record;
BEGIN
  SELECT multi_branch_access_mode INTO v_gym_mode
  FROM public.membership_settings
  WHERE organization_id = p_org_id;

  SELECT branch_availability_mode INTO v_plan_mode
  FROM public.membership_plan_versions
  WHERE organization_id = p_org_id AND id = p_plan_version_id;

  IF v_plan_mode IS NULL THEN
    RETURN false;
  END IF;

  -- Check gym-wide ceiling first
  IF v_gym_mode = 'single_branch' AND p_home_branch_id IS NOT NULL AND p_target_branch_id <> p_home_branch_id THEN
    RETURN false;
  END IF;

  -- Plan-level home branch only
  IF v_plan_mode = 'home_branch_only' THEN
    RETURN p_home_branch_id IS NOT NULL AND p_target_branch_id = p_home_branch_id;
  END IF;

  -- Check explicit rule (exclude overrides everything)
  SELECT access_rule, can_access INTO v_rule
  FROM public.membership_plan_branch_access
  WHERE organization_id = p_org_id
    AND plan_version_id = p_plan_version_id
    AND branch_id = p_target_branch_id;

  IF FOUND THEN
    RETURN v_rule.access_rule = 'allow' AND v_rule.can_access = true;
  END IF;

  -- If selected_branches, absent branch is denied; if all_branches, absent branch is allowed
  RETURN v_plan_mode = 'all_branches';
END;
$$;

REVOKE ALL ON FUNCTION app_security.evaluate_plan_branch_access(uuid, uuid, uuid, uuid) FROM PUBLIC;

-- 14. Lightweight audit trigger on plan version draft child changes
CREATE OR REPLACE FUNCTION app_security.audit_plan_child_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_org_id uuid;
  v_version_id uuid;
  v_plan_id uuid;
  v_action text;
  v_entity_id uuid;
BEGIN
  v_org_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.organization_id ELSE NEW.organization_id END;
  v_version_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.plan_version_id ELSE NEW.plan_version_id END;
  v_entity_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;

  SELECT membership_plan_id INTO v_plan_id
  FROM public.membership_plan_versions
  WHERE id = v_version_id;

  IF v_plan_id IS NULL THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  v_action := TG_TABLE_NAME || '.' || lower(TG_OP);

  INSERT INTO public.membership_plan_audit_logs (
    organization_id, membership_plan_id, plan_version_id, actor_user_id,
    action, entity_type, entity_id, before_data, after_data
  ) VALUES (
    v_org_id, v_plan_id, v_version_id, auth.uid(),
    v_action, TG_TABLE_NAME, v_entity_id,
    CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) ELSE NULL END,
    CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END
  );

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

REVOKE ALL ON FUNCTION app_security.audit_plan_child_change() FROM PUBLIC;

CREATE TRIGGER trg_audit_mpp AFTER INSERT OR UPDATE OR DELETE ON public.membership_plan_prices
  FOR EACH ROW EXECUTE FUNCTION app_security.audit_plan_child_change();
CREATE TRIGGER trg_audit_mpe AFTER INSERT OR UPDATE OR DELETE ON public.membership_plan_entitlements
  FOR EACH ROW EXECUTE FUNCTION app_security.audit_plan_child_change();
CREATE TRIGGER trg_audit_mpfp AFTER INSERT OR UPDATE OR DELETE ON public.membership_plan_freeze_policies
  FOR EACH ROW EXECUTE FUNCTION app_security.audit_plan_child_change();
CREATE TRIGGER trg_audit_mpgpp AFTER INSERT OR UPDATE OR DELETE ON public.membership_plan_guest_pass_policies
  FOR EACH ROW EXECUTE FUNCTION app_security.audit_plan_child_change();
CREATE TRIGGER trg_audit_mpcp AFTER INSERT OR UPDATE OR DELETE ON public.membership_plan_class_policies
  FOR EACH ROW EXECUTE FUNCTION app_security.audit_plan_child_change();
CREATE TRIGGER trg_audit_mpba AFTER INSERT OR UPDATE OR DELETE ON public.membership_plan_branch_access
  FOR EACH ROW EXECUTE FUNCTION app_security.audit_plan_child_change();
CREATE TRIGGER trg_audit_mpct AFTER INSERT OR UPDATE OR DELETE ON public.membership_plan_customer_types
  FOR EACH ROW EXECUTE FUNCTION app_security.audit_plan_child_change();
CREATE TRIGGER trg_audit_mpr AFTER INSERT OR UPDATE OR DELETE ON public.membership_plan_restrictions
  FOR EACH ROW EXECUTE FUNCTION app_security.audit_plan_child_change();
CREATE TRIGGER trg_audit_mpsc AFTER INSERT OR UPDATE OR DELETE ON public.membership_plan_sales_channels
  FOR EACH ROW EXECUTE FUNCTION app_security.audit_plan_child_change();

COMMIT;
