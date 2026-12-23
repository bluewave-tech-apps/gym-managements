export type FinancePaymentStatus =
  | "pending"
  | "awaiting_verification"
  | "completed"
  | "failed"
  | "rejected"
  | "refunded"
  | "cancelled";

export type InvoiceStatus = "issued" | "partially_refunded" | "refunded" | "voided";

export type RefundRequestStatus =
  | "requested"
  | "pending_approval"
  | "approved"
  | "rejected"
  | "processed"
  | "cancelled";

export type CashShiftStatus = "open" | "pending_reconciliation" | "discrepancy_rejected" | "closed";

export const PAYMENT_TRANSITIONS: Record<FinancePaymentStatus, FinancePaymentStatus[]> = {
  pending: ["completed", "failed", "cancelled"],
  awaiting_verification: ["completed", "rejected", "cancelled"],
  completed: ["refunded"],
  failed: [],
  rejected: [],
  refunded: [],
  cancelled: [],
};

export const INVOICE_TRANSITIONS: Record<InvoiceStatus, InvoiceStatus[]> = {
  issued: ["partially_refunded", "refunded", "voided"],
  partially_refunded: ["partially_refunded", "refunded"],
  refunded: [],
  voided: [],
};

export const REFUND_REQUEST_TRANSITIONS: Record<RefundRequestStatus, RefundRequestStatus[]> = {
  requested: ["pending_approval", "approved", "cancelled"],
  pending_approval: ["approved", "rejected", "cancelled"],
  approved: ["processed", "cancelled"],
  rejected: [],
  processed: [],
  cancelled: [],
};

export const CASH_SHIFT_TRANSITIONS: Record<CashShiftStatus, CashShiftStatus[]> = {
  open: ["pending_reconciliation", "closed"],
  pending_reconciliation: ["closed", "discrepancy_rejected"],
  discrepancy_rejected: ["pending_reconciliation", "closed"],
  closed: [],
};

export function canTransition<S extends string>(
  table: Record<S, S[]>,
  from: S,
  to: S,
): boolean {
  return table[from].includes(to);
}

export function assertTransition<S extends string>(
  entity: string,
  table: Record<S, S[]>,
  from: S,
  to: S,
): void {
  if (!canTransition(table, from, to)) {
    throw new Error(`Invalid ${entity} status transition: '${from}' -> '${to}'.`);
  }
}

export function canIssueDocumentsForPayment(status: FinancePaymentStatus): boolean {
  return status === "completed";
}
