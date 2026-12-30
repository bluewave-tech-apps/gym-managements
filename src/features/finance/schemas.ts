import { z } from "zod";
import { paymentStatusEnum } from "@/features/payments/schemas";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const currencyCode = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/);
const codePrefix = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,8}$/);

export const paginationSchema = {
  organizationId: z.string().uuid().optional(),
  branchId: z.string().uuid().nullable().optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(25),
};

// Invoices & Receipts
export const listInvoicesSchema = z
  .object({
    ...paginationSchema,
    memberId: z.string().uuid().optional(),
    status: z.enum(["issued", "partially_refunded", "refunded", "voided"]).optional(),
    search: z.string().trim().max(120).optional(),
    dateFrom: isoDate.optional(),
    dateTo: isoDate.optional(),
  })
  .strict();

export const voidInvoiceSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    invoiceId: z.string().uuid(),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const listReceiptsSchema = z
  .object({
    ...paginationSchema,
    memberId: z.string().uuid().optional(),
    search: z.string().trim().max(120).optional(),
    dateFrom: isoDate.optional(),
    dateTo: isoDate.optional(),
  })
  .strict();

// Refund Requests
export const createRefundRequestSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    paymentId: z.string().uuid(),
    paymentMethodId: z.string().uuid().optional(),
    cashShiftId: z.string().uuid().optional().nullable(),
    amount: z.number().finite().positive(),
    reason: z.string().trim().min(3).max(500),
    notes: z.string().trim().max(500).optional().nullable(),
    referenceNumber: z.string().trim().max(120).optional().nullable(),
    idempotencyKey: z.string().trim().min(8).max(120),
  })
  .strict();

export const decideRefundRequestSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    refundRequestId: z.string().uuid(),
    decision: z.enum(["approve", "reject"]),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export const processRefundRequestSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    refundRequestId: z.string().uuid(),
    cashShiftId: z.string().uuid().optional().nullable(),
  })
  .strict();

export const listRefundRequestsSchema = z
  .object({
    ...paginationSchema,
    paymentId: z.string().uuid().optional(),
    status: z
      .enum(["requested", "pending_approval", "approved", "rejected", "processed", "cancelled"])
      .optional(),
    search: z.string().trim().max(120).optional(),
  })
  .strict();

// Cash Management
export const createCashRegisterSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid(),
    registerCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,32}$/),
    name: z.string().trim().min(2).max(100),
    description: z.string().trim().max(400).optional().nullable(),
  })
  .strict();

export const updateCashRegisterSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    registerId: z.string().uuid(),
    name: z.string().trim().min(2).max(100).optional(),
    description: z.string().trim().max(400).optional().nullable(),
  })
  .strict();

export const openCashShiftSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid(),
    registerId: z.string().uuid(),
    openingBalance: z.number().finite().min(0),
    currencyCode: currencyCode.optional(),
    notes: z.string().trim().max(400).optional().nullable(),
    idempotencyKey: z.string().trim().min(8).max(120),
  })
  .strict();

export const recordCashMovementSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    shiftId: z.string().uuid(),
    transactionType: z.enum(["deposit", "withdrawal", "adjustment"]),
    direction: z.enum(["in", "out"]),
    amount: z.number().finite().positive(),
    reason: z.string().trim().min(3).max(400),
    idempotencyKey: z.string().trim().min(8).max(120),
  })
  .strict();

export const closeCashShiftSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    shiftId: z.string().uuid(),
    actualClosingBalance: z.number().finite().min(0),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export const decideReconciliationSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    reconciliationId: z.string().uuid(),
    decision: z.enum(["approve", "reject"]),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export const listCashShiftsSchema = z
  .object({
    ...paginationSchema,
    registerId: z.string().uuid().optional(),
    status: z.enum(["open", "pending_reconciliation", "discrepancy_rejected", "closed"]).optional(),
    dateFrom: isoDate.optional(),
    dateTo: isoDate.optional(),
  })
  .strict();

// Discounts
export const createDiscountSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,32}$/).optional().nullable(),
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(500).optional().nullable(),
    discountType: z.enum(["fixed", "percentage"]),
    value: z.number().finite().positive(),
    currencyCode: currencyCode.optional().nullable(),
    minPurchaseAmount: z.number().finite().min(0).default(0),
    maxDiscountAmount: z.number().finite().positive().optional().nullable(),
    validFrom: z.string().datetime().optional().nullable(),
    validUntil: z.string().datetime().optional().nullable(),
    maxTotalUses: z.number().int().positive().optional().nullable(),
    maxUsesPerMember: z.number().int().positive().optional().nullable(),
    appliesToAllPlans: z.boolean().default(true),
    planIds: z.array(z.string().uuid()).default([]),
    appliesToAllBranches: z.boolean().default(true),
    branchIds: z.array(z.string().uuid()).default([]),
    requiresOverridePermission: z.boolean().default(false),
  })
  .strict();

export const updateDiscountSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    discountId: z.string().uuid(),
    name: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(500).optional().nullable(),
    minPurchaseAmount: z.number().finite().min(0).optional(),
    maxDiscountAmount: z.number().finite().positive().optional().nullable(),
    validFrom: z.string().datetime().optional().nullable(),
    validUntil: z.string().datetime().optional().nullable(),
    maxTotalUses: z.number().int().positive().optional().nullable(),
    maxUsesPerMember: z.number().int().positive().optional().nullable(),
    requiresOverridePermission: z.boolean().optional(),
    appliesToAllPlans: z.boolean().optional(),
    planIds: z.array(z.string().uuid()).optional(),
    appliesToAllBranches: z.boolean().optional(),
    branchIds: z.array(z.string().uuid()).optional(),
  })
  .strict();

export const previewDiscountSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    code: z.string().trim().min(1).max(40),
    planId: z.string().uuid(),
    branchId: z.string().uuid(),
    memberId: z.string().uuid(),
    baseAmount: z.number().finite().min(0),
    currencyCode: currencyCode,
  })
  .strict();

// Financial Settings (unified view editing financial_settings + shared membership_settings cols)
export const updateFinancialSettingsSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    // financial_settings
    refundsEnabled: z.boolean(),
    allowRefundAfterActivation: z.boolean(),
    refundApprovalRequired: z.boolean(),
    refundMinApprovalLevels: z.number().int().min(1).max(5),
    enforceRefundSod: z.boolean(),
    maxRefundableAmount: z.number().finite().min(0).nullable(),
    refundAllowedDays: z.number().int().min(0).max(3650).nullable(),
    allowCashRefund: z.boolean(),
    allowBankTransferRefund: z.boolean(),
    enforceTransferSod: z.boolean(),
    requireTransferProof: z.boolean(),
    duplicateTransferRefPolicy: z.enum(["allow", "warn", "block"]),
    requireOpenShiftForCash: z.boolean(),
    cashDifferenceApprovalThreshold: z.number().finite().min(0),
    requireReconciliationApprovalAlways: z.boolean(),
    enforceReconciliationSod: z.boolean(),
    numberingScope: z.enum(["organization", "branch"]),
    numberingResetPeriod: z.enum(["yearly", "never"]),
    invoiceCodePrefix: codePrefix,
    receiptCodePrefix: codePrefix,
    creditNoteCodePrefix: codePrefix,
    cashShiftCodePrefix: codePrefix,
    refundRequestCodePrefix: codePrefix,
    fiscalYearStartMonth: z.number().int().min(1).max(12),
    einvoiceEnabled: z.boolean(),
    einvoiceProvider: z.string().trim().regex(/^[a-z][a-z0-9_]{1,49}$/).nullable(),
    einvoiceEnvironment: z.enum(["sandbox", "production"]),
    taxRegistrationNumber: z.string().trim().max(60).nullable(),
    taxOfficeCode: z.string().trim().max(60).nullable(),
    // shared membership_settings cols (single source of truth)
    defaultTaxRatePercent: z.number().finite().min(0).max(100),
    maxAutoDiscountPercent: z.number().finite().min(0).max(100),
    paymentCodePrefix: codePrefix,
    refundCodePrefix: codePrefix,
    refundPolicyMode: z.enum(["manual_override", "full", "prorated_by_days", "no_refund"]),
  })
  .strict();

// Reports & Overview Filters
export const financialFilterSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().nullable().optional(),
    paymentMethodId: z.string().uuid().optional(),
    status: paymentStatusEnum.optional(),
    employeeUserId: z.string().uuid().optional(),
    currencyCode: currencyCode.optional(),
    dateFrom: isoDate.optional(),
    dateTo: isoDate.optional(),
  })
  .strict();

export const financialReportTypeEnum = z.enum([
  "daily_payments",
  "monthly_payments",
  "payment_methods",
  "branch_revenue",
  "employee_collections",
  "refunds",
  "cash_shift_performance",
  "cash_discrepancies",
  "discount_usage",
  "pending_bank_transfers",
]);

export const financialReportQuerySchema = financialFilterSchema
  .extend({
    reportType: financialReportTypeEnum,
  })
  .strict();

// Printable documents & sharing (WhatsApp / Email)
export const documentPaperSizeSchema = z.enum(["80mm", "a5", "a4"]);
export type DocumentPaperSize = z.infer<typeof documentPaperSizeSchema>;

export const documentLocaleSchema = z.enum(["en", "ar"]);
export type DocumentLocale = z.infer<typeof documentLocaleSchema>;

export const documentShareScopeSchema = z.enum(["invoice", "receipt", "both"]);
export type DocumentShareScope = z.infer<typeof documentShareScopeSchema>;

export const sendDocumentEmailSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    sourceType: z.enum(["invoice", "receipt"]),
    documentId: z.string().uuid(),
    scope: documentShareScopeSchema,
    toEmail: z.string().trim().email().max(320),
    locale: documentLocaleSchema,
    customNote: z.string().trim().max(500).optional(),
  })
  .strict();
export type SendDocumentEmailInput = z.infer<typeof sendDocumentEmailSchema>;
