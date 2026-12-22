-- =============================================================================
-- Migration 0003: App Users, Organization Settings, and Organization Memberships
-- Rollback: DROP TRIGGER IF EXISTS trg_auth_users_sync_app_user ON auth.users;
--           DROP TABLE IF EXISTS public.organization_memberships,
--             public.organization_settings, public.app_users CASCADE;
-- =============================================================================

BEGIN;

-- Application identity profile linked 1:1 with Supabase auth.users.
-- Never stores passwords, MFA secrets, or session tokens.
CREATE TABLE public.app_users (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  email extensions.citext NOT NULL,
  full_name text NOT NULL,
  display_name text,
  phone text,
  avatar_url text,
  preferred_locale text NOT NULL DEFAULT 'en',
  status text NOT NULL DEFAULT 'active',
  status_reason text,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT app_users_full_name_len_chk CHECK (char_length(btrim(full_name)) BETWEEN 1 AND 150),
  CONSTRAINT app_users_locale_chk CHECK (preferred_locale IN ('en', 'ar')),
  CONSTRAINT app_users_status_chk CHECK (status IN ('pending', 'active', 'suspended', 'deactivated'))
);

COMMENT ON TABLE public.app_users IS 'Global user profile linked 1:1 with auth.users. One identity across all organizations.';
COMMENT ON COLUMN public.app_users.email IS 'Read-only mirror synced from auth.users.email via trigger; auth.users remains source of truth.';

CREATE INDEX idx_app_users_email ON public.app_users (email);
CREATE INDEX idx_app_users_status ON public.app_users (status);
CREATE INDEX idx_app_users_full_name_trgm ON public.app_users USING gin (full_name extensions.gin_trgm_ops);

CREATE TRIGGER trg_app_users_updated_at
  BEFORE UPDATE ON public.app_users
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- Keep public.app_users synchronized when Supabase Auth inserts or changes email.
CREATE OR REPLACE FUNCTION app_security.sync_app_user_from_auth()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_name text;
BEGIN
  v_name := COALESCE(
    NULLIF(btrim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
    'User'
  );

  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.app_users (id, email, full_name, display_name, status)
    VALUES (NEW.id, COALESCE(NEW.email, '')::extensions.citext, v_name, v_name, 'active')
    ON CONFLICT (id) DO UPDATE
      SET email = EXCLUDED.email,
          updated_at = now();
  ELSIF TG_OP = 'UPDATE' AND (OLD.email IS DISTINCT FROM NEW.email) THEN
    UPDATE public.app_users
    SET email = COALESCE(NEW.email, '')::extensions.citext,
        updated_at = now()
    WHERE id = NEW.id;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.sync_app_user_from_auth() FROM PUBLIC;

CREATE TRIGGER trg_auth_users_sync_app_user
  AFTER INSERT OR UPDATE OF email ON auth.users
  FOR EACH ROW EXECUTE FUNCTION app_security.sync_app_user_from_auth();

-- Typed per-organization settings (auth/MFA/password/invite/session/retention).
CREATE TABLE public.organization_settings (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE RESTRICT,
  allow_employee_self_registration boolean NOT NULL DEFAULT false,
  require_mfa_for_privileged boolean NOT NULL DEFAULT true,
  require_mfa_for_all_staff boolean NOT NULL DEFAULT false,
  password_min_length integer NOT NULL DEFAULT 10,
  password_require_complexity boolean NOT NULL DEFAULT true,
  invitation_ttl_hours integer NOT NULL DEFAULT 168,
  session_idle_timeout_minutes integer NOT NULL DEFAULT 60,
  audit_retention_days integer NOT NULL DEFAULT 2555,
  default_locale text NOT NULL DEFAULT 'en',
  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT org_settings_pw_len_chk CHECK (password_min_length BETWEEN 8 AND 128),
  CONSTRAINT org_settings_invite_ttl_chk CHECK (invitation_ttl_hours BETWEEN 1 AND 720),
  CONSTRAINT org_settings_session_timeout_chk CHECK (session_idle_timeout_minutes BETWEEN 5 AND 1440),
  CONSTRAINT org_settings_audit_retention_chk CHECK (audit_retention_days >= 365),
  CONSTRAINT org_settings_locale_chk CHECK (default_locale IN ('en', 'ar'))
);

COMMENT ON TABLE public.organization_settings IS 'Typed organization-level security, onboarding, session, and retention settings.';

CREATE TRIGGER trg_organization_settings_updated_at
  BEFORE UPDATE ON public.organization_settings
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- User <-> Organization membership link ---------------------------------------
CREATE TABLE public.organization_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  membership_type text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  status_reason text,
  joined_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT org_memberships_org_user_key UNIQUE (organization_id, user_id),
  CONSTRAINT org_memberships_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT org_memberships_type_chk CHECK (membership_type IN ('employee', 'member', 'both')),
  CONSTRAINT org_memberships_status_chk CHECK (status IN ('pending', 'active', 'suspended', 'revoked'))
);

COMMENT ON TABLE public.organization_memberships IS 'Connects one app_user to one or more organizations (employee, member, or both).';

CREATE INDEX idx_org_memberships_user_active
  ON public.organization_memberships (user_id, organization_id)
  WHERE status = 'active';
CREATE INDEX idx_org_memberships_org_status
  ON public.organization_memberships (organization_id, status);

CREATE TRIGGER trg_organization_memberships_updated_at
  BEFORE UPDATE ON public.organization_memberships
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMIT;
