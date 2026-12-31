import { describe, expect, it } from "vitest";
import {
  evaluateAutoCheckoutGuard,
  evaluateMembershipAccess,
  type AccessEvaluationInput,
} from "./access-engine";

const BRANCH_A = "branch-a";
const BRANCH_B = "branch-b";

function baseInput(overrides: Partial<AccessEvaluationInput> = {}): AccessEvaluationInput {
  return {
    branchActive: true,
    branchId: BRANCH_A,
    branchToday: "2026-12-22",
    entryMethod: "qr",
    credentialMode: "dynamic",
    credentialFound: true,
    credentialStatus: "active",
    credentialExpired: false,
    credentialReplayed: false,
    credentialBadFormat: false,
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
    now: new Date("2026-12-22T10:00:00.000Z"),
    ...overrides,
  };
}

describe("membership access evaluator", () => {
  it("allows valid active member with paid active subscription", () => {
    const res = evaluateMembershipAccess(baseInput());
    expect(res.allowed).toBe(true);
    expect(res.decision).toBe("ALLOWED");
    expect(res.canonicalCode).toBeNull();
    expect(res.denialReasonCode).toBeNull();
  });

  it("denies forged, revoked, expired, and replayed QR credentials", () => {
    expect(evaluateMembershipAccess(baseInput({ credentialFound: false })).denialReasonCode).toBe(
      "invalid_credential",
    );
    expect(evaluateMembershipAccess(baseInput({ credentialBadFormat: true })).canonicalCode).toBe(
      "INVALID_QR",
    );
    expect(evaluateMembershipAccess(baseInput({ credentialStatus: "revoked" })).canonicalCode).toBe(
      "REVOKED_CREDENTIAL",
    );
    expect(evaluateMembershipAccess(baseInput({ credentialExpired: true })).canonicalCode).toBe(
      "EXPIRED_CREDENTIAL",
    );
    expect(evaluateMembershipAccess(baseInput({ credentialReplayed: true })).canonicalCode).toBe(
      "REPLAYED_CREDENTIAL",
    );
  });

  it("enforces policy toggles (static/dynamic disabled, attendance disabled, requireActiveSubscription)", () => {
    expect(
      evaluateMembershipAccess(baseInput({ policy: { attendanceEnabled: false } })).canonicalCode,
    ).toBe("ATTENDANCE_DISABLED");
    expect(
      evaluateMembershipAccess(baseInput({ policy: { qrCheckinEnabled: false } })).canonicalCode,
    ).toBe("QR_CHECKIN_DISABLED");
    expect(
      evaluateMembershipAccess(
        baseInput({ credentialMode: "static", policy: { allowStaticQr: false } }),
      ).canonicalCode,
    ).toBe("STATIC_QR_DISABLED");
    expect(
      evaluateMembershipAccess(
        baseInput({ credentialMode: "dynamic", policy: { allowDynamicQr: false } }),
      ).canonicalCode,
    ).toBe("DYNAMIC_QR_DISABLED");
    expect(
      evaluateMembershipAccess(
        baseInput({ subscription: null, policy: { requireActiveSubscription: false } }),
      ).allowed,
    ).toBe(true);
    expect(
      evaluateMembershipAccess(
        baseInput({ subscription: null, policy: { requireActiveSubscription: true } }),
      ).canonicalCode,
    ).toBe("NO_ACTIVE_SUBSCRIPTION");
  });

  it("denies blocked/suspended/inactive member, unpaid, future, expired, cancelled, and frozen subscriptions", () => {
    expect(
      evaluateMembershipAccess(baseInput({ member: { status: "blocked", registrationBranchId: BRANCH_A } }))
        .denialReasonCode,
    ).toBe("member_blocked");
    expect(
      evaluateMembershipAccess(baseInput({ member: { status: "suspended", registrationBranchId: BRANCH_A } }))
        .canonicalCode,
    ).toBe("SUSPENDED_MEMBER");
    expect(
      evaluateMembershipAccess(baseInput({ member: { status: "inactive", registrationBranchId: BRANCH_A } }))
        .canonicalCode,
    ).toBe("INACTIVE_MEMBER");
    expect(
      evaluateMembershipAccess(
        baseInput({ subscription: { ...baseInput().subscription!, paymentStatus: "pending" } }),
      ).canonicalCode,
    ).toBe("PAYMENT_REQUIREMENT_NOT_MET");
    expect(
      evaluateMembershipAccess(
        baseInput({ subscription: { ...baseInput().subscription!, startDate: "2026-12-25", status: "scheduled" } }),
      ).denialReasonCode,
    ).toBe("subscription_not_started");
    expect(
      evaluateMembershipAccess(
        baseInput({ subscription: { ...baseInput().subscription!, endDate: "2026-12-20" } }),
      ).canonicalCode,
    ).toBe("EXPIRED_SUBSCRIPTION");
    expect(
      evaluateMembershipAccess(
        baseInput({ subscription: { ...baseInput().subscription!, status: "frozen" } }),
      ).canonicalCode,
    ).toBe("FROZEN_SUBSCRIPTION");
    expect(
      evaluateMembershipAccess(
        baseInput({ subscription: { ...baseInput().subscription!, status: "cancelled" } }),
      ).canonicalCode,
    ).toBe("CANCELLED_SUBSCRIPTION");
  });

  it("enforces branch access restrictions, allowed hours, and daily visit limits", () => {
    expect(
      evaluateMembershipAccess(
        baseInput({ branchId: BRANCH_B, orgMultiBranchMode: "home_branch_only" }),
      ).canonicalCode,
    ).toBe("BRANCH_NOT_ALLOWED");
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
      ).canonicalCode,
    ).toBe("BRANCH_NOT_ALLOWED");
    expect(
      evaluateMembershipAccess(
        baseInput({
          branchLocalTimeHHMM: "07:00",
          subscription: {
            ...baseInput().subscription!,
            allowedHoursStart: "09:00",
            allowedHoursEnd: "17:00",
          },
        }),
      ).canonicalCode,
    ).toBe("OUTSIDE_ALLOWED_HOURS");
    expect(
      evaluateMembershipAccess(
        baseInput({
          subscription: { ...baseInput().subscription!, dailyVisitLimit: 1 },
          todayVisitsCount: 1,
        }),
      ).canonicalCode,
    ).toBe("ENTITLEMENT_EXHAUSTED");
  });

  it("prevents duplicate check-ins within configured interval and flags open sessions", () => {
    const dup = evaluateMembershipAccess(
      baseInput({
        lastCheckInAt: new Date("2026-12-22T09:57:00.000Z"),
        now: new Date("2026-12-22T10:00:00.000Z"),
        policy: { duplicateWindowMinutes: 5 },
      }),
    );
    expect(dup.allowed).toBe(false);
    expect(dup.canonicalCode).toBe("DUPLICATE_CHECKIN");
    expect(dup.denialReasonMessageAr).toBeTruthy();

    const warnDup = evaluateMembershipAccess(
      baseInput({
        lastCheckInAt: new Date("2026-12-22T09:58:00.000Z"),
        now: new Date("2026-12-22T10:00:00.000Z"),
        policy: { duplicateWindowMinutes: 5, duplicateEntryPolicy: "warn" },
      }),
    );
    expect(warnDup.decision).toBe("MANUAL_REVIEW_REQUIRED");

    const open = evaluateMembershipAccess(
      baseInput({
        hasOpenSession: true,
        lastCheckInAt: new Date("2026-12-22T08:00:00.000Z"),
        now: new Date("2026-12-22T10:00:00.000Z"),
      }),
    );
    expect(open.allowed).toBe(false);
    expect(open.decision).toBe("ALREADY_CHECKED_IN");
    expect(open.canonicalCode).toBe("ALREADY_CHECKED_IN");
  });

  it("always blocks open sessions before daily visit limit, duplicate window, and regardless of policy overrides", () => {
    const cases: Array<Partial<AccessEvaluationInput>> = [
      { hasOpenSession: true, policy: { duplicateEntryPolicy: "allow" } },
      { hasOpenSession: true, policy: { allowMultipleOpenSessions: true } },
      {
        hasOpenSession: true,
        todayVisitsCount: 1,
        subscription: { ...baseInput().subscription!, dailyVisitLimit: 1 },
      },
      {
        hasOpenSession: true,
        lastCheckInAt: new Date("2026-12-22T09:59:00.000Z"),
        now: new Date("2026-12-22T10:00:00.000Z"),
        policy: { duplicateWindowMinutes: 5 },
      },
      {
        hasOpenSession: true,
        subscription: null,
        policy: { requireActiveSubscription: false },
      },
    ];

    for (const override of cases) {
      const res = evaluateMembershipAccess(baseInput(override));
      expect(res.allowed).toBe(false);
      expect(res.decision).toBe("ALREADY_CHECKED_IN");
      expect(res.canonicalCode).toBe("ALREADY_CHECKED_IN");
    }
  });
});

describe("evaluateAutoCheckoutGuard", () => {
  it("blocks auto check-out inside duplicateWindowMinutes with bilingual messages", () => {
    const res = evaluateAutoCheckoutGuard({
      checkInAt: new Date("2026-12-22T10:00:00.000Z"),
      now: new Date("2026-12-22T10:00:10.000Z"),
      duplicateWindowMinutes: 5,
      duplicateEntryPolicy: "block_open_session",
    });
    expect(res.allowed).toBe(false);
    expect(res.decision).toBe("DENIED");
    expect(res.canonicalCode).toBe("DUPLICATE_CHECKIN");
    expect(res.denialReasonMessage).toContain("wait 290s");
    expect(res.denialReasonMessageAr).toContain("290");
  });

  it("emits MANUAL_REVIEW_REQUIRED when duplicateEntryPolicy is warn", () => {
    const res = evaluateAutoCheckoutGuard({
      checkInAt: new Date("2026-12-22T10:00:00.000Z"),
      now: new Date("2026-12-22T10:02:00.000Z"),
      duplicateWindowMinutes: 5,
      duplicateEntryPolicy: "warn",
    });
    expect(res.allowed).toBe(false);
    expect(res.decision).toBe("MANUAL_REVIEW_REQUIRED");
    expect(res.canonicalCode).toBe("DUPLICATE_CHECKIN");
  });

  it("allows auto check-out when policy allows, window is 0, or window has elapsed", () => {
    expect(
      evaluateAutoCheckoutGuard({
        checkInAt: new Date("2026-12-22T10:00:00.000Z"),
        now: new Date("2026-12-22T10:00:05.000Z"),
        duplicateWindowMinutes: 5,
        duplicateEntryPolicy: "allow",
      }).allowed,
    ).toBe(true);

    expect(
      evaluateAutoCheckoutGuard({
        checkInAt: new Date("2026-12-22T10:00:00.000Z"),
        now: new Date("2026-12-22T10:00:05.000Z"),
        duplicateWindowMinutes: 0,
        duplicateEntryPolicy: "block_open_session",
      }).allowed,
    ).toBe(true);

    expect(
      evaluateAutoCheckoutGuard({
        checkInAt: new Date("2026-12-22T10:00:00.000Z"),
        now: new Date("2026-12-22T10:05:00.000Z"),
        duplicateWindowMinutes: 5,
        duplicateEntryPolicy: "block_open_session",
      }).allowed,
    ).toBe(true);
  });
});
