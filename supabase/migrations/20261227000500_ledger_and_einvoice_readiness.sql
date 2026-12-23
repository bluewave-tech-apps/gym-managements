-- =============================================================================
-- Migration 20261227000500: Operational Financial Transaction Log, External
--   E-Invoice Integration Readiness, Outbox Events & Security Event Types
-- Rollback:
--   DROP TABLE IF EXISTS public.integration_outbox_events,
--     public.external_invoice_integrations,
--     public.financial_transactions CASCADE;
-- =============================================================================

BEGIN;

-- 1. Operational Financial Transaction Log (NOT a double-entry GL ledger) -----
CREATE TABLE public.financial_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  transaction_type text NOT NULL,
  direction text NOT NULL,
  amount numeric(12, 2) NOT NULL,
  currency_code char(3) NOT NULL,
  payment_id uuid,
  invoice_id uuid,
  receipt_id uuid,
  refund_id uuid,
  credit_note_id uuid,
  cash_shift_id uuid,
  actor_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  correlation_id text,
  idempotency_key text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ft_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT ft_payment_fk
    FOREIGN KEY (organization_id, payment_id)
    REFERENCES public.payments(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT ft_invoice_fk
    FOREIGN KEY (organization_id, invoice_id)
    REFERENCES public.invoices(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT ft_receipt_fk
    FOREIGN KEY (organization_id, receipt_id)
    REFERENCES public.payment_receipts(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT ft_refund_fk
    FOREIGN KEY (organization_id, refund_id)
    REFERENCES public.payment_refunds(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT ft_credit_note_fk
    FOREIGN KEY (organization_id, credit_note_id)
    REFERENCES public.credit_notes(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT ft_cash_shift_fk
    FOREIGN KEY (organization_id, cash_shift_id)
    REFERENCES public.cash_shifts(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT ft_type_chk CHECK (transaction_type IN (
    'payment_received', 'refund_issued', 'credit_note_issued',
    'cash_deposit', 'cash_withdrawal', 'cash_adjustment', 'invoice_voided'
  )),
  CONSTRAINT ft_direction_chk CHECK (direction IN ('inflow', 'outflow', 'neutral')),
  CONSTRAINT ft_amount_chk CHECK (amount >= 0),
  CONSTRAINT ft_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT ft_meta_obj_chk CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE UNIQUE INDEX uq_financial_transactions_idempotency
  ON public.financial_transactions (organization_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX idx_financial_transactions_org_occurred
  ON public.financial_transactions (organization_id, branch_id, occurred_at DESC);

CREATE TRIGGER trg_financial_transactions_immutable
  BEFORE UPDATE OR DELETE ON public.financial_transactions
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

COMMENT ON TABLE public.financial_transactions IS 'Immutable append-only operational financial transaction log (explicitly NOT a full double-entry general ledger).';

-- 2. External Invoice Integrations (Egyptian e-invoicing / ETA readiness) -----
CREATE TABLE public.external_invoice_integrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  document_type text NOT NULL,
  invoice_id uuid,
  credit_note_id uuid,
  provider_code text NOT NULL DEFAULT 'egypt_eta',
  external_document_id text,
  external_uuid text,
  submission_status text NOT NULL DEFAULT 'not_submitted',
  attempt_count integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5,
  next_retry_at timestamptz,
  last_error_code text,
  last_error_message text,
  validation_errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  verification_qr_data text,
  provider_response jsonb,
  idempotency_key text NOT NULL,
  submitted_at timestamptz,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT eii_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT eii_org_idempotency_key UNIQUE (organization_id, idempotency_key),
  CONSTRAINT eii_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT eii_invoice_fk
    FOREIGN KEY (organization_id, invoice_id)
    REFERENCES public.invoices(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT eii_credit_note_fk
    FOREIGN KEY (organization_id, credit_note_id)
    REFERENCES public.credit_notes(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT eii_doc_type_chk CHECK (document_type IN ('invoice', 'credit_note')),
  CONSTRAINT eii_one_doc_chk CHECK (
    (document_type = 'invoice' AND invoice_id IS NOT NULL AND credit_note_id IS NULL)
    OR (document_type = 'credit_note' AND credit_note_id IS NOT NULL AND invoice_id IS NULL)
  ),
  CONSTRAINT eii_status_chk CHECK (submission_status IN (
    'not_submitted', 'pending', 'submitted', 'accepted', 'rejected', 'failed', 'cancelled'
  )),
  CONSTRAINT eii_attempts_chk CHECK (attempt_count >= 0 AND max_attempts >= 1),
  CONSTRAINT eii_val_errs_arr_chk CHECK (jsonb_typeof(validation_errors) = 'array')
);

CREATE INDEX idx_eii_org_status
  ON public.external_invoice_integrations (organization_id, submission_status, next_retry_at);

CREATE TRIGGER trg_external_invoice_integrations_updated_at
  BEFORE UPDATE ON public.external_invoice_integrations
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.external_invoice_integrations IS 'Integration-ready tracking for future external e-invoicing providers (e.g., Egyptian ETA). No live submission or compliance claimed in V1.';

-- 3. Integration Outbox Events (reliable async delivery & retry) --------------
CREATE TABLE public.integration_outbox_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid,
  event_type text NOT NULL,
  aggregate_type text NOT NULL,
  aggregate_id uuid NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  idempotency_key text NOT NULL,
  correlation_id text,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ioe_org_idempotency_key UNIQUE (organization_id, idempotency_key),
  CONSTRAINT ioe_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT ioe_status_chk CHECK (status IN ('pending', 'processing', 'delivered', 'failed', 'dead_letter')),
  CONSTRAINT ioe_attempts_chk CHECK (attempts >= 0 AND max_attempts >= 1),
  CONSTRAINT ioe_payload_obj_chk CHECK (jsonb_typeof(payload) = 'object')
);

CREATE INDEX idx_ioe_status_next
  ON public.integration_outbox_events (status, next_attempt_at)
  WHERE status IN ('pending', 'failed');

CREATE TRIGGER trg_integration_outbox_events_updated_at
  BEFORE UPDATE ON public.integration_outbox_events
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.integration_outbox_events IS 'Transactional outbox queue for financial domain events and future external integrations.';

-- 4. Widen security_events_type_chk (preserving ALL existing live values!) ----
ALTER TABLE public.security_events
  DROP CONSTRAINT IF EXISTS security_events_type_chk;

ALTER TABLE public.security_events
  ADD CONSTRAINT security_events_type_chk CHECK (event_type IN (
    'login_failed',
    'login_succeeded',
    'suspicious_auth',
    'unauthorized_access',
    'permission_denied',
    'account_suspended',
    'account_reactivated',
    'org_suspended',
    'invitation_created',
    'invitation_revoked',
    'invitation_abuse',
    'role_assigned',
    'role_revoked',
    'role_modified',
    'override_changed',
    'privilege_escalation_attempt',
    'self_approval_attempt',
    'mfa_enrolled',
    'mfa_disabled',
    'mfa_challenge_failed',
    'password_changed',
    'password_reset',
    'admin_security_op',
    'qr_credential_revoked',
    'qr_credential_issued',
    'forged_qr_attempt',
    'access_override_used',
    'payment_tamper_attempt',
    'discount_threshold_exceeded',
    'medical_profile_viewed',
    'medical_profile_updated',
    'member_duplicate_overridden',
    'member_merged',
    'member_exported',
    'member_imported',
    'member_document_downloaded',
    'entitlement_adjusted',
    'entitlement_reversed',
    'guest_pass_invalid_attempt',
    'guest_pass_replay_attempt',
    'branch_access_overridden',
    'branch_access_recalculated',
    'cancellation_approved',
    'freeze_approved',
    'qr_replay_attempt',
    'qr_credential_regenerated',
    'unauthorized_device_attempt',
    'attendance_device_registered',
    'attendance_device_updated',
    'attendance_cancelled',
    'attendance_corrected',
    'attendance_auto_closed',
    -- New financial security event types
    'bank_transfer_sod_violation',
    'cash_shift_unauthorized_use',
    'cash_reconciliation_discrepancy',
    'cash_adjustment_created',
    'refund_policy_violation',
    'duplicate_transfer_reference',
    'invoice_voided',
    'financial_export'
  ));

COMMIT;
