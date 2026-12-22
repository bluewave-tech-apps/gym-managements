import { describe, expect, it } from "vitest";
import { evaluateMembershipAccess, type AccessEvaluationInput } from "./access-engine";

const BRANCH_A = "branch-a";
const BRANCH_B = "branch-b";

function baseInput(overrides: Partial<AccessEvaluationInput> = {}): AccessEvaluationInput {
  return {
    branchActive: true,
    branchId: BRANCH_A,
    branchToday: "2026-12-22",
    entryMethod: "qr",
    credentialFound: true,
    credentialStatus: "active",
    member: { status: "active", registrationBranchId: BRANCH_A },
    subscription: {
      status: "active",
      paymentStatus: "completed",
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      branchId: BRANCH_A,
      branchAvailabilityMode: "all_branches",
      allowedAccessBranchIds: [],
      dailyVisitLimit: 0,
    },
    orgMultiBranchMode: "all_branches",
    todayVisitsCount: 0,
    ...overrides,
  };
}

describe("10-step membership access evaluator", () => {
  it("allows valid active member with paid active subscription", () => {
    const res = evaluateMembershipAccess(baseInput());
    expect(res.allowed).toBe(true);
    expect(res.denialReasonCode).toBeNull();
  });

  it("denies forged and revoked QR credentials", () => {
    expect(evaluateMembershipAccess(baseInput({ credentialFound: false })).denialReasonCode).toBe(
      "invalid_credential",
    );
    expect(evaluateMembershipAccess(baseInput({ credentialStatus: "revoked" })).denialReasonCode).toBe(
      "credential_revoked",
    );
  });

  it("denies blocked/suspended member, unpaid, future, expired, and frozen subscriptions", () => {
    expect(
      evaluateMembershipAccess(baseInput({ member: { status: "blocked", registrationBranchId: BRANCH_A } }))
        .denialReasonCode,
    ).toBe("member_blocked");
    expect(
      evaluateMembershipAccess(
        baseInput({
          subscription: { ...baseInput().subscription!, paymentStatus: "pending" },
        }),
      ).denialReasonCode,
    ).toBe("payment_incomplete");
    expect(
      evaluateMembershipAccess(
        baseInput({
          subscription: { ...baseInput().subscription!, startDate: "2026-12-25", status: "scheduled" },
        }),
      ).denialReasonCode,
    ).toBe("subscription_not_started");
    expect(
      evaluateMembershipAccess(
        baseInput({
          subscription: { ...baseInput().subscription!, endDate: "2026-12-20" },
        }),
      ).denialReasonCode,
    ).toBe("subscription_expired");
    expect(
      evaluateMembershipAccess(
        baseInput({
          subscription: { ...baseInput().subscription!, status: "frozen" },
        }),
      ).denialReasonCode,
    ).toBe("subscription_frozen");
  });

  it("enforces org & plan branch restrictions and daily visit limits", () => {
    expect(
      evaluateMembershipAccess(
        baseInput({ branchId: BRANCH_B, orgMultiBranchMode: "home_branch_only" }),
      ).denialReasonCode,
    ).toBe("branch_not_allowed");
    expect(
      evaluateMembershipAccess(
        baseInput({
          branchId: BRANCH_B,
          subscription: {
            ...baseInput().subscription!,
            branchAvailabilityMode: "selected_branches",
            allowedAccessBranchIds: [BRANCH_A],
          },
        }),
      ).denialReasonCode,
    ).toBe("branch_not_allowed");
    expect(
      evaluateMembershipAccess(
        baseInput({
          subscription: { ...baseInput().subscription!, dailyVisitLimit: 1 },
          todayVisitsCount: 1,
        }),
      ).denialReasonCode,
    ).toBe("daily_visit_limit_reached");
  });
});
