-- =============================================================================
-- Migration: 20261225001000_grant_plan_builder_function_execute.sql
-- Purpose:
--   Restore missing GRANT EXECUTE TO service_role, postgres on the callable
--   Plan Builder workflow/audit functions created in 20261225000400 (and
--   re-state the grant on generate_subscription_entitlements from 20261225000500).
--   Trigger function app_security.audit_plan_child_change() intentionally
--   remains revoked from PUBLIC and ungranted to client/server roles.
-- Dependencies: 20261225000400, 20261225000500
-- =============================================================================

BEGIN;

GRANT EXECUTE ON FUNCTION app_security.log_plan_audit(
  uuid, uuid, uuid, uuid, text, text, uuid, jsonb, jsonb, text, boolean, text
) TO service_role, postgres;

GRANT EXECUTE ON FUNCTION app_security.validate_plan_version_publishable(
  uuid, uuid
) TO service_role, postgres;

GRANT EXECUTE ON FUNCTION app_security.create_plan_draft_version(
  uuid, uuid, uuid, uuid, text
) TO service_role, postgres;

GRANT EXECUTE ON FUNCTION app_security.submit_plan_version_for_approval(
  uuid, uuid, uuid, text
) TO service_role, postgres;

GRANT EXECUTE ON FUNCTION app_security.decide_plan_approval_request(
  uuid, uuid, text, uuid, text
) TO service_role, postgres;

GRANT EXECUTE ON FUNCTION app_security.publish_plan_version(
  uuid, uuid, uuid, text
) TO service_role, postgres;

GRANT EXECUTE ON FUNCTION app_security.unpublish_plan_version(
  uuid, uuid, uuid, text
) TO service_role, postgres;

GRANT EXECUTE ON FUNCTION app_security.archive_membership_plan(
  uuid, uuid, uuid, text
) TO service_role, postgres;

GRANT EXECUTE ON FUNCTION app_security.evaluate_plan_branch_access(
  uuid, uuid, uuid, uuid
) TO service_role, postgres;

-- Re-state grant after 20261225000500's REVOKE ALL FROM PUBLIC for clean replays
GRANT EXECUTE ON FUNCTION app_security.generate_subscription_entitlements(
  uuid, uuid, uuid
) TO service_role, postgres;

COMMIT;
