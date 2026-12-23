-- =============================================================================
-- Migration 20261227000400: Extend Payments & Payment Refunds; Create Invoices,
--   Invoice Items, Payment Receipts, Credit Notes & Refund Requests
-- Rollback:
--   DROP TABLE IF EXISTS public.refund_requests, public.credit_notes,
--     public.payment_receipts, public.invoice_items, public.invoices CASCADE;
--   (Reverse additive ALTER TABLE columns carefully if no dependent data exists.)
-- =============================================================================

BEGIN;

-- 1. Extend public.payments additively (preserve existing rows/constraints) ----
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS cash_shift_id uuid,
  ADD COLUMN IF NOT EXISTS discount_id uuid,
  ADD COLUMN IF NOT EXISTS transfer_bank_name text,
  ADD COLUMN IF NOT EXISTS transfer_account_last4 text,
  ADD COLUMN IF NOT EXISTS transfer_date date,
  ADD COLUMN IF NOT EXISTS proof_storage_path text,
  ADD COLUMN IF NOT EXISTS proof_file_name text,
  ADD COLUMN IF NOT EXISTS proof_mime_type text,
  ADD COLUMN IF NOT EXISTS proof_size_bytes integer,
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS rejected_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS rejected_at timestamptz,
  ADD COLUMN IF NOT EXISTS rejection_reason text,
  ADD COLUMN IF NOT EXISTS cancelled_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancellation_reason text;

ALTER TABLE public.payments
  DROP CONSTRAINT IF EXISTS pay_status_chk,
  DROP CONSTRAINT IF EXISTS pay_cash_shift_fk,
  DROP CONSTRAINT IF EXISTS pay_discount_fk,
  DROP CONSTRAINT IF EXISTS pay_proof_size_chk,
  DROP CONSTRAINT IF EXISTS pay_last4_chk;

ALTER TABLE public.payments
  ADD CONSTRAINT pay_status_chk CHECK (status IN (
    'pending', 'awaiting_verification', 'completed', 'failed', 'rejected', 'refunded', 'cancelled'
  )),
  ADD CONSTRAINT pay_cash_shift_fk
    FOREIGN KEY (organization_id, cash_shift_id)
    REFERENCES public.cash_shifts(organization_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT pay_discount_fk
    FOREIGN KEY (organization_id, discount_id)
    REFERENCES public.discounts(organization_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT pay_proof_size_chk CHECK (proof_size_bytes IS NULL OR proof_size_bytes BETWEEN 1 AND 10485760),
  ADD CONSTRAINT pay_last4_chk CHECK (transfer_account_last4 IS NULL OR transfer_account_last4 ~ '^[0-9]{4}$');

CREATE INDEX IF NOT EXISTS idx_payments_org_shift
  ON public.payments (organization_id, cash_shift_id)
  WHERE cash_shift_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payments_org_awaiting_verification
  ON public.payments (organization_id, branch_id, submitted_at DESC)
  WHERE status = 'awaiting_verification';

CREATE INDEX IF NOT EXISTS idx_payments_org_transfer_ref
  ON public.payments (organization_id, lower(btrim(transaction_reference)))
  WHERE transaction_reference IS NOT NULL;

-- 2. Official Invoices (immutable snapshot issued ONLY on completed payment) --
CREATE TABLE public.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  invoice_number text NOT NULL,
  payment_id uuid NOT NULL,
  subscription_id uuid NOT NULL,
  member_id uuid NOT NULL,
  invoice_type text NOT NULL DEFAULT 'standard',
  status text NOT NULL DEFAULT 'issued',
  issue_date timestamptz NOT NULL DEFAULT now(),
  currency_code char(3) NOT NULL,
  subtotal_amount numeric(12, 2) NOT NULL,
  discount_amount numeric(12, 2) NOT NULL DEFAULT 0.00,
  tax_amount numeric(12, 2) NOT NULL DEFAULT 0.00,
  total_amount numeric(12, 2) NOT NULL,
  tax_inclusive boolean NOT NULL DEFAULT false,
  seller_snapshot jsonb NOT NULL,
  buyer_snapshot jsonb NOT NULL,
  payment_snapshot jsonb NOT NULL,
  notes text,
  issued_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  voided_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  voided_at timestamptz,
  void_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT inv_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT inv_org_number_key UNIQUE (organization_id, invoice_number),
  CONSTRAINT inv_payment_unique UNIQUE (payment_id),
  CONSTRAINT inv_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT inv_payment_fk
    FOREIGN KEY (organization_id, payment_id)
    REFERENCES public.payments(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT inv_sub_fk
    FOREIGN KEY (organization_id, subscription_id)
    REFERENCES public.membership_subscriptions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT inv_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT inv_type_chk CHECK (invoice_type IN ('standard')),
  CONSTRAINT inv_status_chk CHECK (status IN ('issued', 'partially_refunded', 'refunded', 'voided')),
  CONSTRAINT inv_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT inv_subtotal_chk CHECK (subtotal_amount >= 0),
  CONSTRAINT inv_discount_chk CHECK (discount_amount >= 0 AND discount_amount <= subtotal_amount),
  CONSTRAINT inv_tax_chk CHECK (tax_amount >= 0),
  CONSTRAINT inv_total_chk CHECK (
    total_amount >= 0 AND (
      (tax_inclusive = true AND total_amount = subtotal_amount - discount_amount)
      OR (tax_inclusive = false AND total_amount = subtotal_amount - discount_amount + tax_amount)
    )
  ),
  CONSTRAINT inv_seller_obj_chk CHECK (jsonb_typeof(seller_snapshot) = 'object'),
  CONSTRAINT inv_buyer_obj_chk CHECK (jsonb_typeof(buyer_snapshot) = 'object'),
  CONSTRAINT inv_payment_obj_chk CHECK (jsonb_typeof(payment_snapshot) = 'object')
);

CREATE INDEX idx_invoices_org_branch_date
  ON public.invoices (organization_id, branch_id, issue_date DESC);
CREATE INDEX idx_invoices_org_member
  ON public.invoices (organization_id, member_id, issue_date DESC);
CREATE INDEX idx_invoices_org_status
  ON public.invoices (organization_id, status, issue_date DESC);

CREATE TRIGGER trg_invoices_updated_at
  BEFORE UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.invoices IS 'Official immutable financial invoice documents generated strictly after successful payment confirmation.';

-- 3. Immutable Invoice Line Items (generic for future services/products) ------
CREATE TABLE public.invoice_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  invoice_id uuid NOT NULL,
  line_number integer NOT NULL,
  item_type text NOT NULL,
  reference_id uuid,
  description text NOT NULL,
  quantity numeric(10, 2) NOT NULL DEFAULT 1.00,
  unit_price numeric(12, 2) NOT NULL,
  discount_amount numeric(12, 2) NOT NULL DEFAULT 0.00,
  tax_rate_percent numeric(5, 2) NOT NULL DEFAULT 0.00,
  tax_amount numeric(12, 2) NOT NULL DEFAULT 0.00,
  line_total numeric(12, 2) NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ii_invoice_line_key UNIQUE (invoice_id, line_number),
  CONSTRAINT ii_invoice_fk
    FOREIGN KEY (organization_id, invoice_id)
    REFERENCES public.invoices(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT ii_line_num_chk CHECK (line_number >= 1),
  CONSTRAINT ii_type_chk CHECK (item_type IN ('subscription', 'service', 'product')),
  CONSTRAINT ii_qty_chk CHECK (quantity > 0),
  CONSTRAINT ii_unit_price_chk CHECK (unit_price >= 0),
  CONSTRAINT ii_discount_chk CHECK (discount_amount >= 0),
  CONSTRAINT ii_tax_rate_chk CHECK (tax_rate_percent BETWEEN 0 AND 100),
  CONSTRAINT ii_tax_chk CHECK (tax_amount >= 0),
  CONSTRAINT ii_total_chk CHECK (line_total >= 0),
  CONSTRAINT ii_meta_obj_chk CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX idx_invoice_items_org_invoice ON public.invoice_items (organization_id, invoice_id);

CREATE TRIGGER trg_invoice_items_immutable
  BEFORE UPDATE OR DELETE ON public.invoice_items
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

-- 4. Separate Immutable Payment Receipts (proof of payment received) ----------
CREATE TABLE public.payment_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  receipt_number text NOT NULL,
  payment_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  member_id uuid NOT NULL,
  amount numeric(12, 2) NOT NULL,
  currency_code char(3) NOT NULL,
  payment_method_code text NOT NULL,
  payment_method_name text NOT NULL,
  transaction_reference text,
  payment_date timestamptz NOT NULL,
  received_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  received_by_name text NOT NULL,
  confirmed_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  confirmed_by_name text,
  seller_snapshot jsonb NOT NULL,
  buyer_snapshot jsonb NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT rcp_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT rcp_org_number_key UNIQUE (organization_id, receipt_number),
  CONSTRAINT rcp_payment_unique UNIQUE (payment_id),
  CONSTRAINT rcp_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT rcp_payment_fk
    FOREIGN KEY (organization_id, payment_id)
    REFERENCES public.payments(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT rcp_invoice_fk
    FOREIGN KEY (organization_id, invoice_id)
    REFERENCES public.invoices(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT rcp_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT rcp_amount_chk CHECK (amount >= 0),
  CONSTRAINT rcp_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT rcp_seller_obj_chk CHECK (jsonb_typeof(seller_snapshot) = 'object'),
  CONSTRAINT rcp_buyer_obj_chk CHECK (jsonb_typeof(buyer_snapshot) = 'object')
);

CREATE INDEX idx_payment_receipts_org_branch_date
  ON public.payment_receipts (organization_id, branch_id, issued_at DESC);
CREATE INDEX idx_payment_receipts_org_member
  ON public.payment_receipts (organization_id, member_id, issued_at DESC);

CREATE TRIGGER trg_payment_receipts_immutable
  BEFORE UPDATE OR DELETE ON public.payment_receipts
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

COMMENT ON TABLE public.payment_receipts IS 'Separate immutable proof-of-payment documents distinct from official invoices.';

-- 5. Refund Requests (lifecycle wrapper around append-only payment_refunds) ---
CREATE TABLE public.refund_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  request_number text NOT NULL,
  payment_id uuid NOT NULL,
  invoice_id uuid,
  subscription_id uuid NOT NULL,
  member_id uuid NOT NULL,
  payment_method_id uuid NOT NULL,
  cash_shift_id uuid,
  requested_amount numeric(12, 2) NOT NULL,
  currency_code char(3) NOT NULL,
  reason text NOT NULL,
  notes text,
  reference_number text,
  status text NOT NULL DEFAULT 'requested',
  requested_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  approval_request_id uuid REFERENCES public.approval_requests(id) ON DELETE SET NULL,
  decided_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  decision_notes text,
  refund_id uuid,
  processed_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  processed_at timestamptz,
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT rfr_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT rfr_org_number_key UNIQUE (organization_id, request_number),
  CONSTRAINT rfr_org_idempotency_key UNIQUE (organization_id, idempotency_key),
  CONSTRAINT rfr_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT rfr_payment_fk
    FOREIGN KEY (organization_id, payment_id)
    REFERENCES public.payments(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT rfr_invoice_fk
    FOREIGN KEY (organization_id, invoice_id)
    REFERENCES public.invoices(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT rfr_sub_fk
    FOREIGN KEY (organization_id, subscription_id)
    REFERENCES public.membership_subscriptions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT rfr_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT rfr_method_fk
    FOREIGN KEY (organization_id, payment_method_id)
    REFERENCES public.payment_methods(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT rfr_shift_fk
    FOREIGN KEY (organization_id, cash_shift_id)
    REFERENCES public.cash_shifts(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT rfr_refund_fk
    FOREIGN KEY (organization_id, refund_id)
    REFERENCES public.payment_refunds(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT rfr_amount_chk CHECK (requested_amount > 0),
  CONSTRAINT rfr_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT rfr_reason_chk CHECK (char_length(btrim(reason)) >= 3),
  CONSTRAINT rfr_status_chk CHECK (status IN (
    'requested', 'pending_approval', 'approved', 'rejected', 'processed', 'cancelled'
  ))
);

CREATE INDEX idx_refund_requests_org_status
  ON public.refund_requests (organization_id, branch_id, status, created_at DESC);
CREATE INDEX idx_refund_requests_org_payment
  ON public.refund_requests (organization_id, payment_id);

CREATE TRIGGER trg_refund_requests_updated_at
  BEFORE UPDATE ON public.refund_requests
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.refund_requests IS 'Tracked refund lifecycle (requested -> approved/rejected -> processed). Executed rows write append-only payment_refunds.';

-- 6. Extend public.payment_refunds additively (remains append-only!) ----------
ALTER TABLE public.payment_refunds
  ADD COLUMN IF NOT EXISTS refund_request_id uuid,
  ADD COLUMN IF NOT EXISTS cash_shift_id uuid,
  ADD COLUMN IF NOT EXISTS payment_method_id uuid;

ALTER TABLE public.payment_refunds
  DROP CONSTRAINT IF EXISTS pr_refund_request_fk,
  DROP CONSTRAINT IF EXISTS pr_cash_shift_fk,
  DROP CONSTRAINT IF EXISTS pr_method_fk;

ALTER TABLE public.payment_refunds
  ADD CONSTRAINT pr_refund_request_fk
    FOREIGN KEY (organization_id, refund_request_id)
    REFERENCES public.refund_requests(organization_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT pr_cash_shift_fk
    FOREIGN KEY (organization_id, cash_shift_id)
    REFERENCES public.cash_shifts(organization_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT pr_method_fk
    FOREIGN KEY (organization_id, payment_method_id)
    REFERENCES public.payment_methods(organization_id, id) ON DELETE RESTRICT;

-- 7. Immutable Credit Notes (issued on every refund & controlled invoice void)
CREATE TABLE public.credit_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  credit_note_number text NOT NULL,
  invoice_id uuid NOT NULL,
  payment_id uuid NOT NULL,
  refund_id uuid,
  member_id uuid NOT NULL,
  note_type text NOT NULL,
  amount numeric(12, 2) NOT NULL,
  tax_amount numeric(12, 2) NOT NULL DEFAULT 0.00,
  currency_code char(3) NOT NULL,
  reason text NOT NULL,
  seller_snapshot jsonb NOT NULL,
  buyer_snapshot jsonb NOT NULL,
  issued_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  issued_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT cn_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT cn_org_number_key UNIQUE (organization_id, credit_note_number),
  CONSTRAINT cn_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT cn_invoice_fk
    FOREIGN KEY (organization_id, invoice_id)
    REFERENCES public.invoices(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT cn_payment_fk
    FOREIGN KEY (organization_id, payment_id)
    REFERENCES public.payments(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT cn_refund_fk
    FOREIGN KEY (organization_id, refund_id)
    REFERENCES public.payment_refunds(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT cn_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT cn_type_chk CHECK (note_type IN ('partial_refund', 'full_refund', 'invoice_void')),
  CONSTRAINT cn_amount_chk CHECK (amount > 0),
  CONSTRAINT cn_tax_chk CHECK (tax_amount >= 0),
  CONSTRAINT cn_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT cn_reason_chk CHECK (char_length(btrim(reason)) >= 3)
);

CREATE UNIQUE INDEX uq_credit_notes_refund
  ON public.credit_notes (refund_id)
  WHERE refund_id IS NOT NULL;

CREATE INDEX idx_credit_notes_org_invoice
  ON public.credit_notes (organization_id, invoice_id, issued_at DESC);

CREATE TRIGGER trg_credit_notes_immutable
  BEFORE UPDATE OR DELETE ON public.credit_notes
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

COMMENT ON TABLE public.credit_notes IS 'Immutable credit notes issued for partial/full refunds and controlled invoice voids; e-invoice ready.';

COMMIT;
