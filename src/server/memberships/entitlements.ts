/**
 * Pure period-based entitlement balance & reset engine (zero DB/UI dependencies).
 *
 * Conventions:
 * - Validity & balance periods are half-open: `[periodStart, periodEndExclusive)`.
 * - Available quantity (limited): `granted + adjusted - reserved - consumed`.
 * - `unlimited` entitlements never use magic numbers (available = null).
 */

import { addDays, addMonthsClamped } from "./dates";

export type LimitType = "unlimited" | "limited" | "boolean";
export type ResetPolicy = "never" | "daily" | "weekly" | "monthly";
export type ResetAnchor = "subscription" | "calendar";
export type CarryForwardPolicy = "none" | "allowed";
export type FreezeBehavior = "pause_validity" | "preserve_balance" | "continue_validity";

export interface BalanceProjection {
  grantedQuantity: number;
  reservedQuantity: number;
  consumedQuantity: number;
  adjustedQuantity: number;
}

export interface PeriodComputationInput {
  periodStart: string;
  resetPolicy: ResetPolicy;
  resetAnchor: ResetAnchor;
  maxEndExclusive: string;
}

export function calculateAvailableBalance(
  limitType: LimitType,
  balance: BalanceProjection | null,
): number | null {
  if (limitType === "unlimited" || limitType === "boolean") {
    return null;
  }
  if (!balance) return 0;
  return Math.max(
    0,
    balance.grantedQuantity + balance.adjustedQuantity - balance.reservedQuantity - balance.consumedQuantity,
  );
}

export function calculateNextResetGrant(params: {
  baseQuantity: number;
  previousBalance: BalanceProjection;
  carryForwardPolicy: CarryForwardPolicy;
  carryForwardLimit?: number | null;
}): { carryForward: number; totalGrant: number } {
  const unused = Math.max(
    0,
    params.previousBalance.grantedQuantity +
      params.previousBalance.adjustedQuantity -
      params.previousBalance.reservedQuantity -
      params.previousBalance.consumedQuantity,
  );

  let carryForward = 0;
  if (params.carryForwardPolicy === "allowed") {
    carryForward =
      params.carryForwardLimit !== null && params.carryForwardLimit !== undefined
        ? Math.min(unused, Math.max(0, params.carryForwardLimit))
        : unused;
  }

  return {
    carryForward,
    totalGrant: Math.max(0, params.baseQuantity) + carryForward,
  };
}

function isoDayOfWeek(dateStr: string): number {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  const day = d.getUTCDay();
  return day === 0 ? 7 : day; // Monday = 1 .. Sunday = 7
}

function firstDayOfNextMonth(dateStr: string): string {
  const [y, m] = dateStr.split("-").map(Number);
  const year = y ?? 2026;
  const month = m ?? 1;
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}-01`;
}

/**
 * Compute half-open `periodEndExclusive` clamped to `maxEndExclusive`.
 * Mirrors `app_security.compute_entitlement_period_end`.
 */
export function computeEntitlementPeriodEnd(input: PeriodComputationInput): string {
  if (input.resetPolicy === "never") {
    return input.maxEndExclusive;
  }

  let candidate: string;
  switch (input.resetPolicy) {
    case "daily":
      candidate = addDays(input.periodStart, 1);
      break;
    case "weekly":
      candidate =
        input.resetAnchor === "calendar"
          ? addDays(input.periodStart, 8 - isoDayOfWeek(input.periodStart))
          : addDays(input.periodStart, 7);
      break;
    case "monthly":
      candidate =
        input.resetAnchor === "calendar"
          ? firstDayOfNextMonth(input.periodStart)
          : addMonthsClamped(input.periodStart, 1);
      break;
  }

  if (candidate <= input.periodStart) {
    candidate = addDays(input.periodStart, 1);
  }
  return candidate < input.maxEndExclusive ? candidate : input.maxEndExclusive;
}

export function isDateInHalfOpenRange(
  target: string,
  startInclusive: string,
  endExclusive: string,
): boolean {
  return target >= startInclusive && target < endExclusive;
}

export function canConsumeFromBalance(params: {
  limitType: LimitType;
  entitlementStatus: string;
  subscriptionStatus: string;
  targetDate: string;
  validFrom: string;
  validUntilExclusive: string;
  quantity: number;
  balance: BalanceProjection | null;
}): { allowed: boolean; reason?: string } {
  if (!Number.isInteger(params.quantity) || params.quantity <= 0) {
    return { allowed: false, reason: "Quantity must be a positive integer." };
  }
  if (params.subscriptionStatus !== "active") {
    return { allowed: false, reason: `Subscription is '${params.subscriptionStatus}', not active.` };
  }
  if (params.entitlementStatus !== "active") {
    return { allowed: false, reason: `Entitlement is '${params.entitlementStatus}', not active.` };
  }
  if (!isDateInHalfOpenRange(params.targetDate, params.validFrom, params.validUntilExclusive)) {
    return { allowed: false, reason: `Entitlement is not valid on ${params.targetDate}.` };
  }
  if (params.limitType === "unlimited") {
    return { allowed: true };
  }
  if (params.limitType === "boolean") {
    return { allowed: true };
  }
  const available = calculateAvailableBalance(params.limitType, params.balance) ?? 0;
  if (available < params.quantity) {
    return {
      allowed: false,
      reason: `Insufficient balance: requested ${params.quantity}, available ${available}.`,
    };
  }
  return { allowed: true };
}
