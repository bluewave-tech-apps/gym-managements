-- =============================================================================
-- Migration 20261223000800: Fix guard_members_self_update() role check
-- Cause: Inside a SECURITY DEFINER trigger, current_user is the function owner
--        (supabase_admin), not 'authenticated'. Check auth.role() / role GUC.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION app_security.guard_members_self_update()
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

COMMIT;
