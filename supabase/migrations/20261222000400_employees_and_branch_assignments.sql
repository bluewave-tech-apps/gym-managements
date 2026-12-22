-- =============================================================================
-- Migration 0004: Employees and Employee Branch Assignments
-- Rollback: DROP TABLE IF EXISTS public.employee_branch_assignments, public.employees CASCADE;
-- =============================================================================

BEGIN;

CREATE TABLE public.employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  user_id uuid REFERENCES public.app_users(id) ON DELETE RESTRICT,
  employee_number text NOT NULL,
  primary_branch_id uuid,
  job_title text NOT NULL,
  employment_type text NOT NULL DEFAULT 'full_time',
  hire_date date,
  termination_date date,
  termination_reason text,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT employees_org_number_key UNIQUE (organization_id, employee_number),
  CONSTRAINT employees_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT employees_primary_branch_fk
    FOREIGN KEY (organization_id, primary_branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT employees_number_len_chk CHECK (char_length(btrim(employee_number)) BETWEEN 1 AND 32),
  CONSTRAINT employees_job_title_len_chk CHECK (char_length(btrim(job_title)) BETWEEN 2 AND 120),
  CONSTRAINT employees_employment_type_chk CHECK (employment_type IN ('full_time', 'part_time', 'contract', 'intern')),
  CONSTRAINT employees_status_chk CHECK (status IN ('pending', 'active', 'suspended', 'terminated')),
  CONSTRAINT employees_active_requires_user_branch_chk
    CHECK (status NOT IN ('active', 'suspended') OR (user_id IS NOT NULL AND primary_branch_id IS NOT NULL)),
  CONSTRAINT employees_term_date_chk
    CHECK (termination_date IS NULL OR hire_date IS NULL OR termination_date >= hire_date),
  CONSTRAINT employees_terminated_requires_date_chk
    CHECK (status <> 'terminated' OR termination_date IS NOT NULL)
);

COMMENT ON TABLE public.employees IS 'Staff profile scoped to one organization. History preserved via status=terminated.';

CREATE UNIQUE INDEX uq_employees_org_user_not_null
  ON public.employees (organization_id, user_id)
  WHERE user_id IS NOT NULL;

CREATE INDEX idx_employees_org_status ON public.employees (organization_id, status);
CREATE INDEX idx_employees_org_branch ON public.employees (organization_id, primary_branch_id);
CREATE INDEX idx_employees_user ON public.employees (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX idx_employees_number_trgm ON public.employees USING gin (employee_number extensions.gin_trgm_ops);

CREATE TRIGGER trg_employees_updated_at
  BEFORE UPDATE ON public.employees
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- Multi-branch employee assignments -------------------------------------------
CREATE TABLE public.employee_branch_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  is_primary boolean NOT NULL DEFAULT false,
  assigned_from timestamptz NOT NULL DEFAULT now(),
  assigned_until timestamptz,
  status text NOT NULL DEFAULT 'active',
  assigned_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT emp_branch_employee_fk
    FOREIGN KEY (organization_id, employee_id)
    REFERENCES public.employees(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT emp_branch_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT emp_branch_dates_chk CHECK (assigned_until IS NULL OR assigned_until > assigned_from),
  CONSTRAINT emp_branch_status_chk CHECK (status IN ('pending', 'active', 'inactive'))
);

COMMENT ON TABLE public.employee_branch_assignments IS 'Historical and active multi-branch assignments for employees.';

-- At most one active primary branch per employee
CREATE UNIQUE INDEX uq_emp_branch_active_primary
  ON public.employee_branch_assignments (employee_id)
  WHERE is_primary = true AND status = 'active';

-- Prevent duplicate active assignments for the same employee + branch
CREATE UNIQUE INDEX uq_emp_branch_active_pair
  ON public.employee_branch_assignments (employee_id, branch_id)
  WHERE status = 'active';

CREATE INDEX idx_emp_branch_active_lookup
  ON public.employee_branch_assignments (organization_id, employee_id, branch_id)
  WHERE status = 'active';
CREATE INDEX idx_emp_branch_org_branch
  ON public.employee_branch_assignments (organization_id, branch_id, status);

CREATE TRIGGER trg_employee_branch_assignments_updated_at
  BEFORE UPDATE ON public.employee_branch_assignments
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMIT;
