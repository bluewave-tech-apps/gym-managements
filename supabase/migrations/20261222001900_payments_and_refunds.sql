-- =============================================================================
-- Migration 0019: Payment Methods, Full-Only Immutable Payments & Refunds
-- Rollback: DROP TABLE IF EXISTS public.payment_refunds, public.payments,
--   public.payment_methods CASCADE;
-- =============================================================================

BEGIN;

-- 1. Configurable payment methods per organization ----------------------------
CREATE TABLE public.payment_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  requires_verification boolean NOT NULL DEFAULT false,
  requires_reference boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT pm_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT pm_org_code_key UNIQUE (organization_id, code),
  CONSTRAINT pm_code_fmt_chk CHECK (code ~ '^[a-z][a-z0-9_]{1,39}$'),
  CONSTRAINT pm_name_len_chk CHECK (char_length(btrim(name)) BETWEEN 2 AND 80)
);

CREATE TRIGGER trg_payment_methods_updated_at
  BEFORE UPDATE ON public.payment_methods
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- 2. Payments (full payment only, immutable once completed) -------------------
CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  payment_number text NOT NULL,
  member_id uuid NOT NULL,
  subscription_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  payment_method_id uuid NOT NULL,
  amount numeric(12, 2) NOT NULL,
  currency_code char(3) NOT NULL DEFAULT 'EGP',
  status text NOT NULL DEFAULT 'pending',
  transaction_reference text,
  payment_date timestamptz NOT NULL DEFAULT now(),
  received_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  verified_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  failure_reason text,
  idempotency_key text NOT NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT pay_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT pay_org_number_key UNIQUE (organization_id, payment_number),
  CONSTRAINT pay_org_idempotency_key UNIQUE (organization_id, idempotency_key),
  CONSTRAINT pay_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT pay_sub_fk
    FOREIGN KEY (organization_id, subscription_id)
    REFERENCES public.membership_subscriptions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT pay_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT pay_method_fk
    FOREIGN KEY (organization_id, payment_method_id)
    REFERENCES public.payment_methods(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT pay_amount_chk CHECK (amount >= 0),
  CONSTRAINT pay_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT pay_status_chk CHECK (status IN ('pending', 'completed', 'failed', 'refunded', 'cancelled'))
);

CREATE UNIQUE INDEX uq_payments_one_completed_per_sub
  ON public.payments (subscription_id)
  WHERE status = 'completed';

CREATE INDEX idx_payments_org_branch_status
  ON public.payments (organization_id, branch_id, status, payment_date DESC);

CREATE INDEX idx_payments_org_member
  ON public.payments (organization_id, member_id, payment_date DESC);

CREATE INDEX idx_payments_org_sub
  ON public.payments (organization_id, subscription_id);

CREATE TRIGGER trg_payments_updated_at
  BEFORE UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- Full-payment-only enforcement trigger
CREATE OR REPLACE FUNCTION app_security.guard_payment_full_amount()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_final_price numeric(12, 2);
  v_currency char(3);
  v_member_id uuid;
BEGIN
  SELECT s.final_price, s.currency_code, s.member_id
  INTO v_final_price, v_currency, v_member_id
  FROM public.membership_subscriptions s
  WHERE s.organization_id = NEW.organization_id
    AND s.id = NEW.subscription_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subscription not found for payment'
      USING ERRCODE = '23503';
  END IF;

  IF NEW.member_id <> v_member_id THEN
    RAISE EXCEPTION 'Payment member does not match subscription member'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.currency_code <> v_currency THEN
    RAISE EXCEPTION 'Payment currency % does not match subscription currency %',
      NEW.currency_code, v_currency
      USING ERRCODE = '23514';
  END IF;

  IF NEW.amount <> v_final_price THEN
    RAISE EXCEPTION 'Full payment required: expected %, got %',
      v_final_price, NEW.amount
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_payment_full_amount() FROM PUBLIC;

CREATE TRIGGER trg_payments_full_amount
  BEFORE INSERT OR UPDATE OF amount, currency_code, subscription_id, member_id ON public.payments
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_payment_full_amount();

-- Completed / refunded payment immutability trigger
CREATE OR REPLACE FUNCTION app_security.guard_completed_payment_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_allow_refund text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('completed', 'refunded') THEN
      RAISE EXCEPTION 'Completed or refunded payments cannot be deleted'
        USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  -- TG_OP = 'UPDATE'
  IF OLD.status = 'refunded' THEN
    RAISE EXCEPTION 'Refunded payments are permanently immutable'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.status = 'completed' THEN
    v_allow_refund := current_setting('app.allow_refund_transition', true);
    IF v_allow_refund = 'true'
       AND NEW.status = 'refunded'
       AND NEW.amount = OLD.amount
       AND NEW.currency_code = OLD.currency_code
       AND NEW.subscription_id = OLD.subscription_id
       AND NEW.member_id = OLD.member_id
       AND NEW.branch_id = OLD.branch_id
       AND NEW.payment_method_id = OLD.payment_method_id
       AND NEW.payment_number = OLD.payment_number
       AND NEW.idempotency_key = OLD.idempotency_key
       AND NEW.received_by = OLD.received_by
       AND NEW.verified_by IS NOT DISTINCT FROM OLD.verified_by
       AND NEW.verified_at IS NOT DISTINCT FROM OLD.verified_at THEN
      RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Completed payments are immutable; use payment_refunds for reversals'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_completed_payment_immutable() FROM PUBLIC;

CREATE TRIGGER trg_payments_immutable
  BEFORE UPDATE OR DELETE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_completed_payment_immutable();

COMMENT ON TABLE public.payments IS 'Full-amount subscription payments. Completed and refunded rows are DB-immutable; reversals use payment_refunds.';

-- 3. Append-only Payment Refunds ----------------------------------------------
CREATE TABLE public.payment_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  refund_number text NOT NULL,
  payment_id uuid NOT NULL,
  subscription_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  amount numeric(12, 2) NOT NULL,
  currency_code char(3) NOT NULL DEFAULT 'EGP',
  reason text NOT NULL,
  reference_number text,
  approval_request_id uuid REFERENCES public.approval_requests(id) ON DELETE SET NULL,
  processed_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  processed_at timestamptz NOT NULL DEFAULT now(),
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT pr_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT pr_org_number_key UNIQUE (organization_id, refund_number),
  CONSTRAINT pr_payment_fk
    FOREIGN KEY (organization_id, payment_id)
    REFERENCES public.payments(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT pr_sub_fk
    FOREIGN KEY (organization_id, subscription_id)
    REFERENCES public.membership_subscriptions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT pr_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT pr_amount_chk CHECK (amount > 0),
  CONSTRAINT pr_currency_chk CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT pr_reason_chk CHECK (char_length(btrim(reason)) >= 3)
);

CREATE UNIQUE INDEX uq_payment_refunds_idempotency
  ON public.payment_refunds (organization_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX idx_payment_refunds_org_payment
  ON public.payment_refunds (organization_id, payment_id);

CREATE OR REPLACE FUNCTION app_security.guard_refund_amount()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_pay_amount numeric(12, 2);
  v_pay_status text;
  v_pay_currency char(3);
  v_pay_sub uuid;
  v_refunded numeric(12, 2);
BEGIN
  SELECT p.amount, p.status, p.currency_code, p.subscription_id
  INTO v_pay_amount, v_pay_status, v_pay_currency, v_pay_sub
  FROM public.payments p
  WHERE p.organization_id = NEW.organization_id
    AND p.id = NEW.payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found for refund' USING ERRCODE = '23503';
  END IF;

  IF v_pay_status <> 'completed' THEN
    RAISE EXCEPTION 'Only completed payments can be refunded (current: %)', v_pay_status
      USING ERRCODE = '23514';
  END IF;

  IF NEW.subscription_id <> v_pay_sub OR NEW.currency_code <> v_pay_currency THEN
    RAISE EXCEPTION 'Refund subscription/currency must match original payment'
      USING ERRCODE = '23514';
  END IF;

  SELECT COALESCE(SUM(r.amount), 0) INTO v_refunded
  FROM public.payment_refunds r
  WHERE r.payment_id = NEW.payment_id;

  IF v_refunded + NEW.amount > v_pay_amount THEN
    RAISE EXCEPTION 'Refund total (%) exceeds payment amount (%)',
      v_refunded + NEW.amount, v_pay_amount
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_refund_amount() FROM PUBLIC;

CREATE TRIGGER trg_payment_refunds_amount_guard
  BEFORE INSERT ON public.payment_refunds
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_refund_amount();

CREATE TRIGGER trg_payment_refunds_immutable
  BEFORE UPDATE OR DELETE ON public.payment_refunds
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

COMMIT;
