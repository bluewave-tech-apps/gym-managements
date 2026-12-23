-- =============================================================================
-- Migration 20261227000200: Cash Management (Registers, Shifts, Movements,
--   Reconciliations)
-- Rollback:
--   DROP TABLE IF EXISTS public.cash_reconciliations,
--     public.cash_shift_transactions, public.cash_shifts,
--     public.cash_registers CASCADE;
-- =============================================================================

BEGIN;

-- 1. Cash Registers (per organization & branch) -------------------------------
CREATE TABLE public.cash_registers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  register_code text NOT NULL,
  name text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'active',
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  deactivated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT cr_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT cr_org_branch_code_key UNIQUE (organization_id, branch_id, register_code),
  CONSTRAINT cr_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT cr_code_fmt_chk CHECK (register_code ~ '^[A-Z0-9_-]{2,32}$'),
  CONSTRAINT cr_name_len_chk CHECK (char_length(btrim(name)) BETWEEN 2 AND 100),
  CONSTRAINT cr_status_chk CHECK (status IN ('active', 'inactive'))
);

CREATE INDEX idx_cash_registers_org_branch_status
  ON public.cash_registers (organization_id, branch_id, status);

CREATE TRIGGER trg_cash_registers_updated_at
  BEFORE UPDATE ON public.cash_registers
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.cash_registers IS 'Physical or virtual cash drawers belonging to one organization and branch.';

-- 2. Cash Shifts (distinct from HR employee shift_* tables) -------------------
CREATE TABLE public.cash_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  register_id uuid NOT NULL,
  shift_number text NOT NULL,
  responsible_employee_id uuid NOT NULL,
  opened_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  closed_by uuid REFERENCES public.app_users(id) ON DELETE RESTRICT,
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  currency_code char(3) NOT NULL,
  opening_balance numeric(12, 2) NOT NULL,
  expected_closing_balance numeric(12, 2),
  actual_closing_balance numeric(12, 2),
  difference_amount numeric(12, 2),
  status text NOT NULL DEFAULT 'open',
  opening_notes text,
  closing_notes text,
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT csh_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT csh_org_number_key UNIQUE (organization_id, shift_number),
  CONSTRAINT csh_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT csh_register_fk
    FOREIGN KEY (organization_id, register_id)
    REFERENCES public.cash_registers(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT csh_employee_fk
    FOREIGN KEY (organization_id, responsible_employee_id)
    REFERENCES public.employees(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT csh_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT csh_opening_chk CHECK (opening_balance >= 0),
  CONSTRAINT csh_actual_chk CHECK (actual_closing_balance IS NULL OR actual_closing_balance >= 0),
  CONSTRAINT csh_status_chk CHECK (status IN ('open', 'pending_reconciliation', 'discrepancy_rejected', 'closed')),
  CONSTRAINT csh_closed_consistency_chk CHECK (
    (status = 'open' AND closed_at IS NULL)
    OR (status <> 'open' AND actual_closing_balance IS NOT NULL AND expected_closing_balance IS NOT NULL AND difference_amount IS NOT NULL)
  ),
  CONSTRAINT csh_diff_formula_chk CHECK (
    difference_amount IS NULL OR difference_amount = actual_closing_balance - expected_closing_balance
  )
);

-- Strict invariant: only ONE open shift per cash register at any moment
CREATE UNIQUE INDEX uq_cash_shifts_one_open_per_register
  ON public.cash_shifts (register_id)
  WHERE status = 'open';

CREATE UNIQUE INDEX uq_cash_shifts_idempotency
  ON public.cash_shifts (organization_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX idx_cash_shifts_org_branch_status
  ON public.cash_shifts (organization_id, branch_id, status, opened_at DESC);

CREATE INDEX idx_cash_shifts_org_employee_status
  ON public.cash_shifts (organization_id, responsible_employee_id, status);

CREATE TRIGGER trg_cash_shifts_updated_at
  BEFORE UPDATE ON public.cash_shifts
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.cash_shifts IS 'Cash drawer shifts (one open per register, one responsible employee). Separate from HR employee_shift_assignments.';

-- 3. Immutable Append-Only Cash Shift Transactions ----------------------------
CREATE TABLE public.cash_shift_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  register_id uuid NOT NULL,
  cash_shift_id uuid NOT NULL,
  transaction_type text NOT NULL,
  direction text NOT NULL,
  amount numeric(12, 2) NOT NULL,
  currency_code char(3) NOT NULL,
  reference_type text,
  reference_id uuid,
  reason text,
  status text NOT NULL DEFAULT 'posted',
  performed_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  approval_request_id uuid REFERENCES public.approval_requests(id) ON DELETE SET NULL,
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT csht_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT csht_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT csht_register_fk
    FOREIGN KEY (organization_id, register_id)
    REFERENCES public.cash_registers(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT csht_shift_fk
    FOREIGN KEY (organization_id, cash_shift_id)
    REFERENCES public.cash_shifts(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT csht_type_chk CHECK (transaction_type IN (
    'opening', 'cash_payment', 'cash_refund', 'deposit', 'withdrawal', 'adjustment'
  )),
  CONSTRAINT csht_direction_chk CHECK (direction IN ('in', 'out')),
  CONSTRAINT csht_amount_chk CHECK (
    (transaction_type = 'opening' AND amount >= 0) OR (transaction_type <> 'opening' AND amount > 0)
  ),
  CONSTRAINT csht_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT csht_status_chk CHECK (status IN ('posted')),
  CONSTRAINT csht_dir_type_chk CHECK (
    (transaction_type IN ('opening', 'cash_payment', 'deposit') AND direction = 'in')
    OR (transaction_type IN ('cash_refund', 'withdrawal') AND direction = 'out')
    OR (transaction_type = 'adjustment')
  )
);

CREATE UNIQUE INDEX uq_cst_idempotency
  ON public.cash_shift_transactions (organization_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX idx_cst_org_shift_created
  ON public.cash_shift_transactions (organization_id, cash_shift_id, created_at);

CREATE INDEX idx_cst_reference
  ON public.cash_shift_transactions (organization_id, reference_type, reference_id)
  WHERE reference_id IS NOT NULL;

CREATE TRIGGER trg_cash_shift_transactions_immutable
  BEFORE UPDATE OR DELETE ON public.cash_shift_transactions
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

COMMENT ON TABLE public.cash_shift_transactions IS 'Immutable append-only cash drawer movement ledger linked to register and shift.';

-- 4. Cash Reconciliations (submission, review, approval, rejection) -----------
CREATE TABLE public.cash_reconciliations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  cash_shift_id uuid NOT NULL,
  submission_number integer NOT NULL DEFAULT 1,
  expected_balance numeric(12, 2) NOT NULL,
  actual_balance numeric(12, 2) NOT NULL,
  difference_amount numeric(12, 2) NOT NULL,
  currency_code char(3) NOT NULL,
  status text NOT NULL DEFAULT 'submitted',
  submitted_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  submission_notes text,
  reviewed_by uuid REFERENCES public.app_users(id) ON DELETE RESTRICT,
  reviewed_at timestamptz,
  review_notes text,
  approval_request_id uuid REFERENCES public.approval_requests(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT crec_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT crec_shift_submission_key UNIQUE (cash_shift_id, submission_number),
  CONSTRAINT crec_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT crec_shift_fk
    FOREIGN KEY (organization_id, cash_shift_id)
    REFERENCES public.cash_shifts(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT crec_submission_num_chk CHECK (submission_number >= 1),
  CONSTRAINT crec_actual_chk CHECK (actual_balance >= 0),
  CONSTRAINT crec_diff_chk CHECK (difference_amount = actual_balance - expected_balance),
  CONSTRAINT crec_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT crec_status_chk CHECK (status IN ('submitted', 'approved', 'rejected'))
);

CREATE INDEX idx_cash_reconciliations_org_status
  ON public.cash_reconciliations (organization_id, branch_id, status, submitted_at DESC);

CREATE TRIGGER trg_cash_reconciliations_updated_at
  BEFORE UPDATE ON public.cash_reconciliations
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.cash_reconciliations IS 'Audit-preserved shift closing reconciliation submissions and manager decisions.';

COMMIT;
