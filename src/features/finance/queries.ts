import { queryOptions } from "@tanstack/react-query";
import { financeKeys } from "@/lib/query-keys";
import {
  getCashShiftDetailsFn,
  getMyActiveShiftFn,
  listCashRegistersFn,
  listCashShiftsFn,
  listReconciliationsFn,
} from "@/server/functions/cash";
import { listDiscountsFn, listDiscountUsageFn } from "@/server/functions/discounts";
import { listFinancialIntegrationsFn } from "@/server/functions/financial-integrations";
import { getFinanceOverviewFn, getFinancialReportFn } from "@/server/functions/financial-reports";
import { getFinancialSettingsFn } from "@/server/functions/financial-settings";
import { getInvoiceDetailsFn, listInvoicesFn } from "@/server/functions/invoices";
import { getReceiptDetailsFn, listReceiptsFn } from "@/server/functions/receipts";
import { listRefundRequestsFn } from "@/server/functions/refunds";

export function financeOverviewQueryOptions(params: {
  branchId?: string | null;
  currencyCode?: string;
  dateFrom?: string;
  dateTo?: string;
} = {}) {
  return queryOptions({
    queryKey: financeKeys.overview(params),
    queryFn: () => getFinanceOverviewFn({ data: params }),
    staleTime: 15_000,
  });
}

export function invoicesListQueryOptions(params: {
  branchId?: string | null;
  status?: "issued" | "partially_refunded" | "refunded" | "voided";
  search?: string;
  page?: number;
  pageSize?: number;
} = {}) {
  return queryOptions({
    queryKey: financeKeys.invoices.list(params),
    queryFn: () => listInvoicesFn({ data: { page: 1, pageSize: 25, ...params } }),
    staleTime: 15_000,
  });
}

export function invoiceDetailsQueryOptions(invoiceId: string) {
  return queryOptions({
    queryKey: financeKeys.invoices.detail(invoiceId),
    queryFn: () => getInvoiceDetailsFn({ data: { invoiceId } }),
    enabled: Boolean(invoiceId),
  });
}

export function receiptsListQueryOptions(params: {
  branchId?: string | null;
  search?: string;
  page?: number;
  pageSize?: number;
} = {}) {
  return queryOptions({
    queryKey: financeKeys.receipts.list(params),
    queryFn: () => listReceiptsFn({ data: { page: 1, pageSize: 25, ...params } }),
    staleTime: 15_000,
  });
}

export function receiptDetailsQueryOptions(receiptId: string) {
  return queryOptions({
    queryKey: financeKeys.receipts.detail(receiptId),
    queryFn: () => getReceiptDetailsFn({ data: { receiptId } }),
    enabled: Boolean(receiptId),
  });
}

export function refundRequestsListQueryOptions(params: {
  branchId?: string | null;
  status?: "requested" | "pending_approval" | "approved" | "rejected" | "processed" | "cancelled";
  search?: string;
  page?: number;
  pageSize?: number;
} = {}) {
  return queryOptions({
    queryKey: financeKeys.refunds.list(params),
    queryFn: () => listRefundRequestsFn({ data: { page: 1, pageSize: 25, ...params } }),
    staleTime: 15_000,
  });
}

export function cashRegistersQueryOptions(branchId?: string | null) {
  return queryOptions({
    queryKey: financeKeys.cashRegisters.list({ branchId: branchId ?? null }),
    queryFn: () => listCashRegistersFn({ data: { branchId: branchId ?? null } }),
    staleTime: 15_000,
  });
}

export function myActiveShiftQueryOptions(branchId?: string | null) {
  return queryOptions({
    queryKey: financeKeys.cashShifts.active(branchId),
    queryFn: () => getMyActiveShiftFn({ data: { branchId: branchId ?? null } }),
    staleTime: 10_000,
  });
}

export function cashShiftsListQueryOptions(params: {
  branchId?: string | null;
  status?: "open" | "pending_reconciliation" | "discrepancy_rejected" | "closed";
  page?: number;
  pageSize?: number;
} = {}) {
  return queryOptions({
    queryKey: financeKeys.cashShifts.list(params),
    queryFn: () => listCashShiftsFn({ data: { page: 1, pageSize: 25, ...params } }),
    staleTime: 10_000,
  });
}

export function cashShiftDetailsQueryOptions(shiftId: string) {
  return queryOptions({
    queryKey: financeKeys.cashShifts.detail(shiftId),
    queryFn: () => getCashShiftDetailsFn({ data: { shiftId } }),
    enabled: Boolean(shiftId),
  });
}

export function reconciliationsQueryOptions(status?: "submitted" | "approved" | "rejected") {
  return queryOptions({
    queryKey: financeKeys.reconciliations.list({ status }),
    queryFn: () => listReconciliationsFn({ data: { status } }),
    staleTime: 10_000,
  });
}

export const discountsQueryOptions = queryOptions({
  queryKey: financeKeys.discounts.all(),
  queryFn: () => listDiscountsFn({ data: { includeInactive: true } }),
  staleTime: 30_000,
});

export function discountUsageQueryOptions(discountId: string) {
  return queryOptions({
    queryKey: financeKeys.discounts.usage(discountId),
    queryFn: () => listDiscountUsageFn({ data: { discountId } }),
    enabled: Boolean(discountId),
  });
}

export function financialSettingsQueryOptionsForOrg(orgId?: string | null) {
  return queryOptions({
    queryKey: financeKeys.settings(orgId),
    queryFn: () => getFinancialSettingsFn({ data: {} }),
    staleTime: 5 * 60_000,
    gcTime: 10 * 60_000,
  });
}

export const financialSettingsQueryOptions = financialSettingsQueryOptionsForOrg();

export function financialReportQueryOptions(params: {
  reportType:
    | "daily_payments"
    | "monthly_payments"
    | "payment_methods"
    | "branch_revenue"
    | "employee_collections"
    | "refunds"
    | "cash_shift_performance"
    | "cash_discrepancies"
    | "discount_usage"
    | "pending_bank_transfers";
  branchId?: string | null;
  dateFrom?: string;
  dateTo?: string;
}) {
  return queryOptions({
    queryKey: financeKeys.reports(params.reportType, params),
    queryFn: () => getFinancialReportFn({ data: params }),
    staleTime: 15_000,
  });
}

export const financialIntegrationsQueryOptions = queryOptions({
  queryKey: financeKeys.integrations(),
  queryFn: () => listFinancialIntegrationsFn({ data: {} }),
  staleTime: 20_000,
});
