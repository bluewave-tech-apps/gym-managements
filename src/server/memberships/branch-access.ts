/**
 * Pure effective branch access materializer (zero DB/UI dependencies).
 *
 * Precedence:
 * 1. Existing explicit `override` (preserved unless `resetOverrides = true`)
 * 2. Gym global policy ceiling (`membership_settings.multi_branch_access_mode`)
 * 3. Plan branch availability (`all_branches` / `selected_branches` / `home_branch_only`)
 */

export type BranchAccessType = "allowed" | "denied";
export type BranchAccessSource = "plan" | "gym_policy" | "override";
export type BranchAccessMode = "all_branches" | "home_branch_only" | "selected_branches";

export interface EffectiveBranchRow {
  branchId: string;
  accessType: BranchAccessType;
  sourceType: BranchAccessSource;
  validFrom: string;
  validUntilExclusive: string;
}

export interface ComputeBranchAccessInput {
  activeBranchIds: string[];
  homeBranchId: string;
  orgMultiBranchMode: BranchAccessMode;
  planBranchMode: BranchAccessMode;
  planAllowedBranchIds: string[];
  validFrom: string;
  validUntilExclusive: string;
  existingOverrides?: Array<{ branchId: string; accessType: BranchAccessType }>;
  resetOverrides?: boolean;
}

export function computeEffectiveBranchAccess(
  input: ComputeBranchAccessInput,
): EffectiveBranchRow[] {
  const overrideMap = new Map<string, BranchAccessType>();
  if (!input.resetOverrides && input.existingOverrides) {
    for (const o of input.existingOverrides) {
      overrideMap.set(o.branchId, o.accessType);
    }
  }
  const allowedSet = new Set(input.planAllowedBranchIds);

  return input.activeBranchIds.map((branchId) => {
    const existingOverride = overrideMap.get(branchId);
    if (existingOverride) {
      return {
        branchId,
        accessType: existingOverride,
        sourceType: "override",
        validFrom: input.validFrom,
        validUntilExclusive: input.validUntilExclusive,
      };
    }

    if (input.orgMultiBranchMode === "home_branch_only" && branchId !== input.homeBranchId) {
      return {
        branchId,
        accessType: "denied",
        sourceType: "gym_policy",
        validFrom: input.validFrom,
        validUntilExclusive: input.validUntilExclusive,
      };
    }

    if (input.planBranchMode === "home_branch_only" && branchId !== input.homeBranchId) {
      return {
        branchId,
        accessType: "denied",
        sourceType: "plan",
        validFrom: input.validFrom,
        validUntilExclusive: input.validUntilExclusive,
      };
    }

    if (input.planBranchMode === "selected_branches" && !allowedSet.has(branchId)) {
      return {
        branchId,
        accessType: "denied",
        sourceType: "plan",
        validFrom: input.validFrom,
        validUntilExclusive: input.validUntilExclusive,
      };
    }

    return {
      branchId,
      accessType: "allowed",
      sourceType: "plan",
      validFrom: input.validFrom,
      validUntilExclusive: input.validUntilExclusive,
    };
  });
}
