import { addDays, diffDays, inclusiveDaysBetween, rangesOverlap } from "./dates";

export interface ExistingFreeze {
  startDate: string;
  endDate: string;
  plannedDays: number;
  actualDays: number | null;
  status: string;
}

export interface FreezeEntitlement {
  maxFreezeDays: number;
  maxFreezeCount: number;
}

export interface FreezePlanInput {
  subscriptionStatus: string;
  subscriptionEndDate: string;
  freezeStartDate: string;
  freezeEndDate: string;
  entitlement: FreezeEntitlement;
  existingFreezes: ExistingFreeze[];
}

export interface FreezePlanResult {
  allowed: boolean;
  reason?: string;
  requestedDays: number;
  usedDays: number;
  remainingDaysBefore: number;
  usedCount: number;
  remainingCountBefore: number;
  newSubscriptionEndDate: string;
}

export function evaluateFreezeRequest(input: FreezePlanInput): FreezePlanResult {
  const counted = input.existingFreezes.filter((f) => f.status !== "cancelled");
  const usedDays = counted.reduce((sum, f) => sum + (f.actualDays ?? f.plannedDays), 0);
  const usedCount = counted.length;
  const remainingDaysBefore = Math.max(0, input.entitlement.maxFreezeDays - usedDays);
  const remainingCountBefore = Math.max(0, input.entitlement.maxFreezeCount - usedCount);

  if (input.subscriptionStatus !== "active") {
    return {
      allowed: false,
      reason: `Only active subscriptions can be frozen (current: '${input.subscriptionStatus}').`,
      requestedDays: 0,
      usedDays,
      remainingDaysBefore,
      usedCount,
      remainingCountBefore,
      newSubscriptionEndDate: input.subscriptionEndDate,
    };
  }

  if (input.freezeEndDate < input.freezeStartDate) {
    return {
      allowed: false,
      reason: "Freeze end date cannot be before start date.",
      requestedDays: 0,
      usedDays,
      remainingDaysBefore,
      usedCount,
      remainingCountBefore,
      newSubscriptionEndDate: input.subscriptionEndDate,
    };
  }

  const requestedDays = inclusiveDaysBetween(input.freezeStartDate, input.freezeEndDate);

  if (input.entitlement.maxFreezeCount <= 0 || input.entitlement.maxFreezeDays <= 0) {
    return {
      allowed: false,
      reason: "This subscription plan does not allow freezing.",
      requestedDays,
      usedDays,
      remainingDaysBefore,
      usedCount,
      remainingCountBefore,
      newSubscriptionEndDate: input.subscriptionEndDate,
    };
  }

  if (usedCount >= input.entitlement.maxFreezeCount) {
    return {
      allowed: false,
      reason: `Maximum freeze count (${input.entitlement.maxFreezeCount}) reached.`,
      requestedDays,
      usedDays,
      remainingDaysBefore,
      usedCount,
      remainingCountBefore,
      newSubscriptionEndDate: input.subscriptionEndDate,
    };
  }

  if (requestedDays > remainingDaysBefore) {
    return {
      allowed: false,
      reason: `Requested ${requestedDays} day(s) exceeds remaining freeze allowance (${remainingDaysBefore} day(s)).`,
      requestedDays,
      usedDays,
      remainingDaysBefore,
      usedCount,
      remainingCountBefore,
      newSubscriptionEndDate: input.subscriptionEndDate,
    };
  }

  const overlaps = counted.some((f) =>
    rangesOverlap(input.freezeStartDate, input.freezeEndDate, f.startDate, f.endDate),
  );
  if (overlaps) {
    return {
      allowed: false,
      reason: "Freeze period overlaps an existing freeze record.",
      requestedDays,
      usedDays,
      remainingDaysBefore,
      usedCount,
      remainingCountBefore,
      newSubscriptionEndDate: input.subscriptionEndDate,
    };
  }

  return {
    allowed: true,
    requestedDays,
    usedDays,
    remainingDaysBefore,
    usedCount,
    remainingCountBefore,
    newSubscriptionEndDate: addDays(input.subscriptionEndDate, requestedDays),
  };
}

/**
 * Compute early-resume adjustment when a member resumes before `freezeEndDate`.
 * If `resumeDate` is before `freezeStartDate`, 0 days are consumed.
 */
export function calculateEarlyResume(params: {
  freezeStartDate: string;
  freezeEndDate: string;
  plannedDays: number;
  subscriptionEndDate: string;
  resumeDate: string;
}): {
  actualDays: number;
  unusedDays: number;
  adjustedSubscriptionEndDate: string;
} {
  const actualDays =
    params.resumeDate <= params.freezeStartDate
      ? 0
      : Math.min(params.plannedDays, diffDays(params.resumeDate, params.freezeStartDate));
  const unusedDays = Math.max(0, params.plannedDays - actualDays);
  return {
    actualDays,
    unusedDays,
    adjustedSubscriptionEndDate: addDays(params.subscriptionEndDate, -unusedDays),
  };
}

/** Compute shift needed for a queued renewal subscription so dates stay contiguous without overlap. */
export function computeQueuedRenewalShift(
  currentSubNewEndDate: string,
  queuedStartDate: string,
  queuedEndDate: string,
): { newStartDate: string; newEndDate: string } | null {
  const minNextStart = addDays(currentSubNewEndDate, 1);
  if (queuedStartDate >= minNextStart) return null;
  const shift = diffDays(minNextStart, queuedStartDate);
  return {
    newStartDate: addDays(queuedStartDate, shift),
    newEndDate: addDays(queuedEndDate, shift),
  };
}
