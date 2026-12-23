/**
 * Centralized subscription state machine & transition validator.
 * Mirrors the state diagram in `specs/001-membership-lifecycle/data-model.md`.
 */

export type SubscriptionStatus =
  | "draft"
  | "pending_approval"
  | "pending_payment"
  | "scheduled"
  | "active"
  | "frozen"
  | "expired"
  | "cancelled"
  | "suspended";

export type SubscriptionType = "new" | "renewal" | "upgrade" | "downgrade" | "replacement";

export type PaymentStatus = "pending" | "completed" | "failed" | "refunded" | "cancelled";

const ALLOWED_TRANSITIONS: Record<SubscriptionStatus, ReadonlySet<SubscriptionStatus>> = {
  draft: new Set(["pending_approval", "pending_payment", "cancelled"]),
  pending_approval: new Set(["pending_payment", "cancelled"]),
  pending_payment: new Set(["scheduled", "active", "cancelled"]),
  scheduled: new Set(["active", "suspended", "cancelled"]),
  active: new Set(["frozen", "expired", "suspended", "cancelled"]),
  frozen: new Set(["active", "suspended", "cancelled"]),
  suspended: new Set(["active", "expired", "cancelled"]),
  expired: new Set(),
  cancelled: new Set(),
};

export interface TransitionCheck {
  allowed: boolean;
  reason?: string;
}

export function canTransitionSubscriptionStatus(
  from: SubscriptionStatus,
  to: SubscriptionStatus,
  paymentStatus: PaymentStatus,
): TransitionCheck {
  if (from === to) {
    return { allowed: false, reason: `Subscription is already '${from}'.` };
  }
  const allowedNext = ALLOWED_TRANSITIONS[from];
  if (!allowedNext?.has(to)) {
    return { allowed: false, reason: `Invalid transition from '${from}' to '${to}'.` };
  }
  if ((to === "scheduled" || to === "active" || to === "frozen") && paymentStatus !== "completed") {
    return {
      allowed: false,
      reason: `Subscription cannot move to '${to}' until full payment is completed (current: '${paymentStatus}').`,
    };
  }
  return { allowed: true };
}

export function assertValidTransition(
  from: SubscriptionStatus,
  to: SubscriptionStatus,
  paymentStatus: PaymentStatus,
): void {
  const res = canTransitionSubscriptionStatus(from, to, paymentStatus);
  if (!res.allowed) {
    throw new Error(res.reason ?? "Invalid subscription state transition.");
  }
}

/** Determine initial post-payment status from start date relative to branch-local today. */
export function resolvePostPaymentStatus(
  startDate: string,
  branchLocalToday: string,
): "active" | "scheduled" {
  return startDate <= branchLocalToday ? "active" : "scheduled";
}
