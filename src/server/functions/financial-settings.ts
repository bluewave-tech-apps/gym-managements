import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent } from "@/server/lib/audit";
import { updateFinancialSettingsSchema } from "@/features/finance/schemas";

export const getFinancialSettingsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "financial_settings.view");
    const prisma = getPrisma();

    const [org, fs, ms] = await Promise.all([
      prisma.organizations.findUnique({ where: { id: orgId }, select: { currency_code: true, timezone: true } }),
      prisma.financial_settings.findUnique({ where: { organization_id: orgId } }),
      prisma.membership_settings.findUnique({ where: { organization_id: orgId } }),
    ]);
    if (!org) throw AppError.notFound("Organization");

    return {
      organizationId: orgId,
      defaultCurrencyCode: org.currency_code,
      organizationTimezone: org.timezone,
      // financial_settings
      refundsEnabled: fs?.refunds_enabled ?? true,
      allowRefundAfterActivation: fs?.allow_refund_after_activation ?? true,
      refundApprovalRequired: fs?.refund_approval_required ?? true,
      refundMinApprovalLevels: fs?.refund_min_approval_levels ?? 1,
      enforceRefundSod: fs?.enforce_refund_sod ?? true,
      maxRefundableAmount: fs?.max_refundable_amount ? Number(fs.max_refundable_amount) : null,
      refundAllowedDays: fs?.refund_allowed_days ?? null,
      allowCashRefund: fs?.allow_cash_refund ?? true,
      allowBankTransferRefund: fs?.allow_bank_transfer_refund ?? true,
      enforceTransferSod: fs?.enforce_transfer_sod ?? true,
      requireTransferProof: fs?.require_transfer_proof ?? true,
      duplicateTransferRefPolicy: (fs?.duplicate_transfer_ref_policy ?? "block") as "allow" | "warn" | "block",
      requireOpenShiftForCash: fs?.require_open_shift_for_cash ?? true,
      cashDifferenceApprovalThreshold: fs ? Number(fs.cash_difference_approval_threshold) : 0,
      requireReconciliationApprovalAlways: fs?.require_reconciliation_approval_always ?? false,
      enforceReconciliationSod: fs?.enforce_reconciliation_sod ?? true,
      numberingScope: (fs?.numbering_scope ?? "organization") as "organization" | "branch",
      numberingResetPeriod: (fs?.numbering_reset_period ?? "yearly") as "yearly" | "never",
      invoiceCodePrefix: fs?.invoice_code_prefix ?? "INV",
      receiptCodePrefix: fs?.receipt_code_prefix ?? "RCP",
      creditNoteCodePrefix: fs?.credit_note_code_prefix ?? "CN",
      cashShiftCodePrefix: fs?.cash_shift_code_prefix ?? "SHF",
      refundRequestCodePrefix: fs?.refund_request_code_prefix ?? "RFR",
      fiscalYearStartMonth: fs?.fiscal_year_start_month ?? 1,
      einvoiceEnabled: fs?.einvoice_enabled ?? false,
      einvoiceProvider: fs?.einvoice_provider ?? null,
      einvoiceEnvironment: (fs?.einvoice_environment ?? "sandbox") as "sandbox" | "production",
      taxRegistrationNumber: fs?.tax_registration_number ?? null,
      taxOfficeCode: fs?.tax_office_code ?? null,
      // shared membership_settings (single source of truth)
      defaultTaxRatePercent: ms ? Number(ms.default_tax_rate_percent) : 0,
      maxAutoDiscountPercent: ms ? Number(ms.max_auto_discount_percent) : 10,
      paymentCodePrefix: ms?.payment_code_prefix ?? "PAY",
      refundCodePrefix: ms?.refund_code_prefix ?? "REF",
      refundPolicyMode: (ms?.refund_policy_mode ?? "manual_override") as
        | "manual_override"
        | "full"
        | "prorated_by_days"
        | "no_refund",
    };
  });

export const updateFinancialSettingsFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => updateFinancialSettingsSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "financial_settings.update");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    await prisma.$transaction(async (tx) => {
      await tx.financial_settings.upsert({
        where: { organization_id: orgId },
        create: {
          organization_id: orgId,
          refunds_enabled: data.refundsEnabled,
          allow_refund_after_activation: data.allowRefundAfterActivation,
          refund_approval_required: data.refundApprovalRequired,
          refund_min_approval_levels: data.refundMinApprovalLevels,
          enforce_refund_sod: data.enforceRefundSod,
          max_refundable_amount: data.maxRefundableAmount !== null ? data.maxRefundableAmount.toFixed(2) : null,
          refund_allowed_days: data.refundAllowedDays,
          allow_cash_refund: data.allowCashRefund,
          allow_bank_transfer_refund: data.allowBankTransferRefund,
          enforce_transfer_sod: data.enforceTransferSod,
          require_transfer_proof: data.requireTransferProof,
          duplicate_transfer_ref_policy: data.duplicateTransferRefPolicy,
          require_open_shift_for_cash: data.requireOpenShiftForCash,
          cash_difference_approval_threshold: data.cashDifferenceApprovalThreshold.toFixed(2),
          require_reconciliation_approval_always: data.requireReconciliationApprovalAlways,
          enforce_reconciliation_sod: data.enforceReconciliationSod,
          numbering_scope: data.numberingScope,
          numbering_reset_period: data.numberingResetPeriod,
          invoice_code_prefix: data.invoiceCodePrefix,
          receipt_code_prefix: data.receiptCodePrefix,
          credit_note_code_prefix: data.creditNoteCodePrefix,
          cash_shift_code_prefix: data.cashShiftCodePrefix,
          refund_request_code_prefix: data.refundRequestCodePrefix,
          fiscal_year_start_month: data.fiscalYearStartMonth,
          einvoice_enabled: data.einvoiceEnabled,
          einvoice_provider: data.einvoiceProvider,
          einvoice_environment: data.einvoiceEnvironment,
          tax_registration_number: data.taxRegistrationNumber,
          tax_office_code: data.taxOfficeCode,
          updated_by: session.userId,
        },
        update: {
          refunds_enabled: data.refundsEnabled,
          allow_refund_after_activation: data.allowRefundAfterActivation,
          refund_approval_required: data.refundApprovalRequired,
          refund_min_approval_levels: data.refundMinApprovalLevels,
          enforce_refund_sod: data.enforceRefundSod,
          max_refundable_amount: data.maxRefundableAmount !== null ? data.maxRefundableAmount.toFixed(2) : null,
          refund_allowed_days: data.refundAllowedDays,
          allow_cash_refund: data.allowCashRefund,
          allow_bank_transfer_refund: data.allowBankTransferRefund,
          enforce_transfer_sod: data.enforceTransferSod,
          require_transfer_proof: data.requireTransferProof,
          duplicate_transfer_ref_policy: data.duplicateTransferRefPolicy,
          require_open_shift_for_cash: data.requireOpenShiftForCash,
          cash_difference_approval_threshold: data.cashDifferenceApprovalThreshold.toFixed(2),
          require_reconciliation_approval_always: data.requireReconciliationApprovalAlways,
          enforce_reconciliation_sod: data.enforceReconciliationSod,
          numbering_scope: data.numberingScope,
          numbering_reset_period: data.numberingResetPeriod,
          invoice_code_prefix: data.invoiceCodePrefix,
          receipt_code_prefix: data.receiptCodePrefix,
          credit_note_code_prefix: data.creditNoteCodePrefix,
          cash_shift_code_prefix: data.cashShiftCodePrefix,
          refund_request_code_prefix: data.refundRequestCodePrefix,
          fiscal_year_start_month: data.fiscalYearStartMonth,
          einvoice_enabled: data.einvoiceEnabled,
          einvoice_provider: data.einvoiceProvider,
          einvoice_environment: data.einvoiceEnvironment,
          tax_registration_number: data.taxRegistrationNumber,
          tax_office_code: data.taxOfficeCode,
          updated_by: session.userId,
        },
      });

      await tx.membership_settings.upsert({
        where: { organization_id: orgId },
        create: {
          organization_id: orgId,
          default_tax_rate_percent: data.defaultTaxRatePercent.toFixed(2),
          max_auto_discount_percent: data.maxAutoDiscountPercent.toFixed(2),
          payment_code_prefix: data.paymentCodePrefix,
          refund_code_prefix: data.refundCodePrefix,
          refund_policy_mode: data.refundPolicyMode,
          updated_by: session.userId,
        },
        update: {
          default_tax_rate_percent: data.defaultTaxRatePercent.toFixed(2),
          max_auto_discount_percent: data.maxAutoDiscountPercent.toFixed(2),
          payment_code_prefix: data.paymentCodePrefix,
          refund_code_prefix: data.refundCodePrefix,
          refund_policy_mode: data.refundPolicyMode,
          updated_by: session.userId,
        },
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "financial_settings.updated",
          entityType: "financial_settings",
          entityId: orgId,
          changes: [
            { fieldName: "refunds_enabled", newValue: data.refundsEnabled },
            { fieldName: "enforce_transfer_sod", newValue: data.enforceTransferSod },
            { fieldName: "enforce_refund_sod", newValue: data.enforceRefundSod },
            { fieldName: "duplicate_transfer_ref_policy", newValue: data.duplicateTransferRefPolicy },
            { fieldName: "cash_difference_approval_threshold", newValue: data.cashDifferenceApprovalThreshold },
            { fieldName: "numbering_scope", newValue: data.numberingScope },
          ],
          ...meta,
        },
        tx,
      );
    });

    return { saved: true };
  });
