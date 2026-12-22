-- =============================================================================
-- Migration 0002: Organizations and Branches
-- Rollback: DROP TABLE IF EXISTS public.branches, public.organizations CASCADE;
-- =============================================================================

BEGIN;

CREATE TABLE public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  legal_name text,
  slug extensions.citext NOT NULL,
  email extensions.citext,
  phone text,
  logo_url text,
  timezone text NOT NULL DEFAULT 'UTC',
  currency_code char(3) NOT NULL DEFAULT 'USD',
  status text NOT NULL DEFAULT 'pending_setup',
  status_reason text,
  suspended_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT organizations_slug_key UNIQUE (slug),
  CONSTRAINT organizations_name_len_chk CHECK (char_length(btrim(name)) BETWEEN 2 AND 150),
  CONSTRAINT organizations_slug_fmt_chk CHECK (slug::text ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length(slug::text) BETWEEN 2 AND 64),
  CONSTRAINT organizations_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT organizations_status_chk CHECK (status IN ('pending_setup', 'active', 'suspended', 'archived'))
);

COMMENT ON TABLE public.organizations IS 'Independent gym companies (SaaS tenants).';
COMMENT ON COLUMN public.organizations.slug IS 'Globally unique, URL-safe, case-insensitive organization identifier.';
COMMENT ON COLUMN public.organizations.status IS 'Lifecycle status: pending_setup, active, suspended, archived.';

CREATE INDEX idx_organizations_status ON public.organizations (status);
CREATE INDEX idx_organizations_created_at ON public.organizations (created_at DESC);

CREATE TRIGGER trg_organizations_updated_at
  BEFORE UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- Branches --------------------------------------------------------------------
CREATE TABLE public.branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_code text NOT NULL,
  name text NOT NULL,
  phone text,
  email extensions.citext,
  address text,
  city text,
  country_code char(2),
  timezone text NOT NULL DEFAULT 'UTC',
  status text NOT NULL DEFAULT 'active',
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT branches_org_code_key UNIQUE (organization_id, branch_code),
  -- Composite key enabling tenant-safe FKs from child tables
  CONSTRAINT branches_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT branches_code_fmt_chk CHECK (branch_code ~ '^[A-Z0-9_-]{2,32}$'),
  CONSTRAINT branches_name_len_chk CHECK (char_length(btrim(name)) BETWEEN 2 AND 150),
  CONSTRAINT branches_country_chk CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
  CONSTRAINT branches_status_chk CHECK (status IN ('active', 'inactive', 'archived'))
);

COMMENT ON TABLE public.branches IS 'Physical gym locations owned by exactly one organization.';
COMMENT ON CONSTRAINT branches_org_id_key ON public.branches IS 'Supports composite foreign keys enforcing same-organization branch references.';

CREATE INDEX idx_branches_org_status ON public.branches (organization_id, status);
CREATE INDEX idx_branches_org_created ON public.branches (organization_id, created_at DESC);

CREATE TRIGGER trg_branches_updated_at
  BEFORE UPDATE ON public.branches
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMIT;
