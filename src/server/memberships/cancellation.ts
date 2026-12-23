/**
 * Pure cancellation state machine & configurable refund policy calculator.
 * Never invents refund rules — surfaces suggestions strictly bounded by refundable balance.
 */

import { diffDays, inclusiveDaysBetween } from "./dates";
import { fromMinorUnits, toMinorUnits } from "./pricing";

export type CancellationStatus =
  | "requested"
  | "under_review"
  | "rejected"
  | "approved"
  | "refund_pending"
  | "cancellation_pending"
  | "completed";

export type RefundPolicyMode = "manual_override" | "full" | "prorated_by_days" | "no_refund";

const ALLOWED_CANCELLATION_TRANSITIONS: Record<CancellationStatus, ReadonlySet<CancellationStatus>> = {
  requested: new Set(["under_review", "approved", "rejected"]),
  under_review: new Set(["approved", "rejected"]),
  rejected: new Set(),
  approved: new Set(["refund_pending", "cancellation_pending"]),
  refund_pending: new Set(["cancellation_pending"]),
  cancellation_pending: new Set(["completed"]),
  completed: new Set(),
};

export function canTransitionCancellationStatus(
  from: CancellationStatus,
  to: CancellationStatus,
): boolean {
  return ALLOWED_CANCELLATION_TRANSITIONS[from]?.has(to) ?? false;
}

export function suggestRefundAmount(params: {
  policyMode: RefundPolicyMode;
  refundableRemaining: number | string;
  startDate: string;
  endDate: string;
  effectiveDate: string;
}): { refundRequired: boolean; suggestedAmount: string | null } {
  const maxMinor = Math.max(0, toMinorUnits(params.refundableRemaining));

  if (params.policyMode === "no_refund" || maxMinor === 0) {
    return { refundRequired: false, suggestedAmount: "0.00" };
  }
  if (params.policyMode === "manual_override") {
    return { refundRequired: false, suggestedAmount: null };
  }
  if (params.policyMode === "full") {
    return { refundRequired: true, suggestedAmount: fromMinorUnits(maxMinor) };
  }

  // prorated_by_days (suggestion only — approver confirms exact amount)
  const totalDays = Math.max(1, inclusiveDaysBetween(params.startDate, params.endDate));
  if (params.effectiveDate <= params.startDate) {
    return { refundRequired: true, suggestedAmount: fromMinorUnits(maxMinor) };
  }
  if (params.effectiveDate > params.endDate) {
    return { refundRequired: false, suggestedAmount: "0.00" };
  }
  const remainingDays = Math.max(0, diffDays(params.endDate, params.effectiveDate) + 1);
  const proratedMinor = Math.min(maxMinor, Math.round((maxMinor * remainingDays) / totalDays));
  return {
    refundRequired: proratedMinor > 0,
    suggestedAmount: fromMinorUnits(proratedMinor),
  };
}

export function validateRefundAmountWithinCap(
  requestedAmount: number | string,
  refundableRemaining: number | string,
): { valid: boolean; reason?: string } {
  const reqMinor = toMinorUnits(requestedAmount);
  const maxMinor = Math.max(0, toMinorUnits(refundableRemaining));
  if (reqMinor < 0) {
    return { valid: false, reason: "Refund amount cannot be negative." };
  }
  if (reqMinor > maxMinor) {
    return {
      valid: false,
      reason: `Refund amount (${fromMinorUnits(reqMinor)}) exceeds refundable balance (${fromMinorUnits(maxMinor)}).`,
    };
  }
  return { valid: true };
}
