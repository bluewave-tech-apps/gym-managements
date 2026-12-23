-- =============================================================================
-- Migration 20261227000800: RLS Policies, SELECT-Only Grants & payment-proofs
--   Private Storage Bucket
-- Zero direct INSERT/UPDATE/DELETE grants for authenticated users.
-- =============================================================================

BEGIN;

-- 1. Grants: SELECT-only for authenticated, ALL for service_role/postgres -----
REVOKE ALL ON
  public.financial_settings,
  public.document_number_sequences,
  public.cash_registers,
  public.cash_shifts,
  public.cash_shift_transactions,
  public.cash_reconciliations,
  public.discounts,
  public.discount_plans,
  public.discount_branches,
  public.applied_discounts,
  public.invoices,
  public.invoice_items,
  public.payment_receipts,
  public.refund_requests,
  public.credit_notes,
  public.financial_transactions,
  public.external_invoice_integrations,
  public.integration_outbox_events
FROM anon, authenticated;

GRANT SELECT ON
  public.financial_settings,
  public.document_number_sequences,
  public.cash_registers,
  public.cash_shifts,
  public.cash_shift_transactions,
  public.cash_reconciliations,
  public.discounts,
  public.discount_plans,
  public.discount_branches,
  public.applied_discounts,
  public.invoices,
  public.invoice_items,
  public.payment_receipts,
  public.refund_requests,
  public.credit_notes,
  public.financial_transactions,
  public.external_invoice_integrations,
  public.integration_outbox_events
TO authenticated;

GRANT ALL ON
  public.financial_settings,
  public.document_number_sequences,
  public.cash_registers,
  public.cash_shifts,
  public.cash_shift_transactions,
  public.cash_reconciliations,
  public.discounts,
  public.discount_plans,
  public.discount_branches,
  public.applied_discounts,
  public.invoices,
  public.invoice_items,
  public.payment_receipts,
  public.refund_requests,
  public.credit_notes,
  public.financial_transactions,
  public.external_invoice_integrations,
  public.integration_outbox_events
TO service_role, postgres;

-- 2. Enable RLS + Tenant/Branch Policies --------------------------------------
ALTER TABLE public.financial_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY fs_select ON public.financial_settings FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'financial_settings.view', NULL)
    OR app_security.has_permission(organization_id, 'settings.view', NULL)
  );

ALTER TABLE public.document_number_sequences ENABLE ROW LEVEL SECURITY;
CREATE POLICY dns_select ON public.document_number_sequences FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'financial_settings.view', NULL)
  );

ALTER TABLE public.cash_registers ENABLE ROW LEVEL SECURITY;
CREATE POLICY cr_select ON public.cash_registers FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'cash_registers.view', NULL)
    OR app_security.has_permission(organization_id, 'cash_registers.view', branch_id)
  );

ALTER TABLE public.cash_shifts ENABLE ROW LEVEL SECURITY;
CREATE POLICY cs_select ON public.cash_shifts FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'cash_shifts.view', NULL)
    OR app_security.has_permission(organization_id, 'cash_shifts.view', branch_id)
  );

ALTER TABLE public.cash_shift_transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY cst_select ON public.cash_shift_transactions FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'cash_transactions.view', NULL)
    OR app_security.has_permission(organization_id, 'cash_transactions.view', branch_id)
  );

ALTER TABLE public.cash_reconciliations ENABLE ROW LEVEL SECURITY;
CREATE POLICY cre_select ON public.cash_reconciliations FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'cash_shifts.view', NULL)
    OR app_security.has_permission(organization_id, 'cash_shifts.view', branch_id)
    OR app_security.has_permission(organization_id, 'cash_shifts.approve_reconciliation', NULL)
    OR app_security.has_permission(organization_id, 'cash_shifts.approve_reconciliation', branch_id)
  );

ALTER TABLE public.discounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY disc_select ON public.discounts FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'discounts.view')
    OR app_security.has_permission_any_scope(organization_id, 'discounts.apply')
  );

ALTER TABLE public.discount_plans ENABLE ROW LEVEL SECURITY;
CREATE POLICY dp_select ON public.discount_plans FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'discounts.view')
    OR app_security.has_permission_any_scope(organization_id, 'discounts.apply')
  );

ALTER TABLE public.discount_branches ENABLE ROW LEVEL SECURITY;
CREATE POLICY db_select ON public.discount_branches FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'discounts.view')
    OR app_security.has_permission_any_scope(organization_id, 'discounts.apply')
  );

ALTER TABLE public.applied_discounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY ad_select ON public.applied_discounts FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'discounts.view', NULL)
    OR app_security.has_permission(organization_id, 'discounts.view', branch_id)
  );

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
CREATE POLICY inv_select ON public.invoices FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'invoices.view', NULL)
    OR app_security.has_permission(organization_id, 'invoices.view', branch_id)
    OR EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.organization_id = invoices.organization_id
        AND m.id = invoices.member_id
        AND m.user_id = auth.uid()
    )
  );

ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY ii_select ON public.invoice_items FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.invoices i
      WHERE i.organization_id = invoice_items.organization_id
        AND i.id = invoice_items.invoice_id
        AND (
          app_security.has_permission(i.organization_id, 'invoices.view', NULL)
          OR app_security.has_permission(i.organization_id, 'invoices.view', i.branch_id)
          OR EXISTS (
            SELECT 1 FROM public.members m
            WHERE m.organization_id = i.organization_id
              AND m.id = i.member_id
              AND m.user_id = auth.uid()
          )
        )
    )
  );

ALTER TABLE public.payment_receipts ENABLE ROW LEVEL SECURITY;
CREATE POLICY rcp_select ON public.payment_receipts FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'receipts.view', NULL)
    OR app_security.has_permission(organization_id, 'receipts.view', branch_id)
    OR EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.organization_id = payment_receipts.organization_id
        AND m.id = payment_receipts.member_id
        AND m.user_id = auth.uid()
    )
  );

ALTER TABLE public.refund_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY rfr_select ON public.refund_requests FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'refunds.view', NULL)
    OR app_security.has_permission(organization_id, 'refunds.view', branch_id)
  );

ALTER TABLE public.credit_notes ENABLE ROW LEVEL SECURITY;
CREATE POLICY cn_select ON public.credit_notes FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'invoices.view', NULL)
    OR app_security.has_permission(organization_id, 'invoices.view', branch_id)
    OR app_security.has_permission(organization_id, 'refunds.view', NULL)
    OR app_security.has_permission(organization_id, 'refunds.view', branch_id)
    OR EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.organization_id = credit_notes.organization_id
        AND m.id = credit_notes.member_id
        AND m.user_id = auth.uid()
    )
  );

ALTER TABLE public.financial_transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY ft_select ON public.financial_transactions FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'financial_reports.view', NULL)
    OR app_security.has_permission(organization_id, 'financial_reports.view', branch_id)
  );

ALTER TABLE public.external_invoice_integrations ENABLE ROW LEVEL SECURITY;
CREATE POLICY eii_select ON public.external_invoice_integrations FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'financial_integrations.view', NULL)
    OR app_security.has_permission(organization_id, 'financial_integrations.view', branch_id)
  );

ALTER TABLE public.integration_outbox_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY ioe_select ON public.integration_outbox_events FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'financial_integrations.view', NULL)
    OR app_security.has_permission(organization_id, 'financial_integrations.view', branch_id)
  );

-- 3. Private Storage Bucket for Bank Transfer Proofs --------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'payment-proofs',
  'payment-proofs',
  false,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

COMMIT;
