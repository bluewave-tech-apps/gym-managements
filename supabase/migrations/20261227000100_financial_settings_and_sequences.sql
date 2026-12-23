-- =============================================================================
-- Migration 20261227000100: Financial Settings, Document Number Sequences &
--   V1 Payment Methods Alignment (Cash & Bank Transfer only)
-- Rollback:
--   DROP FUNCTION IF EXISTS app_security.next_document_number(uuid, uuid, text, timestamptz);
--   DROP TABLE IF EXISTS public.document_number_sequences, public.financial_settings CASCADE;
--   UPDATE public.payment_methods SET is_active = true WHERE code IN ('card', 'instapay');
-- =============================================================================

BEGIN;

-- 1. Dedicated 1:1 Financial Settings per organization ------------------------
-- Note: Tax rate (default_tax_rate_percent), auto-discount threshold
-- (max_auto_discount_percent), payment_code_prefix, refund_code_prefix, and
-- refund_policy_mode remain exclusively in public.membership_settings (no duplication).
CREATE TABLE public.financial_settings (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE RESTRICT,

  -- Refund policies
  refunds_enabled boolean NOT NULL DEFAULT true,
  allow_refund_after_activation boolean NOT NULL DEFAULT true,
  refund_approval_required boolean NOT NULL DEFAULT true,
  refund_min_approval_levels integer NOT NULL DEFAULT 1,
  enforce_refund_sod boolean NOT NULL DEFAULT true,
  max_refundable_amount numeric(12, 2),
  refund_allowed_days integer,
  allow_cash_refund boolean NOT NULL DEFAULT true,
  allow_bank_transfer_refund boolean NOT NULL DEFAULT true,

  -- Bank transfer policies
  enforce_transfer_sod boolean NOT NULL DEFAULT true,
  require_transfer_proof boolean NOT NULL DEFAULT true,
  duplicate_transfer_ref_policy text NOT NULL DEFAULT 'block',

  -- Cash register & shift policies
  require_open_shift_for_cash boolean NOT NULL DEFAULT true,
  cash_difference_approval_threshold numeric(12, 2) NOT NULL DEFAULT 0.00,
  require_reconciliation_approval_always boolean NOT NULL DEFAULT false,
  enforce_reconciliation_sod boolean NOT NULL DEFAULT true,

  -- Document numbering policies
  numbering_scope text NOT NULL DEFAULT 'organization',
  numbering_reset_period text NOT NULL DEFAULT 'yearly',
  invoice_code_prefix text NOT NULL DEFAULT 'INV',
  receipt_code_prefix text NOT NULL DEFAULT 'RCP',
  credit_note_code_prefix text NOT NULL DEFAULT 'CN',
  cash_shift_code_prefix text NOT NULL DEFAULT 'SHF',
  refund_request_code_prefix text NOT NULL DEFAULT 'RFR',
  fiscal_year_start_month integer NOT NULL DEFAULT 1,

  -- Future Egyptian e-invoicing readiness (disabled in V1; no compliance claim)
  einvoice_enabled boolean NOT NULL DEFAULT false,
  einvoice_provider text,
  einvoice_environment text NOT NULL DEFAULT 'sandbox',
  tax_registration_number text,
  tax_office_code text,

  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT fs_refund_levels_chk CHECK (refund_min_approval_levels BETWEEN 1 AND 5),
  CONSTRAINT fs_max_refund_chk CHECK (max_refundable_amount IS NULL OR max_refundable_amount >= 0),
  CONSTRAINT fs_refund_days_chk CHECK (refund_allowed_days IS NULL OR refund_allowed_days BETWEEN 0 AND 3650),
  CONSTRAINT fs_dup_ref_policy_chk CHECK (duplicate_transfer_ref_policy IN ('allow', 'warn', 'block')),
  CONSTRAINT fs_cash_diff_thresh_chk CHECK (cash_difference_approval_threshold >= 0),
  CONSTRAINT fs_num_scope_chk CHECK (numbering_scope IN ('organization', 'branch')),
  CONSTRAINT fs_num_reset_chk CHECK (numbering_reset_period IN ('yearly', 'never')),
  CONSTRAINT fs_inv_prefix_chk CHECK (invoice_code_prefix ~ '^[A-Z0-9]{2,8}$'),
  CONSTRAINT fs_rcp_prefix_chk CHECK (receipt_code_prefix ~ '^[A-Z0-9]{2,8}$'),
  CONSTRAINT fs_cn_prefix_chk CHECK (credit_note_code_prefix ~ '^[A-Z0-9]{2,8}$'),
  CONSTRAINT fs_shf_prefix_chk CHECK (cash_shift_code_prefix ~ '^[A-Z0-9]{2,8}$'),
  CONSTRAINT fs_rfr_prefix_chk CHECK (refund_request_code_prefix ~ '^[A-Z0-9]{2,8}$'),
  CONSTRAINT fs_fiscal_month_chk CHECK (fiscal_year_start_month BETWEEN 1 AND 12),
  CONSTRAINT fs_einvoice_env_chk CHECK (einvoice_environment IN ('sandbox', 'production')),
  CONSTRAINT fs_einvoice_provider_chk CHECK (einvoice_provider IS NULL OR einvoice_provider ~ '^[a-z][a-z0-9_]{1,49}$')
);

CREATE TRIGGER trg_financial_settings_updated_at
  BEFORE UPDATE ON public.financial_settings
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.financial_settings IS 'Per-organization financial policies for cash shifts, bank transfer verification, refunds, document numbering, and future e-invoice integration.';

-- 2. Concurrency-safe Document Number Sequences -------------------------------
-- Matches the proven organization_member_sequences atomic upsert pattern (never MAX+1).
CREATE TABLE public.document_number_sequences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_scope_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000'::uuid,
  document_type text NOT NULL,
  period_key text NOT NULL,
  last_value bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT dns_scope_unique UNIQUE (organization_id, branch_scope_id, document_type, period_key),
  CONSTRAINT dns_doc_type_chk CHECK (document_type IN (
    'payment', 'invoice', 'receipt', 'refund', 'refund_request', 'credit_note', 'cash_shift'
  )),
  CONSTRAINT dns_period_key_chk CHECK (char_length(btrim(period_key)) BETWEEN 3 AND 16),
  CONSTRAINT dns_last_value_chk CHECK (last_value >= 0)
);

CREATE INDEX idx_dns_org_type
  ON public.document_number_sequences (organization_id, document_type);

COMMENT ON TABLE public.document_number_sequences IS 'Atomic concurrency-safe sequential counters for financial documents (org or branch scope, yearly or continuous).';

-- 3. Atomic sequential document number allocator ------------------------------
CREATE OR REPLACE FUNCTION app_security.next_document_number(
  p_org_id uuid,
  p_branch_id uuid,
  p_doc_type text,
  p_at timestamptz DEFAULT now()
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_nil_uuid constant uuid := '00000000-0000-0000-0000-000000000000'::uuid;
  v_scope text := 'organization';
  v_reset text := 'yearly';
  v_fiscal_start int := 1;
  v_prefix text;
  v_tz text := 'UTC';
  v_branch_code text;
  v_branch_scope uuid := v_nil_uuid;
  v_local_ts timestamp;
  v_year int;
  v_month int;
  v_fiscal_year int;
  v_period_key text;
  v_next bigint;
BEGIN
  IF p_org_id IS NULL THEN
    RAISE EXCEPTION 'organization_id is required' USING ERRCODE = '22023';
  END IF;

  IF p_doc_type NOT IN ('payment', 'invoice', 'receipt', 'refund', 'refund_request', 'credit_note', 'cash_shift') THEN
    RAISE EXCEPTION 'Unsupported document type: %', p_doc_type USING ERRCODE = '22023';
  END IF;

  -- Load org/branch timezone & numbering settings
  SELECT
    COALESCE(b.timezone, o.timezone, 'UTC'),
    b.branch_code
  INTO v_tz, v_branch_code
  FROM public.organizations o
  LEFT JOIN public.branches b
    ON b.organization_id = o.id AND b.id = p_branch_id
  WHERE o.id = p_org_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Organization not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT
    COALESCE(fs.numbering_scope, 'organization'),
    COALESCE(fs.numbering_reset_period, 'yearly'),
    COALESCE(fs.fiscal_year_start_month, 1),
    CASE p_doc_type
      WHEN 'invoice' THEN COALESCE(fs.invoice_code_prefix, 'INV')
      WHEN 'receipt' THEN COALESCE(fs.receipt_code_prefix, 'RCP')
      WHEN 'credit_note' THEN COALESCE(fs.credit_note_code_prefix, 'CN')
      WHEN 'cash_shift' THEN COALESCE(fs.cash_shift_code_prefix, 'SHF')
      WHEN 'refund_request' THEN COALESCE(fs.refund_request_code_prefix, 'RFR')
      WHEN 'payment' THEN COALESCE(ms.payment_code_prefix, 'PAY')
      WHEN 'refund' THEN COALESCE(ms.refund_code_prefix, 'REF')
    END
  INTO v_scope, v_reset, v_fiscal_start, v_prefix
  FROM public.organizations o
  LEFT JOIN public.financial_settings fs ON fs.organization_id = o.id
  LEFT JOIN public.membership_settings ms ON ms.organization_id = o.id
  WHERE o.id = p_org_id;

  v_prefix := COALESCE(v_prefix, UPPER(LEFT(p_doc_type, 3)));

  IF v_scope = 'branch' AND p_branch_id IS NOT NULL THEN
    v_branch_scope := p_branch_id;
  END IF;

  v_local_ts := p_at AT TIME ZONE COALESCE(v_tz, 'UTC');
  v_year := EXTRACT(YEAR FROM v_local_ts)::int;
  v_month := EXTRACT(MONTH FROM v_local_ts)::int;

  IF v_reset = 'yearly' THEN
    IF v_fiscal_start > 1 AND v_month < v_fiscal_start THEN
      v_fiscal_year := v_year - 1;
    ELSE
      v_fiscal_year := v_year;
    END IF;
    v_period_key := v_fiscal_year::text;
  ELSE
    v_period_key := 'ALL';
  END IF;

  -- Atomic upsert row lock ensures strictly unique sequential values under concurrency
  INSERT INTO public.document_number_sequences (
    organization_id, branch_scope_id, document_type, period_key, last_value, updated_at
  ) VALUES (
    p_org_id, v_branch_scope, p_doc_type, v_period_key, 1, now()
  )
  ON CONFLICT (organization_id, branch_scope_id, document_type, period_key)
  DO UPDATE SET
    last_value = public.document_number_sequences.last_value + 1,
    updated_at = now()
  RETURNING last_value INTO v_next;

  IF v_scope = 'branch' AND v_branch_code IS NOT NULL THEN
    IF v_period_key = 'ALL' THEN
      RETURN v_prefix || '-' || v_branch_code || '-' || lpad(v_next::text, 6, '0');
    END IF;
    RETURN v_prefix || '-' || v_branch_code || '-' || v_period_key || '-' || lpad(v_next::text, 6, '0');
  END IF;

  IF v_period_key = 'ALL' THEN
    RETURN v_prefix || '-' || lpad(v_next::text, 6, '0');
  END IF;

  RETURN v_prefix || '-' || v_period_key || '-' || lpad(v_next::text, 6, '0');
END;
$$;

REVOKE ALL ON FUNCTION app_security.next_document_number(uuid, uuid, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_security.next_document_number(uuid, uuid, text, timestamptz) TO service_role, postgres;

-- 4. V1 Payment Methods Alignment (keep rows for future use, deactivate card/instapay)
UPDATE public.payment_methods
SET is_active = false, updated_at = now()
WHERE code IN ('card', 'instapay') AND is_active = true;

-- 5. Update org defaults bootstrap helper to seed financial_settings & V1 methods
CREATE OR REPLACE FUNCTION app_security.bootstrap_org_membership_defaults(p_org_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_approve_perm_id uuid;
BEGIN
  INSERT INTO public.membership_settings (organization_id)
  VALUES (p_org_id)
  ON CONFLICT (organization_id) DO NOTHING;

  INSERT INTO public.financial_settings (organization_id)
  VALUES (p_org_id)
  ON CONFLICT (organization_id) DO NOTHING;

  INSERT INTO public.payment_methods (
    organization_id, code, name, requires_verification, requires_reference, is_active, sort_order
  ) VALUES
    (p_org_id, 'cash', 'Cash', false, false, true, 10),
    (p_org_id, 'bank_transfer', 'Bank Transfer', true, true, true, 20),
    (p_org_id, 'card', 'Card (POS)', false, true, false, 30),
    (p_org_id, 'instapay', 'InstaPay', true, true, false, 40)
  ON CONFLICT (organization_id, code) DO NOTHING;

  SELECT id INTO v_approve_perm_id FROM public.permissions WHERE code = 'approvals.approve';

  IF v_approve_perm_id IS NOT NULL THEN
    INSERT INTO public.approval_policies (organization_id, action_code, required_permission_id, approval_levels, is_active) VALUES
      (p_org_id, 'payments.refund', v_approve_perm_id, 1, true),
      (p_org_id, 'subscriptions.discount', v_approve_perm_id, 1, true),
      (p_org_id, 'membership_access.override', v_approve_perm_id, 1, false)
    ON CONFLICT (organization_id, action_code) DO NOTHING;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION app_security.bootstrap_org_membership_defaults(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_security.bootstrap_org_membership_defaults(uuid) TO service_role, postgres;

-- Backfill financial_settings for all existing organizations idempotently
INSERT INTO public.financial_settings (organization_id)
SELECT id FROM public.organizations
ON CONFLICT (organization_id) DO NOTHING;

COMMIT;
