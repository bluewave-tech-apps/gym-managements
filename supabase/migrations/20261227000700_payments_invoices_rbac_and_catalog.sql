-- =============================================================================
-- Migration 20261227000700: Payments & Invoices RBAC Modules, Permissions,
--   Screens, Role Grants, Approval Policies & Notification Definitions
-- Safe to re-run (ON CONFLICT DO NOTHING). Preserves existing payments.* keys.
-- =============================================================================

BEGIN;

-- 1. Modules ------------------------------------------------------------------
INSERT INTO public.app_modules (code, name, description, sort_order) VALUES
  ('invoices', 'Invoices & Receipts', 'Official invoices, payment receipts, and credit notes', 46),
  ('refunds', 'Refunds', 'Refund requests, approvals, and reversal execution', 46),
  ('cash_management', 'Cash Management', 'Cash registers, shifts, movements, and reconciliations', 46),
  ('discounts', 'Discounts', 'Authorized promo codes and discount rules', 46),
  ('financial_settings', 'Financial Settings', 'Financial policies, reports, and e-invoice integrations', 47)
ON CONFLICT (code) DO NOTHING;

-- 2. Granular Permissions (additive; keeps existing payments.{view,create,verify,refund})
INSERT INTO public.permissions (module_id, code, action, description, is_sensitive)
SELECT m.id, v.code, v.action, v.description, v.is_sensitive
FROM (VALUES
  -- Payments (extensions)
  ('payments', 'payments.view_details', 'view_details', 'View full payment details and transfer proofs', false),
  ('payments', 'payments.verify_bank_transfer', 'verify_bank_transfer', 'Verify and confirm pending bank transfers', true),
  ('payments', 'payments.reject_bank_transfer', 'reject_bank_transfer', 'Reject pending bank transfers with reason', true),
  ('payments', 'payments.cancel', 'cancel', 'Cancel pending unconfirmed payments', true),
  ('payments', 'payments.print_receipt', 'print_receipt', 'Print or download payment receipts', false),
  ('payments', 'payments.export', 'export', 'Export authorized payment records', true),

  -- Invoices & Receipts
  ('invoices', 'invoices.view', 'view', 'View issued invoices list', false),
  ('invoices', 'invoices.view_details', 'view_details', 'View invoice details and snapshots', false),
  ('invoices', 'invoices.create', 'create', 'Generate invoices via controlled payment workflows', true),
  ('invoices', 'invoices.print', 'print', 'Print official invoices', false),
  ('invoices', 'invoices.download', 'download', 'Download invoice copies', false),
  ('invoices', 'invoices.void', 'void', 'Void an issued invoice and issue credit note', true),
  ('invoices', 'invoices.export', 'export', 'Export authorized invoices', true),
  ('invoices', 'receipts.view', 'view', 'View payment receipts list', false),
  ('invoices', 'receipts.view_details', 'view_details', 'View payment receipt details', false),
  ('invoices', 'receipts.print', 'print', 'Print payment receipts', false),
  ('invoices', 'receipts.download', 'download', 'Download payment receipts', false),

  -- Refunds
  ('refunds', 'refunds.view', 'view', 'View refund requests and history', false),
  ('refunds', 'refunds.create', 'create', 'Submit refund requests', true),
  ('refunds', 'refunds.approve', 'approve', 'Approve refund requests (maker-checker)', true),
  ('refunds', 'refunds.reject', 'reject', 'Reject refund requests', true),
  ('refunds', 'refunds.process', 'process', 'Execute approved refunds and issue credit notes', true),
  ('refunds', 'refunds.export', 'export', 'Export refund reports', true),

  -- Cash Registers, Shifts & Transactions
  ('cash_management', 'cash_registers.view', 'view', 'View cash registers', false),
  ('cash_management', 'cash_registers.create', 'create', 'Create cash registers', true),
  ('cash_management', 'cash_registers.update', 'update', 'Update cash registers', true),
  ('cash_management', 'cash_registers.deactivate', 'deactivate', 'Deactivate cash registers', true),
  ('cash_management', 'cash_shifts.view', 'view', 'View cash shifts', false),
  ('cash_management', 'cash_shifts.open', 'open', 'Open cash register shifts', false),
  ('cash_management', 'cash_shifts.close', 'close', 'Close own cash register shift', false),
  ('cash_management', 'cash_shifts.view_details', 'view_details', 'View shift details and movements', false),
  ('cash_management', 'cash_shifts.submit_reconciliation', 'submit_reconciliation', 'Submit cash shift reconciliation', false),
  ('cash_management', 'cash_shifts.approve_reconciliation', 'approve_reconciliation', 'Approve cash shift reconciliation', true),
  ('cash_management', 'cash_shifts.reject_reconciliation', 'reject_reconciliation', 'Reject cash shift reconciliation', true),
  ('cash_management', 'cash_shifts.approve_difference', 'approve_difference', 'Approve cash drawer discrepancies', true),
  ('cash_management', 'cash_transactions.view', 'view', 'View cash drawer movement ledger', false),
  ('cash_management', 'cash_transactions.create_adjustment', 'create_adjustment', 'Create manual cash adjustments/withdrawals/deposits', true),
  ('cash_management', 'cash_transactions.approve_adjustment', 'approve_adjustment', 'Approve manual cash adjustments', true),

  -- Discounts
  ('discounts', 'discounts.view', 'view', 'View discount rules and usage history', false),
  ('discounts', 'discounts.create', 'create', 'Create discount rules and promo codes', true),
  ('discounts', 'discounts.update', 'update', 'Update discount rules', true),
  ('discounts', 'discounts.deactivate', 'deactivate', 'Deactivate discount rules', true),
  ('discounts', 'discounts.apply', 'apply', 'Apply authorized discounts at checkout', false),
  ('discounts', 'discounts.override_limit', 'override_limit', 'Override discount limits above threshold', true),

  -- Financial Settings, Reports & Integrations
  ('financial_settings', 'financial_settings.view', 'view', 'View financial module policies', false),
  ('financial_settings', 'financial_settings.update', 'update', 'Update financial module policies', true),
  ('financial_settings', 'financial_reports.view', 'view', 'View financial reports and overview KPIs', false),
  ('financial_settings', 'financial_reports.export', 'export', 'Export financial reports', true),
  ('financial_settings', 'financial_integrations.view', 'view', 'View external e-invoice integration status', false),
  ('financial_settings', 'financial_integrations.manage', 'manage', 'Manage external e-invoice integration settings', true),
  ('financial_settings', 'financial_integrations.retry', 'retry', 'Retry failed e-invoice integration submissions', true)
) AS v(module_code, code, action, description, is_sensitive)
JOIN public.app_modules m ON m.code = v.module_code
ON CONFLICT (code) DO NOTHING;

-- 3. Registered Screens -------------------------------------------------------
INSERT INTO public.app_screens (module_id, code, name, route, required_permission_code, sort_order)
SELECT m.id, v.code, v.name, v.route, v.perm_code, v.sort_order
FROM (VALUES
  ('payments', 'SCR-PAY-00', 'Finance Overview', '/payments/overview', 'financial_reports.view', 48),
  ('payments', 'SCR-PAY-03', 'Create Payment', '/payments/new', 'payments.create', 50),
  ('payments', 'SCR-PAY-04', 'Transfer Verification', '/payments/verifications', 'payments.verify_bank_transfer', 51),
  ('invoices', 'SCR-INV-01', 'Invoices', '/invoices', 'invoices.view', 52),
  ('invoices', 'SCR-INV-02', 'Invoice Details', '/invoices/$invoiceId', 'invoices.view_details', 53),
  ('invoices', 'SCR-RCP-01', 'Payment Receipts', '/receipts', 'receipts.view', 54),
  ('invoices', 'SCR-RCP-02', 'Receipt Details', '/receipts/$receiptId', 'receipts.view_details', 55),
  ('refunds', 'SCR-REF-01', 'Refunds', '/refunds', 'refunds.view', 56),
  ('refunds', 'SCR-REF-02', 'Refund Approvals', '/refunds/approvals', 'refunds.approve', 57),
  ('cash_management', 'SCR-CSH-01', 'Cash Registers', '/cash/registers', 'cash_registers.view', 58),
  ('cash_management', 'SCR-CSH-02', 'Cash Shifts', '/cash/shifts', 'cash_shifts.view', 59),
  ('cash_management', 'SCR-CSH-03', 'Shift Details', '/cash/shifts/$shiftId', 'cash_shifts.view_details', 60),
  ('cash_management', 'SCR-CSH-04', 'Cash Reconciliation', '/cash/reconciliation', 'cash_shifts.approve_reconciliation', 61),
  ('discounts', 'SCR-DSC-01', 'Discounts', '/discounts', 'discounts.view', 62),
  ('financial_settings', 'SCR-FIN-01', 'Financial Reports', '/reports/financial', 'financial_reports.view', 63),
  ('financial_settings', 'SCR-FIN-02', 'Financial Settings', '/settings/financial', 'financial_settings.view', 64),
  ('financial_settings', 'SCR-FIN-03', 'E-Invoice Integrations', '/settings/financial-integrations', 'financial_integrations.view', 65)
) AS v(module_code, code, name, route, perm_code, sort_order)
JOIN public.app_modules m ON m.code = v.module_code
ON CONFLICT (code) DO NOTHING;

-- 4. Least-privilege Role Grants ----------------------------------------------
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.code = 'org_owner' AND r.is_system = true AND r.organization_id IS NULL AND p.is_active = true
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.code = 'org_admin' AND r.is_system = true AND r.organization_id IS NULL AND p.is_active = true
  AND p.code <> 'security.manage'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM (VALUES
  -- Accountant
  ('accountant', 'payments.view_details'),
  ('accountant', 'payments.verify_bank_transfer'),
  ('accountant', 'payments.reject_bank_transfer'),
  ('accountant', 'payments.print_receipt'),
  ('accountant', 'payments.export'),
  ('accountant', 'invoices.view'),
  ('accountant', 'invoices.view_details'),
  ('accountant', 'invoices.print'),
  ('accountant', 'invoices.download'),
  ('accountant', 'invoices.void'),
  ('accountant', 'invoices.export'),
  ('accountant', 'receipts.view'),
  ('accountant', 'receipts.view_details'),
  ('accountant', 'receipts.print'),
  ('accountant', 'receipts.download'),
  ('accountant', 'refunds.view'),
  ('accountant', 'refunds.create'),
  ('accountant', 'refunds.approve'),
  ('accountant', 'refunds.reject'),
  ('accountant', 'refunds.process'),
  ('accountant', 'refunds.export'),
  ('accountant', 'cash_registers.view'),
  ('accountant', 'cash_shifts.view'),
  ('accountant', 'cash_shifts.view_details'),
  ('accountant', 'cash_shifts.approve_reconciliation'),
  ('accountant', 'cash_shifts.reject_reconciliation'),
  ('accountant', 'cash_shifts.approve_difference'),
  ('accountant', 'cash_transactions.view'),
  ('accountant', 'cash_transactions.approve_adjustment'),
  ('accountant', 'discounts.view'),
  ('accountant', 'financial_settings.view'),
  ('accountant', 'financial_reports.view'),
  ('accountant', 'financial_reports.export'),
  ('accountant', 'financial_integrations.view'),
  ('accountant', 'financial_integrations.retry'),

  -- Branch Manager
  ('branch_manager', 'payments.view_details'),
  ('branch_manager', 'payments.verify_bank_transfer'),
  ('branch_manager', 'payments.reject_bank_transfer'),
  ('branch_manager', 'payments.cancel'),
  ('branch_manager', 'payments.print_receipt'),
  ('branch_manager', 'payments.export'),
  ('branch_manager', 'invoices.view'),
  ('branch_manager', 'invoices.view_details'),
  ('branch_manager', 'invoices.print'),
  ('branch_manager', 'invoices.download'),
  ('branch_manager', 'invoices.export'),
  ('branch_manager', 'receipts.view'),
  ('branch_manager', 'receipts.view_details'),
  ('branch_manager', 'receipts.print'),
  ('branch_manager', 'receipts.download'),
  ('branch_manager', 'refunds.view'),
  ('branch_manager', 'refunds.create'),
  ('branch_manager', 'refunds.approve'),
  ('branch_manager', 'refunds.reject'),
  ('branch_manager', 'refunds.process'),
  ('branch_manager', 'cash_registers.view'),
  ('branch_manager', 'cash_registers.create'),
  ('branch_manager', 'cash_registers.update'),
  ('branch_manager', 'cash_registers.deactivate'),
  ('branch_manager', 'cash_shifts.view'),
  ('branch_manager', 'cash_shifts.open'),
  ('branch_manager', 'cash_shifts.close'),
  ('branch_manager', 'cash_shifts.view_details'),
  ('branch_manager', 'cash_shifts.submit_reconciliation'),
  ('branch_manager', 'cash_shifts.approve_reconciliation'),
  ('branch_manager', 'cash_shifts.reject_reconciliation'),
  ('branch_manager', 'cash_shifts.approve_difference'),
  ('branch_manager', 'cash_transactions.view'),
  ('branch_manager', 'cash_transactions.create_adjustment'),
  ('branch_manager', 'cash_transactions.approve_adjustment'),
  ('branch_manager', 'discounts.view'),
  ('branch_manager', 'discounts.create'),
  ('branch_manager', 'discounts.update'),
  ('branch_manager', 'discounts.apply'),
  ('branch_manager', 'discounts.override_limit'),
  ('branch_manager', 'financial_reports.view'),
  ('branch_manager', 'financial_reports.export'),

  -- Receptionist
  ('receptionist', 'payments.view_details'),
  ('receptionist', 'payments.print_receipt'),
  ('receptionist', 'invoices.view'),
  ('receptionist', 'invoices.view_details'),
  ('receptionist', 'invoices.print'),
  ('receptionist', 'receipts.view'),
  ('receptionist', 'receipts.view_details'),
  ('receptionist', 'receipts.print'),
  ('receptionist', 'refunds.view'),
  ('receptionist', 'refunds.create'),
  ('receptionist', 'cash_registers.view'),
  ('receptionist', 'cash_shifts.view'),
  ('receptionist', 'cash_shifts.open'),
  ('receptionist', 'cash_shifts.close'),
  ('receptionist', 'cash_shifts.view_details'),
  ('receptionist', 'cash_shifts.submit_reconciliation'),
  ('receptionist', 'cash_transactions.view'),
  ('receptionist', 'cash_transactions.create_adjustment'),
  ('receptionist', 'discounts.view'),
  ('receptionist', 'discounts.apply'),

  -- Auditor (read-only)
  ('auditor', 'payments.view_details'),
  ('auditor', 'invoices.view'),
  ('auditor', 'invoices.view_details'),
  ('auditor', 'receipts.view'),
  ('auditor', 'receipts.view_details'),
  ('auditor', 'refunds.view'),
  ('auditor', 'cash_registers.view'),
  ('auditor', 'cash_shifts.view'),
  ('auditor', 'cash_shifts.view_details'),
  ('auditor', 'cash_transactions.view'),
  ('auditor', 'discounts.view'),
  ('auditor', 'financial_settings.view'),
  ('auditor', 'financial_reports.view'),
  ('auditor', 'financial_integrations.view')
) AS grant_map(role_code, perm_code)
JOIN public.roles r ON r.code = grant_map.role_code AND r.is_system = true AND r.organization_id IS NULL
JOIN public.permissions p ON p.code = grant_map.perm_code
ON CONFLICT DO NOTHING;

-- 5. Notification Definitions -------------------------------------------------
INSERT INTO public.notification_definitions (code, name, channel, subject_template, body_template) VALUES
  ('payment.transfer_awaiting_verification', 'Bank Transfer Awaiting Verification', 'in_app', 'Transfer Pending Verification', 'Bank transfer {{payment_number}} ({{amount}} {{currency_code}}, ref {{transaction_reference}}) awaits verification.'),
  ('payment.transfer_rejected', 'Bank Transfer Rejected', 'in_app', 'Transfer Rejected', 'Bank transfer {{payment_number}} was rejected: {{reason}}.'),
  ('refund.requested', 'Refund Requested', 'in_app', 'Refund Request Submitted', 'Refund request {{request_number}} for {{amount}} {{currency_code}} requires review.'),
  ('refund.approved', 'Refund Approved', 'in_app', 'Refund Approved', 'Refund request {{request_number}} has been approved and is ready for execution.'),
  ('refund.rejected', 'Refund Rejected', 'in_app', 'Refund Rejected', 'Refund request {{request_number}} was rejected: {{reason}}.'),
  ('cash_shift.opened', 'Cash Shift Opened', 'in_app', 'Shift Opened', 'Cash shift {{shift_number}} opened with {{opening_balance}} {{currency_code}}.'),
  ('cash_shift.closed', 'Cash Shift Closed', 'in_app', 'Shift Closed', 'Cash shift {{shift_number}} closed (difference: {{difference_amount}}).'),
  ('cash_shift.discrepancy_detected', 'Cash Discrepancy Detected', 'in_app', 'Cash Discrepancy Alert', 'Cash shift {{shift_number}} has a variance of {{difference_amount}} {{currency_code}}.'),
  ('cash_reconciliation.awaiting_approval', 'Reconciliation Awaiting Approval', 'in_app', 'Reconciliation Pending Review', 'Cash shift {{shift_number}} reconciliation requires manager approval.'),
  ('cash_reconciliation.approved', 'Reconciliation Approved', 'in_app', 'Reconciliation Approved', 'Cash shift {{shift_number}} reconciliation was approved.'),
  ('cash_reconciliation.rejected', 'Reconciliation Rejected', 'in_app', 'Reconciliation Rejected', 'Cash shift {{shift_number}} reconciliation was rejected: {{notes}}.'),
  ('financial_integration.failed', 'Financial Integration Failed', 'in_app', 'E-Invoice Submission Failed', 'External invoice submission {{document_number}} failed: {{error}}.')
ON CONFLICT (code) DO NOTHING;

-- 6. Default Approval Policies for existing orgs ------------------------------
INSERT INTO public.approval_policies (organization_id, action_code, required_permission_id, approval_levels, is_active)
SELECT o.id, v.action_code, p.id, v.levels, true
FROM public.organizations o
CROSS JOIN (VALUES
  ('refunds.approve', 'refunds.approve', 1),
  ('cash_reconciliation.approve', 'cash_shifts.approve_reconciliation', 1),
  ('cash_adjustment.approve', 'cash_transactions.approve_adjustment', 1),
  ('discounts.override', 'discounts.override_limit', 1)
) AS v(action_code, perm_code, levels)
JOIN public.permissions p ON p.code = v.perm_code
ON CONFLICT (organization_id, action_code) DO NOTHING;

COMMIT;
