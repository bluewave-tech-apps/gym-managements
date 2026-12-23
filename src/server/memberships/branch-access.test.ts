import { describe, expect, it } from "vitest";
import { computeEffectiveBranchAccess } from "./branch-access";

describe("branch-access domain engine", () => {
  const base = {
    activeBranchIds: ["b1", "b2", "b3"],
    homeBranchId: "b1",
    validFrom: "2027-01-01",
    validUntilExclusive: "2027-02-01",
  };

  it("enforces gym policy ceiling over plan all_branches", () => {
    const rows = computeEffectiveBranchAccess({
      ...base,
      orgMultiBranchMode: "home_branch_only",
      planBranchMode: "all_branches",
      planAllowedBranchIds: ["b1", "b2", "b3"],
    });
    expect(rows.find((r) => r.branchId === "b1")).toMatchObject({ accessType: "allowed", sourceType: "plan" });
    expect(rows.find((r) => r.branchId === "b2")).toMatchObject({ accessType: "denied", sourceType: "gym_policy" });
    expect(rows.find((r) => r.branchId === "b3")).toMatchObject({ accessType: "denied", sourceType: "gym_policy" });
  });

  it("preserves explicit overrides unless resetOverrides is true", () => {
    const kept = computeEffectiveBranchAccess({
      ...base,
      orgMultiBranchMode: "all_branches",
      planBranchMode: "selected_branches",
      planAllowedBranchIds: ["b1"],
      existingOverrides: [{ branchId: "b3", accessType: "allowed" }],
    });
    expect(kept.find((r) => r.branchId === "b2")).toMatchObject({ accessType: "denied", sourceType: "plan" });
    expect(kept.find((r) => r.branchId === "b3")).toMatchObject({ accessType: "allowed", sourceType: "override" });

    const reset = computeEffectiveBranchAccess({
      ...base,
      orgMultiBranchMode: "all_branches",
      planBranchMode: "selected_branches",
      planAllowedBranchIds: ["b1"],
      existingOverrides: [{ branchId: "b3", accessType: "allowed" }],
      resetOverrides: true,
    });
    expect(reset.find((r) => r.branchId === "b3")).toMatchObject({ accessType: "denied", sourceType: "plan" });
  });
});
