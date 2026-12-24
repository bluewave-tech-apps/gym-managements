import { describe, expect, it } from "vitest";
import { classifySyncError, computeRetryDelayMs } from "../backoff";
import { computeThreeWayFieldDiff } from "../conflict-diff";
import { isOfflineEnvelopeValid } from "../offline-session";
import type { CachedSessionEnvelope } from "../types";

describe("Sync Backoff & Error Classification", () => {
  it("computes bounded exponential backoff with jitter", () => {
    expect(computeRetryDelayMs(0, { baseMs: 1000, maxMs: 10000 }, () => 0)).toBe(500);
    expect(computeRetryDelayMs(0, { baseMs: 1000, maxMs: 10000 }, () => 1)).toBe(1000);
    expect(computeRetryDelayMs(10, { baseMs: 1000, maxMs: 10000 }, () => 1)).toBe(10000);
  });

  it("distinguishes transient network errors from permanent validation/authz failures", () => {
    expect(classifySyncError({ isNetworkError: true })).toEqual({
      classification: "TRANSIENT_NETWORK",
      retryable: true,
    });
    expect(classifySyncError({ status: 401 })).toEqual({
      classification: "SESSION_EXPIRED",
      retryable: false,
    });
    expect(classifySyncError({ status: 403 })).toEqual({
      classification: "PERMANENT_AUTHZ",
      retryable: false,
    });
    expect(classifySyncError({ status: 422 })).toEqual({
      classification: "PERMANENT_VALIDATION",
      retryable: false,
    });
    expect(classifySyncError({ status: 409 })).toEqual({
      classification: "CONFLICT",
      retryable: false,
    });
    expect(classifySyncError({ status: 503 })).toEqual({
      classification: "SERVER_TRANSIENT",
      retryable: true,
    });
    expect(classifySyncError({ code: "REQUIRES_REVIEW" })).toEqual({
      classification: "REQUIRES_REVIEW",
      retryable: false,
    });
  });
});

describe("Three-Way Field-Level Conflict Detection", () => {
  const allowed = ["first_name", "primary_phone", "address", "notes"] as const;

  it("auto-merges non-overlapping edits cleanly", () => {
    const res = computeThreeWayFieldDiff({
      baseSnapshot: { first_name: "Ali", primary_phone: "111", address: "Old" },
      localPatch: { address: "New" },
      serverCurrent: { first_name: "Ali", primary_phone: "222", address: "Old" },
      allowedFields: allowed,
    });
    expect(res.hasConflicts).toBe(false);
    expect(res.mergedPatch).toEqual({ address: "New" });
  });

  it("flags conflicting edits on the same field without silent overwrite", () => {
    const res = computeThreeWayFieldDiff({
      baseSnapshot: { first_name: "Ali", primary_phone: "111" },
      localPatch: { primary_phone: "333" },
      serverCurrent: { first_name: "Ali", primary_phone: "222" },
      allowedFields: allowed,
    });
    expect(res.hasConflicts).toBe(true);
    expect(res.conflictingFields).toEqual([
      { field: "primary_phone", baseValue: "111", localValue: "333", serverValue: "222" },
    ]);
    expect(res.mergedPatch).toEqual({});
  });

  it("ignores non-allowlisted fields and converged equal values", () => {
    const res = computeThreeWayFieldDiff({
      baseSnapshot: { first_name: "Ali", status: "active" },
      localPatch: { first_name: "Ali", status: "suspended" },
      serverCurrent: { first_name: "Ali", status: "active" },
      allowedFields: allowed,
    });
    expect(res.hasConflicts).toBe(false);
    expect(res.mergedPatch).toEqual({});
  });
});

describe("Offline Session Grace Window", () => {
  const baseEnvelope: CachedSessionEnvelope = {
    userId: "u1",
    email: "staff@gym.test",
    fullName: "Staff",
    orgId: "o1",
    orgName: "Gym",
    activeBranchId: "b1",
    accountStatus: "active",
    mfaRequired: false,
    permissions: [],
    screens: [],
    branches: [],
    isPlatformAdmin: false,
    lastVerifiedAt: "2026-12-24T00:00:00.000Z",
    expiresAt: "2026-12-25T00:00:00.000Z",
  };

  it("allows valid active envelope inside 24h TTL and rejects expired, suspended, or MFA-locked ones", () => {
    expect(isOfflineEnvelopeValid(baseEnvelope, Date.parse("2026-12-24T12:00:00.000Z"))).toBe(true);
    expect(isOfflineEnvelopeValid(baseEnvelope, Date.parse("2026-12-25T00:00:01.000Z"))).toBe(false);
    expect(
      isOfflineEnvelopeValid(
        { ...baseEnvelope, accountStatus: "suspended" },
        Date.parse("2026-12-24T01:00:00.000Z"),
      ),
    ).toBe(false);
    expect(
      isOfflineEnvelopeValid(
        { ...baseEnvelope, mfaRequired: true },
        Date.parse("2026-12-24T01:00:00.000Z"),
      ),
    ).toBe(false);
  });
});
