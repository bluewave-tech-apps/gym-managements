-- =============================================================================
-- Migration 20261223000300: Normalized Member Profile Sub-Tables & Backfill
-- Rollback:
--   DROP TABLE IF EXISTS public.member_tag_assignments, public.member_tags,
--     public.member_notes, public.member_consents, public.member_documents,
--     public.member_document_types, public.member_medical_profiles,
--     public.member_guardian_relationships, public.member_guardians,
--     public.member_emergency_contacts, public.member_addresses,
--     public.member_contacts CASCADE;
-- =============================================================================

BEGIN;

-- 1. member_contacts ----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.member_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  member_id uuid NOT NULL,
  contact_type text NOT NULL,
  contact_value text NOT NULL,
  normalized_value text NOT NULL,
  is_primary boolean NOT NULL DEFAULT false,
  is_verified boolean NOT NULL DEFAULT false,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mct_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mct_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mct_type_chk CHECK (contact_type IN ('phone', 'email', 'whatsapp')),
  CONSTRAINT mct_value_nonempty_chk CHECK (char_length(btrim(contact_value)) > 0),
  CONSTRAINT mct_norm_nonempty_chk CHECK (char_length(btrim(normalized_value)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_member_contacts_primary_type
  ON public.member_contacts (member_id, contact_type)
  WHERE is_primary = true;

CREATE INDEX IF NOT EXISTS idx_member_contacts_org_member
  ON public.member_contacts (organization_id, member_id, contact_type);

CREATE INDEX IF NOT EXISTS idx_member_contacts_org_norm
  ON public.member_contacts (organization_id, contact_type, normalized_value);

CREATE TRIGGER trg_member_contacts_updated_at
  BEFORE UPDATE ON public.member_contacts
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.member_contacts IS 'Normalized member contacts (phone, email, WhatsApp). Shared phones allowed per organization settings.';

-- 2. member_addresses ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.member_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  member_id uuid NOT NULL,
  country_id uuid REFERENCES public.geo_countries(id) ON DELETE SET NULL,
  governorate_id uuid REFERENCES public.geo_governorates(id) ON DELETE SET NULL,
  city_id uuid REFERENCES public.geo_cities(id) ON DELETE SET NULL,
  governorate_text text,
  city_text text,
  district text,
  street text,
  building_number text,
  apartment_number text,
  postal_code text,
  address_type text NOT NULL DEFAULT 'home',
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mad_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mad_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mad_type_chk CHECK (address_type IN ('home', 'work', 'billing', 'other'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_member_addresses_primary
  ON public.member_addresses (member_id)
  WHERE is_primary = true;

CREATE INDEX IF NOT EXISTS idx_member_addresses_org_member
  ON public.member_addresses (organization_id, member_id);

CREATE TRIGGER trg_member_addresses_updated_at
  BEFORE UPDATE ON public.member_addresses
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.member_addresses IS 'Normalized member addresses referencing geo_* lookup tables with free-text fallback.';

-- 3. member_emergency_contacts ------------------------------------------------
CREATE TABLE IF NOT EXISTS public.member_emergency_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  member_id uuid NOT NULL,
  contact_name text NOT NULL,
  relationship text NOT NULL DEFAULT 'other',
  primary_phone text NOT NULL,
  secondary_phone text,
  is_primary boolean NOT NULL DEFAULT false,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mec_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mec_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mec_name_chk CHECK (char_length(btrim(contact_name)) > 0),
  CONSTRAINT mec_phone_chk CHECK (char_length(btrim(primary_phone)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_member_emergency_primary
  ON public.member_emergency_contacts (member_id)
  WHERE is_primary = true;

CREATE INDEX IF NOT EXISTS idx_member_emergency_org_member
  ON public.member_emergency_contacts (organization_id, member_id);

CREATE TRIGGER trg_member_emergency_contacts_updated_at
  BEFORE UPDATE ON public.member_emergency_contacts
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.member_emergency_contacts IS 'Member emergency contacts; allows multiple contacts with at most one primary per member.';

-- 4. member_document_types & member_documents ---------------------------------
CREATE TABLE IF NOT EXISTS public.member_document_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name_en text NOT NULL,
  name_ar text NOT NULL,
  is_sensitive boolean NOT NULL DEFAULT false,
  is_system boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mdt_system_org_chk CHECK (
    (is_system = true AND organization_id IS NULL) OR
    (is_system = false AND organization_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_mdt_system_code
  ON public.member_document_types (code)
  WHERE organization_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_mdt_org_code
  ON public.member_document_types (organization_id, code)
  WHERE organization_id IS NOT NULL;

CREATE TRIGGER trg_member_document_types_updated_at
  BEFORE UPDATE ON public.member_document_types
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

INSERT INTO public.member_document_types (organization_id, code, name_en, name_ar, is_sensitive, is_system, sort_order) VALUES
  (NULL, 'profile_photo', 'Profile Photo', 'صورة شخصية', false, true, 10),
  (NULL, 'identity_document', 'Identity Document', 'مستند إثبات هوية', true, true, 20),
  (NULL, 'medical_clearance', 'Medical Clearance', 'شهادة لياقة طبية', true, true, 30),
  (NULL, 'guardian_consent', 'Guardian Consent', 'موافقة ولي الأمر', true, true, 40),
  (NULL, 'membership_agreement', 'Membership Agreement', 'اتفاقية العضوية', false, true, 50),
  (NULL, 'other', 'Other', 'أخرى', false, true, 90)
ON CONFLICT (code) WHERE organization_id IS NULL DO NOTHING;

COMMENT ON TABLE public.member_document_types IS 'System and organization-level catalog of member document types.';

CREATE TABLE IF NOT EXISTS public.member_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  member_id uuid NOT NULL,
  document_type_id uuid NOT NULL REFERENCES public.member_document_types(id) ON DELETE RESTRICT,
  file_name text NOT NULL,
  file_path text NOT NULL,
  mime_type text NOT NULL,
  file_size bigint NOT NULL,
  expiry_date date,
  status text NOT NULL DEFAULT 'active',
  uploaded_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,

  CONSTRAINT md_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT md_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT md_file_path_key UNIQUE (file_path),
  CONSTRAINT md_file_size_chk CHECK (file_size > 0 AND file_size <= 10485760),
  CONSTRAINT md_status_chk CHECK (status IN ('active', 'expired', 'archived'))
);

CREATE INDEX IF NOT EXISTS idx_member_documents_org_member
  ON public.member_documents (organization_id, member_id, status)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_member_documents_expiry
  ON public.member_documents (organization_id, expiry_date)
  WHERE expiry_date IS NOT NULL AND status = 'active' AND deleted_at IS NULL;

CREATE TRIGGER trg_member_documents_updated_at
  BEFORE UPDATE ON public.member_documents
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.member_documents IS 'Metadata for private Supabase Storage member documents (bucket: member-documents). Never exposed publicly.';

-- 5. member_guardians & member_guardian_relationships -------------------------
CREATE TABLE IF NOT EXISTS public.member_guardians (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  full_name text NOT NULL,
  phone text NOT NULL,
  normalized_phone text NOT NULL,
  email extensions.citext,
  national_id text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mg_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mg_name_chk CHECK (char_length(btrim(full_name)) >= 2),
  CONSTRAINT mg_phone_chk CHECK (char_length(btrim(phone)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_member_guardians_org_phone
  ON public.member_guardians (organization_id, normalized_phone);

CREATE TRIGGER trg_member_guardians_updated_at
  BEFORE UPDATE ON public.member_guardians
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.member_guardians IS 'Reusable guardian records shared across one or more minor members within an organization.';

CREATE TABLE IF NOT EXISTS public.member_guardian_relationships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  member_id uuid NOT NULL,
  guardian_id uuid NOT NULL,
  relationship_type text NOT NULL,
  is_primary boolean NOT NULL DEFAULT false,
  consent_status text NOT NULL DEFAULT 'pending',
  consent_date date,
  evidence_document_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mgr_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mgr_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mgr_guardian_fk
    FOREIGN KEY (organization_id, guardian_id)
    REFERENCES public.member_guardians(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mgr_evidence_doc_fk
    FOREIGN KEY (organization_id, evidence_document_id)
    REFERENCES public.member_documents(organization_id, id) ON DELETE SET NULL,
  CONSTRAINT mgr_pair_key UNIQUE (member_id, guardian_id),
  CONSTRAINT mgr_consent_status_chk CHECK (consent_status IN ('pending', 'granted', 'revoked'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_member_guardian_primary
  ON public.member_guardian_relationships (member_id)
  WHERE is_primary = true;

CREATE INDEX IF NOT EXISTS idx_mgr_org_member
  ON public.member_guardian_relationships (organization_id, member_id);

CREATE TRIGGER trg_member_guardian_relationships_updated_at
  BEFORE UPDATE ON public.member_guardian_relationships
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.member_guardian_relationships IS 'Links minor members to guardians with relationship type and consent tracking.';

-- 6. member_medical_profiles (strictly restricted) ----------------------------
CREATE TABLE IF NOT EXISTS public.member_medical_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  member_id uuid NOT NULL,
  has_medical_conditions boolean NOT NULL DEFAULT false,
  medical_notes text,
  allergies text,
  physical_restrictions text,
  emergency_medical_notes text,
  last_updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mmp_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mmp_org_member_key UNIQUE (organization_id, member_id),
  CONSTRAINT mmp_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT
);

COMMENT ON TABLE public.member_medical_profiles IS 'Highly sensitive optional medical profile. Access restricted strictly to members.view_medical / members.update_medical.';

-- 7. member_consents (versioned, append-only) ---------------------------------
CREATE TABLE IF NOT EXISTS public.member_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  member_id uuid NOT NULL,
  consent_type text NOT NULL,
  consent_version text NOT NULL DEFAULT '1.0',
  status text NOT NULL DEFAULT 'accepted',
  accepted_at timestamptz,
  revoked_at timestamptz,
  recorded_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  evidence_document_id uuid,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mco_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mco_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mco_evidence_doc_fk
    FOREIGN KEY (organization_id, evidence_document_id)
    REFERENCES public.member_documents(organization_id, id) ON DELETE SET NULL,
  CONSTRAINT mco_type_chk CHECK (consent_type IN ('privacy', 'member_agreement', 'terms', 'marketing', 'guardian', 'other')),
  CONSTRAINT mco_status_chk CHECK (status IN ('accepted', 'revoked')),
  CONSTRAINT mco_timestamps_chk CHECK (
    (status = 'accepted' AND accepted_at IS NOT NULL) OR
    (status = 'revoked' AND revoked_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_member_consents_org_member
  ON public.member_consents (organization_id, member_id, consent_type, created_at DESC);

CREATE TRIGGER trg_member_consents_immutable
  BEFORE UPDATE OR DELETE ON public.member_consents
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

COMMENT ON TABLE public.member_consents IS 'Immutable versioned consent ledger (privacy, agreement, terms, marketing, guardian). Never overwrite prior versions.';

-- 8. member_notes -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.member_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  member_id uuid NOT NULL,
  note_type text NOT NULL DEFAULT 'general',
  content text NOT NULL,
  visibility text NOT NULL DEFAULT 'internal',
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,

  CONSTRAINT mn_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mn_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mn_type_chk CHECK (note_type IN ('general', 'administrative', 'follow_up', 'warning', 'medical_ref')),
  CONSTRAINT mn_visibility_chk CHECK (visibility IN ('internal', 'restricted')),
  CONSTRAINT mn_content_chk CHECK (char_length(btrim(content)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_member_notes_org_member
  ON public.member_notes (organization_id, member_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE TRIGGER trg_member_notes_updated_at
  BEFORE UPDATE ON public.member_notes
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.member_notes IS 'Permission-controlled internal and restricted notes on member profiles.';

-- 9. member_tags & member_tag_assignments -------------------------------------
CREATE TABLE IF NOT EXISTS public.member_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name_en text NOT NULL,
  name_ar text NOT NULL,
  color text NOT NULL DEFAULT '#64748b',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mt_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mt_org_code_key UNIQUE (organization_id, code),
  CONSTRAINT mt_code_chk CHECK (code ~ '^[a-z0-9_]{2,40}$'),
  CONSTRAINT mt_color_chk CHECK (color ~ '^#[0-9a-fA-F]{6}$')
);

CREATE TRIGGER trg_member_tags_updated_at
  BEFORE UPDATE ON public.member_tags
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.member_tags IS 'Configurable per-organization member classification tags (VIP, Corporate, etc.).';

CREATE TABLE IF NOT EXISTS public.member_tag_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  member_id uuid NOT NULL,
  tag_id uuid NOT NULL,
  assigned_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mta_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mta_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mta_tag_fk
    FOREIGN KEY (organization_id, tag_id)
    REFERENCES public.member_tags(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT mta_pair_key UNIQUE (member_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_mta_org_tag
  ON public.member_tag_assignments (organization_id, tag_id);

COMMENT ON TABLE public.member_tag_assignments IS 'Assigns tags to members without duplicates.';

-- 10. Idempotent backfill from existing flat columns on public.members --------
INSERT INTO public.member_contacts (organization_id, member_id, contact_type, contact_value, normalized_value, is_primary)
SELECT m.organization_id, m.id, 'phone', m.primary_phone, regexp_replace(btrim(m.primary_phone), '[^0-9+]', '', 'g'), true
FROM public.members m
WHERE m.primary_phone IS NOT NULL AND btrim(m.primary_phone) <> ''
  AND NOT EXISTS (
    SELECT 1 FROM public.member_contacts c
    WHERE c.member_id = m.id AND c.contact_type = 'phone' AND c.is_primary = true
  );

INSERT INTO public.member_contacts (organization_id, member_id, contact_type, contact_value, normalized_value, is_primary)
SELECT m.organization_id, m.id, 'phone', m.alternative_phone, regexp_replace(btrim(m.alternative_phone), '[^0-9+]', '', 'g'), false
FROM public.members m
WHERE m.alternative_phone IS NOT NULL AND btrim(m.alternative_phone) <> ''
  AND NOT EXISTS (
    SELECT 1 FROM public.member_contacts c
    WHERE c.member_id = m.id AND c.contact_type = 'phone' AND c.contact_value = m.alternative_phone
  );

INSERT INTO public.member_contacts (organization_id, member_id, contact_type, contact_value, normalized_value, is_primary)
SELECT m.organization_id, m.id, 'email', m.email::text, lower(btrim(m.email::text)), true
FROM public.members m
WHERE m.email IS NOT NULL AND btrim(m.email::text) <> ''
  AND NOT EXISTS (
    SELECT 1 FROM public.member_contacts c
    WHERE c.member_id = m.id AND c.contact_type = 'email' AND c.is_primary = true
  );

INSERT INTO public.member_addresses (organization_id, member_id, street, address_type, is_primary)
SELECT m.organization_id, m.id, m.address, 'home', true
FROM public.members m
WHERE m.address IS NOT NULL AND btrim(m.address) <> ''
  AND NOT EXISTS (
    SELECT 1 FROM public.member_addresses a
    WHERE a.member_id = m.id AND a.is_primary = true
  );

INSERT INTO public.member_emergency_contacts (organization_id, member_id, contact_name, relationship, primary_phone, is_primary)
SELECT m.organization_id, m.id, m.emergency_contact_name, 'other', m.emergency_contact_phone, true
FROM public.members m
WHERE m.emergency_contact_name IS NOT NULL AND btrim(m.emergency_contact_name) <> ''
  AND m.emergency_contact_phone IS NOT NULL AND btrim(m.emergency_contact_phone) <> ''
  AND NOT EXISTS (
    SELECT 1 FROM public.member_emergency_contacts e
    WHERE e.member_id = m.id AND e.is_primary = true
  );

INSERT INTO public.member_notes (organization_id, member_id, note_type, content, visibility, created_by)
SELECT m.organization_id, m.id, 'general', m.notes, 'internal', m.created_by
FROM public.members m
WHERE m.notes IS NOT NULL AND btrim(m.notes) <> ''
  AND NOT EXISTS (
    SELECT 1 FROM public.member_notes n
    WHERE n.member_id = m.id AND n.content = m.notes
  );

COMMIT;
