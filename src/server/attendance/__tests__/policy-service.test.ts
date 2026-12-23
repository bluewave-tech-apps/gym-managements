// @vitest-environment node
import { describe, expect, it } from "vitest";
import { accessPolicyUpdateSchema } from "@/features/access/schemas";
import { AppError, ErrorCodes } from "@/lib/errors";
import { DEFAULT_ACCESS_POLICY, mapPolicyRow } from "@/server/attendance/policy-service";

const ORG_ID = "6867ac1d-8c31-4fb5-97a3-b1bf9256ff0e";

function buildCompleteRow() {
  return {
    branch_id: null,
    attendance_enabled: true,
    qr_checkin_enabled: true,
    allow_static_qr: true,
    allow_dynamic_qr: true,
    dynamic_qr_ttl_seconds: 60,
    require_active_subscription: true,
    block_frozen_subscriptions: true,
    block_expired_subscriptions: true,
    duplicate_entry_policy: "block_open_session",
    duplicate_window_minutes: 15,
    qr_ttl_minutes: null,
    manual_checkin_enabled: true,
    manual_checkout_enabled: true,
    require_checkout: false,
    auto_checkout_enabled: false,
    auto_checkout_after_hours: 12,
    enforce_device_auth: false,
    allow_multiple_open_sessions: false,
    stale_session_warning_hours: 6,
    attendance_timezone: null,
    failed_attempt_alert_threshold: 5,
    failed_attempt_window_minutes: 15,
    updated_at: new Date("2026-12-22T22:13:52.877Z"),
  };
}

describe("mapPolicyRow", () => {
  it("maps a complete DB row accurately", () => {
    const mapped = mapPolicyRow(ORG_ID, buildCompleteRow(), "all_branches", false);
    expect(mapped.organizationId).toBe(ORG_ID);
    expect(mapped.dynamicQrTtlSeconds).toBe(60);
    expect(mapped.autoCheckoutAfterHours).toBe(12);
    expect(mapped.staleSessionWarningHours).toBe(6);
    expect(mapped.duplicateWindowMinutes).toBe(15);
    expect(mapped.attendanceEnabled).toBe(true);
    expect(mapped.allowDynamicQr).toBe(true);
    expect(mapped.attendanceTimezone).toBeNull();
    expect(mapped.updatedAt).toBe("2026-12-22T22:13:52.877Z");
  });

  it("returns safe defaults when no DB row exists", () => {
    const mapped = mapPolicyRow(ORG_ID, null, "home_branch_only", false);
    expect(mapped.dynamicQrTtlSeconds).toBe(DEFAULT_ACCESS_POLICY.dynamicQrTtlSeconds);
    expect(mapped.autoCheckoutAfterHours).toBe(DEFAULT_ACCESS_POLICY.autoCheckoutAfterHours);
    expect(mapped.staleSessionWarningHours).toBe(DEFAULT_ACCESS_POLICY.staleSessionWarningHours);
    expect(mapped.orgMultiBranchMode).toBe("home_branch_only");
    expect(mapped.updatedAt).toBeNull();
  });

  it("throws AppError.internal when migration-0026 columns are missing (stale Prisma client)", () => {
    const staleRow = buildCompleteRow() as Record<string, unknown>;
    delete staleRow.dynamic_qr_ttl_seconds;
    delete staleRow.auto_checkout_after_hours;
    delete staleRow.stale_session_warning_hours;
    delete staleRow.attendance_enabled;
    delete staleRow.attendance_timezone;

    let caught: unknown;
    try {
      mapPolicyRow(ORG_ID, staleRow as ReturnType<typeof buildCompleteRow>, "all_branches", false);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).code).toBe(ErrorCodes.INTERNAL);
    expect((caught as AppError).message).toContain("dynamic_qr_ttl_seconds");
    expect((caught as AppError).message).toContain("auto_checkout_after_hours");
    expect((caught as AppError).message).toContain("stale_session_warning_hours");
    expect((caught as AppError).message).toContain("attendance_enabled");
    expect((caught as AppError).message).toContain("attendance_timezone");
  });
});

describe("accessPolicyUpdateSchema", () => {
  it("rejects NaN values for numeric policy fields", () => {
    const result = accessPolicyUpdateSchema.safeParse({
      dynamicQrTtlSeconds: Number.NaN,
      autoCheckoutAfterHours: Number.NaN,
      staleSessionWarningHours: Number.NaN,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const paths = result.error.issues.map((issue) => issue.path.join("."));
      expect(paths).toEqual(
        expect.arrayContaining([
          "dynamicQrTtlSeconds",
          "autoCheckoutAfterHours",
          "staleSessionWarningHours",
        ]),
      );
    }
  });

  it("accepts valid integer policy values", () => {
    const result = accessPolicyUpdateSchema.safeParse({
      branchId: null,
      dynamicQrTtlSeconds: 60,
      autoCheckoutAfterHours: 12,
      staleSessionWarningHours: 6,
      duplicateWindowMinutes: 15,
      failedAttemptAlertThreshold: 5,
      failedAttemptWindowMinutes: 15,
    });
    expect(result.success).toBe(true);
  });
});
