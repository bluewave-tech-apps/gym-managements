import { fromMinor, toMinor } from "./money";

export interface DiscountRule {
  id: string;
  code: string | null;
  name: string;
  discountType: "fixed" | "percentage";
  value: string | number;
  currencyCode: string | null;
  minPurchaseAmount: string | number;
  maxDiscountAmount: string | number | null;
  validFrom: Date | null;
  validUntil: Date | null;
  maxTotalUses: number | null;
  maxUsesPerMember: number | null;
  usedCount: number;
  appliesToAllPlans: boolean;
  allowedPlanIds: string[];
  appliesToAllBranches: boolean;
  allowedBranchIds: string[];
  requiresOverridePermission: boolean;
  isActive: boolean;
}

export interface DiscountEvaluationInput {
  rule: DiscountRule;
  baseAmount: string | number;
  currencyCode: string;
  planId: string;
  branchId: string;
  memberUsageCount: number;
  now?: Date;
}

export interface DiscountEvaluationResult {
  eligible: boolean;
  reason: string | null;
  computedDiscount: string;
  netAmount: string;
  discountPercent: number;
  requiresOverridePermission: boolean;
}

export function evaluateDiscount(input: DiscountEvaluationInput): DiscountEvaluationResult {
  const { rule, planId, branchId, memberUsageCount } = input;
  const now = input.now ?? new Date();
  const baseMinor = toMinor(input.baseAmount);
  const reject = (reason: string): DiscountEvaluationResult => ({
    eligible: false,
    reason,
    computedDiscount: "0.00",
    netAmount: fromMinor(Math.max(0, baseMinor)),
    discountPercent: 0,
    requiresOverridePermission: rule.requiresOverridePermission,
  });

  if (!rule.isActive) return reject("Discount is inactive.");
  if (rule.validFrom && now < rule.validFrom) return reject("Discount is not yet valid.");
  if (rule.validUntil && now > rule.validUntil) return reject("Discount has expired.");
  if (rule.maxTotalUses !== null && rule.usedCount >= rule.maxTotalUses) {
    return reject("Discount usage limit has been reached.");
  }
  if (rule.maxUsesPerMember !== null && memberUsageCount >= rule.maxUsesPerMember) {
    return reject("Member has already reached the maximum uses for this discount.");
  }
  if (!rule.appliesToAllPlans && !rule.allowedPlanIds.includes(planId)) {
    return reject("Discount does not apply to the selected membership plan.");
  }
  if (!rule.appliesToAllBranches && !rule.allowedBranchIds.includes(branchId)) {
    return reject("Discount is not valid at the selected branch.");
  }
  if (rule.discountType === "fixed" && rule.currencyCode && rule.currencyCode !== input.currencyCode) {
    return reject(`Discount currency (${rule.currencyCode}) does not match transaction currency (${input.currencyCode}).`);
  }

  const minPurchaseMinor = toMinor(rule.minPurchaseAmount);
  if (baseMinor < minPurchaseMinor) {
    return reject(`Minimum purchase amount is ${fromMinor(minPurchaseMinor)} ${input.currencyCode}.`);
  }

  let rawDiscountMinor = 0;
  if (rule.discountType === "fixed") {
    rawDiscountMinor = toMinor(rule.value);
  } else {
    const pct = Number(rule.value);
    if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
      return reject("Discount percentage is out of range.");
    }
    rawDiscountMinor = Math.round((baseMinor * pct) / 100);
  }

  if (rule.maxDiscountAmount !== null) {
    rawDiscountMinor = Math.min(rawDiscountMinor, toMinor(rule.maxDiscountAmount));
  }

  // Hard invariant: discount can never produce a negative payable total
  const clampedMinor = Math.max(0, Math.min(baseMinor, rawDiscountMinor));
  const netMinor = baseMinor - clampedMinor;
  const discountPercent =
    baseMinor === 0 ? 0 : Math.round((clampedMinor / baseMinor) * 10000) / 100;

  return {
    eligible: true,
    reason: null,
    computedDiscount: fromMinor(clampedMinor),
    netAmount: fromMinor(netMinor),
    discountPercent,
    requiresOverridePermission: rule.requiresOverridePermission,
  };
}
