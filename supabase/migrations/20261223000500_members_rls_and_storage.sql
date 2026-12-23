-- =============================================================================
-- Migration 20261223000500: RLS Policies for New Members Tables, Branch-Aware
-- Members SELECT, and Private Supabase Storage Buckets + storage.objects RLS
-- =============================================================================

BEGIN;

-- Safe UUID parser for storage.objects path_tokens inside RLS policies
CREATE OR REPLACE FUNCTION app_security.safe_uuid(p_text text)
RETURNS uuid
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
BEGIN
  RETURN p_text::uuid;
EXCEPTION WHEN others THEN
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION app_security.safe_uuid(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_security.safe_uuid(text) TO authenticated, service_role, postgres;

-- Revoke anon on all public tables (defense-in-depth)
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;

-- Explicit minimal SELECT grants for authenticated (all writes go through Prisma / service_role)
GRANT SELECT ON
  public.geo_countries,
  public.geo_governorates,
  public.geo_cities,
  public.organization_member_sequences,
  public.member_status_history,
  public.member_merges,
  public.member_import_jobs,
  public.member_contacts,
  public.member_addresses,
  public.member_emergency_contacts,
  public.member_guardians,
  public.member_guardian_relationships,
  public.member_medical_profiles,
  public.member_document_types,
  public.member_documents,
  public.member_consents,
  public.member_notes,
  public.member_tags,
  public.member_tag_assignments
TO authenticated;

GRANT ALL ON
  public.geo_countries,
  public.geo_governorates,
  public.geo_cities,
  public.organization_member_sequences,
  public.member_status_history,
  public.member_merges,
  public.member_import_jobs,
  public.member_contacts,
  public.member_addresses,
  public.member_emergency_contacts,
  public.member_guardians,
  public.member_guardian_relationships,
  public.member_medical_profiles,
  public.member_document_types,
  public.member_documents,
  public.member_consents,
  public.member_notes,
  public.member_tags,
  public.member_tag_assignments
TO service_role, postgres;

-- Helper: can current authenticated user read a specific member record?
CREATE OR REPLACE FUNCTION app_security.can_view_member(p_org_id uuid, p_member_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(p_org_id, 'members.view_all', NULL)
    OR app_security.has_permission(p_org_id, 'members.view', NULL)
    OR EXISTS (
      SELECT 1
      FROM public.members m
      WHERE m.organization_id = p_org_id
        AND m.id = p_member_id
        AND (
          m.user_id = auth.uid()
          OR (m.registration_branch_id IS NOT NULL AND app_security.has_permission(p_org_id, 'members.view', m.registration_branch_id))
          OR (m.preferred_branch_id IS NOT NULL AND app_security.has_permission(p_org_id, 'members.view', m.preferred_branch_id))
          OR (m.registration_branch_id IS NULL AND m.preferred_branch_id IS NULL AND app_security.has_permission_any_scope(p_org_id, 'members.view'))
          OR EXISTS (
            SELECT 1 FROM public.membership_subscriptions s
            WHERE s.organization_id = p_org_id
              AND s.member_id = m.id
              AND app_security.has_permission(p_org_id, 'members.view', s.branch_id)
          )
          OR EXISTS (
            SELECT 1 FROM public.attendance_records a
            WHERE a.organization_id = p_org_id
              AND a.member_id = m.id
              AND app_security.has_permission(p_org_id, 'members.view', a.branch_id)
          )
        )
    );
$$;

REVOKE ALL ON FUNCTION app_security.can_view_member(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_security.can_view_member(uuid, uuid) TO authenticated, service_role, postgres;

-- Update public.members SELECT policy to match branch-scope rules
DROP POLICY IF EXISTS members_select ON public.members;
CREATE POLICY members_select ON public.members
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'members.view_all', NULL)
    OR app_security.has_permission(organization_id, 'members.view', NULL)
    OR (
      registration_branch_id IS NOT NULL
      AND app_security.has_permission(organization_id, 'members.view', registration_branch_id)
    )
    OR (
      preferred_branch_id IS NOT NULL
      AND app_security.has_permission(organization_id, 'members.view', preferred_branch_id)
    )
    OR (
      registration_branch_id IS NULL
      AND preferred_branch_id IS NULL
      AND app_security.has_permission_any_scope(organization_id, 'members.view')
    )
    OR EXISTS (
      SELECT 1 FROM public.membership_subscriptions s
      WHERE s.organization_id = members.organization_id
        AND s.member_id = members.id
        AND app_security.has_permission(members.organization_id, 'members.view', s.branch_id)
    )
    OR EXISTS (
      SELECT 1 FROM public.attendance_records a
      WHERE a.organization_id = members.organization_id
        AND a.member_id = members.id
        AND app_security.has_permission(members.organization_id, 'members.view', a.branch_id)
    )
  );

-- 1. Geography lookups (authenticated read-only) ------------------------------
ALTER TABLE public.geo_countries ENABLE ROW LEVEL SECURITY;
CREATE POLICY geo_countries_select ON public.geo_countries
  FOR SELECT TO authenticated USING (true);

ALTER TABLE public.geo_governorates ENABLE ROW LEVEL SECURITY;
CREATE POLICY geo_governorates_select ON public.geo_governorates
  FOR SELECT TO authenticated USING (true);

ALTER TABLE public.geo_cities ENABLE ROW LEVEL SECURITY;
CREATE POLICY geo_cities_select ON public.geo_cities
  FOR SELECT TO authenticated USING (true);

-- 2. organization_member_sequences (admin/ops read only) ----------------------
ALTER TABLE public.organization_member_sequences ENABLE ROW LEVEL SECURITY;
CREATE POLICY oms_select ON public.organization_member_sequences
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'settings.view')
  );

-- 3. member_status_history (gated by members.view_history or audit.view) ------
ALTER TABLE public.member_status_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY msh_select ON public.member_status_history
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR (
      app_security.can_view_member(organization_id, member_id)
      AND (
        app_security.has_permission_any_scope(organization_id, 'members.view_history')
        OR app_security.has_permission_any_scope(organization_id, 'audit.view')
      )
    )
  );

-- 4. member_merges (gated by members.merge or audit.view) ---------------------
ALTER TABLE public.member_merges ENABLE ROW LEVEL SECURITY;
CREATE POLICY mm_select ON public.member_merges
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'members.merge')
    OR app_security.has_permission_any_scope(organization_id, 'audit.view')
  );

-- 5. member_import_jobs (gated by members.import or audit.view) ---------------
ALTER TABLE public.member_import_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY mij_select ON public.member_import_jobs
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'members.import')
    OR app_security.has_permission_any_scope(organization_id, 'audit.view')
  );

-- 6. member_contacts ----------------------------------------------------------
ALTER TABLE public.member_contacts ENABLE ROW LEVEL SECURITY;
CREATE POLICY mct_select ON public.member_contacts
  FOR SELECT TO authenticated
  USING (app_security.can_view_member(organization_id, member_id));

-- 7. member_addresses (sensitive unless self or view_sensitive) ---------------
ALTER TABLE public.member_addresses ENABLE ROW LEVEL SECURITY;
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
      AND app_security.has_permission_any_scope(organization_id, 'members.view_sensitive')
    )
  );

-- 8. member_emergency_contacts (sensitive unless self or view_sensitive) ------
ALTER TABLE public.member_emergency_contacts ENABLE ROW LEVEL SECURITY;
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
      AND app_security.has_permission_any_scope(organization_id, 'members.view_sensitive')
    )
  );

-- 9. member_guardians & member_guardian_relationships -------------------------
ALTER TABLE public.member_guardians ENABLE ROW LEVEL SECURITY;
CREATE POLICY mg_select ON public.member_guardians
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR (
      app_security.has_permission_any_scope(organization_id, 'members.manage_guardians')
      OR app_security.has_permission_any_scope(organization_id, 'members.view_sensitive')
    )
  );

ALTER TABLE public.member_guardian_relationships ENABLE ROW LEVEL SECURITY;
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
        app_security.has_permission_any_scope(organization_id, 'members.manage_guardians')
        OR app_security.has_permission_any_scope(organization_id, 'members.view_sensitive')
      )
    )
  );

-- 10. member_medical_profiles (STRICT: members.view_medical ONLY!) ------------
ALTER TABLE public.member_medical_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY mmp_select ON public.member_medical_profiles
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR (
      app_security.can_view_member(organization_id, member_id)
      AND app_security.has_permission_any_scope(organization_id, 'members.view_medical')
    )
  );

-- 11. member_document_types & member_documents --------------------------------
ALTER TABLE public.member_document_types ENABLE ROW LEVEL SECURITY;
CREATE POLICY mdt_select ON public.member_document_types
  FOR SELECT TO authenticated
  USING (
    organization_id IS NULL
    OR app_security.is_platform_admin(auth.uid())
    OR app_security.has_active_membership(organization_id, auth.uid())
  );

ALTER TABLE public.member_documents ENABLE ROW LEVEL SECURITY;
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
      AND app_security.has_permission_any_scope(organization_id, 'members.view_documents')
    )
  );

-- 12. member_consents ---------------------------------------------------------
ALTER TABLE public.member_consents ENABLE ROW LEVEL SECURITY;
CREATE POLICY mco_select ON public.member_consents
  FOR SELECT TO authenticated
  USING (app_security.can_view_member(organization_id, member_id));

-- 13. member_notes (restricted notes require manage_notes or view_sensitive) --
ALTER TABLE public.member_notes ENABLE ROW LEVEL SECURITY;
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
            app_security.has_permission_any_scope(organization_id, 'members.view_notes')
            OR app_security.has_permission_any_scope(organization_id, 'members.manage_notes')
          )
        )
        OR (
          visibility = 'restricted'
          AND (
            app_security.has_permission_any_scope(organization_id, 'members.manage_notes')
            OR app_security.has_permission_any_scope(organization_id, 'members.view_sensitive')
          )
        )
      )
    )
  );

-- 14. member_tags & member_tag_assignments ------------------------------------
ALTER TABLE public.member_tags ENABLE ROW LEVEL SECURITY;
CREATE POLICY mt_select ON public.member_tags
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'members.view')
    OR app_security.has_permission_any_scope(organization_id, 'members.manage_tags')
  );

ALTER TABLE public.member_tag_assignments ENABLE ROW LEVEL SECURITY;
CREATE POLICY mta_select ON public.member_tag_assignments
  FOR SELECT TO authenticated
  USING (app_security.can_view_member(organization_id, member_id));

-- 15. Private Supabase Storage buckets & storage.objects RLS ------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'member-avatars',
    'member-avatars',
    false,
    5242880, -- 5 MB
    ARRAY['image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'member-documents',
    'member-documents',
    false,
    10485760, -- 10 MB
    ARRAY[
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ]
  )
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Restrict storage.objects reads on member buckets (writes happen server-side via service_role)
DROP POLICY IF EXISTS member_avatars_select ON storage.objects;
CREATE POLICY member_avatars_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'member-avatars'
    AND app_security.safe_uuid(path_tokens[1]) IS NOT NULL
    AND app_security.safe_uuid(path_tokens[2]) IS NOT NULL
    AND app_security.can_view_member(
      app_security.safe_uuid(path_tokens[1]),
      app_security.safe_uuid(path_tokens[2])
    )
  );

DROP POLICY IF EXISTS member_documents_select ON storage.objects;
CREATE POLICY member_documents_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'member-documents'
    AND app_security.safe_uuid(path_tokens[1]) IS NOT NULL
    AND app_security.safe_uuid(path_tokens[2]) IS NOT NULL
    AND (
      app_security.is_platform_admin(auth.uid())
      OR (
        app_security.can_view_member(
          app_security.safe_uuid(path_tokens[1]),
          app_security.safe_uuid(path_tokens[2])
        )
        AND app_security.has_permission_any_scope(
          app_security.safe_uuid(path_tokens[1]),
          'members.view_documents'
        )
      )
    )
  );

COMMIT;
