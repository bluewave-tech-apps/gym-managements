-- =============================================================================
-- Migration 0007: RBAC Catalog — Modules, Screens, and Permissions
-- Rollback: DROP TABLE IF EXISTS public.permissions, public.app_screens,
--             public.app_modules CASCADE;
-- =============================================================================

BEGIN;

CREATE TABLE public.app_modules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  name text NOT NULL,
  description text,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT app_modules_code_key UNIQUE (code),
  CONSTRAINT app_modules_code_fmt_chk CHECK (code ~ '^[a-z][a-z0-9_]{1,49}$')
);

COMMENT ON TABLE public.app_modules IS 'Global registry of SaaS application modules.';

CREATE TABLE public.app_screens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id uuid NOT NULL REFERENCES public.app_modules(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  route text NOT NULL,
  parent_screen_id uuid REFERENCES public.app_screens(id) ON DELETE RESTRICT,
  required_permission_code text,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT app_screens_code_key UNIQUE (code),
  CONSTRAINT app_screens_route_chk CHECK (route LIKE '/%')
);

COMMENT ON TABLE public.app_screens IS 'Global registry of application screens and routes for permission-aware navigation.';

CREATE INDEX idx_app_screens_module ON public.app_screens (module_id, sort_order);
CREATE INDEX idx_app_screens_parent ON public.app_screens (parent_screen_id) WHERE parent_screen_id IS NOT NULL;

CREATE TABLE public.permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id uuid NOT NULL REFERENCES public.app_modules(id) ON DELETE RESTRICT,
  code text NOT NULL,
  action text NOT NULL,
  description text,
  is_sensitive boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT permissions_code_key UNIQUE (code),
  CONSTRAINT permissions_code_fmt_chk CHECK (code ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,2}$')
);

COMMENT ON TABLE public.permissions IS 'Canonical permission catalog. Naming convention: <module>.<action> or <module>.<subresource>.<action>.';

CREATE INDEX idx_permissions_module ON public.permissions (module_id);
CREATE INDEX idx_permissions_sensitive ON public.permissions (is_sensitive) WHERE is_sensitive = true;

COMMIT;
