-- =============================================================================
-- Migration 20261223000600: Verify Members Management Schema, RLS & Storage
-- Fails loudly if any critical security invariant is missing.
-- =============================================================================

BEGIN;

DO $$
DECLARE
  v_table text;
  v_required_tables text[] := ARRAY[
    'geo_countries',
    'geo_governorates',
    'geo_cities',
    'organization_member_sequences',
    'member_status_history',
    'member_merges',
    'member_import_jobs',
    'member_contacts',
    'member_addresses',
    'member_emergency_contacts',
    'member_guardians',
    'member_guardian_relationships',
    'member_medical_profiles',
    'member_document_types',
    'member_documents',
    'member_consents',
    'member_notes',
    'member_tags',
    'member_tag_assignments'
  ];
  v_rls boolean;
  v_anon_grants integer;
  v_public_buckets integer;
  v_perm_count integer;
  v_geo_countries integer;
  v_eg_govs integer;
BEGIN
  FOREACH v_table IN ARRAY v_required_tables LOOP
    SELECT c.relrowsecurity INTO v_rls
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = v_table;

    IF v_rls IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'RLS is NOT enabled on public.%', v_table;
    END IF;
  END LOOP;

  -- Confirm anon has zero table grants on public schema
  SELECT count(*) INTO v_anon_grants
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public' AND grantee = 'anon';

  IF v_anon_grants > 0 THEN
    RAISE EXCEPTION 'SECURITY VIOLATION: anon role still has % grants in public schema', v_anon_grants;
  END IF;

  -- Confirm both member storage buckets exist and are private
  SELECT count(*) INTO v_public_buckets
  FROM storage.buckets
  WHERE id IN ('member-avatars', 'member-documents') AND public = true;

  IF v_public_buckets > 0 THEN
    RAISE EXCEPTION 'SECURITY VIOLATION: member storage bucket is public!';
  END IF;

  IF (SELECT count(*) FROM storage.buckets WHERE id IN ('member-avatars', 'member-documents')) <> 2 THEN
    RAISE EXCEPTION 'Missing private storage buckets (member-avatars / member-documents)';
  END IF;

  -- Confirm expanded members.* permissions exist
  SELECT count(*) INTO v_perm_count
  FROM public.permissions
  WHERE code LIKE 'members.%';

  IF v_perm_count < 30 THEN
    RAISE EXCEPTION 'Expected >= 30 members.* permissions, found %', v_perm_count;
  END IF;

  -- Confirm geo seed data
  SELECT count(*) INTO v_geo_countries FROM public.geo_countries;
  SELECT count(*) INTO v_eg_govs
  FROM public.geo_governorates g
  JOIN public.geo_countries c ON c.id = g.country_id
  WHERE c.iso_code = 'EG';

  IF v_geo_countries < 12 OR v_eg_govs < 27 THEN
    RAISE EXCEPTION 'Incomplete geo seed data (countries=%, eg_govs=%)', v_geo_countries, v_eg_govs;
  END IF;

  -- Confirm medical_staff system role exists
  IF NOT EXISTS (SELECT 1 FROM public.roles WHERE code = 'medical_staff' AND is_system = true AND organization_id IS NULL) THEN
    RAISE EXCEPTION 'Missing medical_staff system role';
  END IF;

  RAISE NOTICE 'Members Management schema verification PASSED: % new RLS tables, % members.* permissions, % countries, % EG governorates, 2 private buckets.',
    array_length(v_required_tables, 1), v_perm_count, v_geo_countries, v_eg_govs;
END;
$$;

COMMIT;
