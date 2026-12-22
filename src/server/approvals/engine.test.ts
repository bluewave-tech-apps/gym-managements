// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  checkApprovalEligibility,
  computeNextApprovalState,
  isSnapshotStale,
} from "@/server/approvals/engine";
import { hashCanonicalJson } from "@/server/lib/security";

describe("approval engine", () => {
  it("blocks self-approval and self-rejection", () => {
    const res = checkApprovalEligibility({
      status: "pending",
      requestedBy: "user-1",
      actorUserId: "user-1",
      priorApproverIds: [],
    });
    expect(res.allowed).toBe(false);
    expect(res.code).toBe("SELF_APPROVAL");
  });

  it("blocks duplicate approval by the same approver across levels", () => {
    const res = checkApprovalEligibility({
      status: "in_review",
      requestedBy: "user-1",
      actorUserId: "user-2",
      priorApproverIds: ["user-2"],
    });
    expect(res.allowed).toBe(false);
    expect(res.code).toBe("DUPLICATE_APPROVER");
  });

  it("progresses multi-level approvals cleanly and completes on reject or final level", () => {
    expect(computeNextApprovalState("approve", 0, 2)).toEqual({
      status: "in_review",
      nextLevel: 1,
      completed: false,
    });
    expect(computeNextApprovalState("approve", 1, 2)).toEqual({
      status: "approved",
      nextLevel: 2,
      completed: true,
    });
    expect(computeNextApprovalState("reject", 1, 2)).toEqual({
      status: "rejected",
      nextLevel: 1,
      completed: true,
    });
  });

  it("detects stale target record snapshots regardless of key order", () => {
    const originalHash = hashCanonicalJson({ endDate: "2026-12-31", status: "active" });
    expect(isSnapshotStale(originalHash, { status: "active", endDate: "2026-12-31" })).toBe(false);
    expect(isSnapshotStale(originalHash, { status: "suspended", endDate: "2026-12-31" })).toBe(true);
  });
});
