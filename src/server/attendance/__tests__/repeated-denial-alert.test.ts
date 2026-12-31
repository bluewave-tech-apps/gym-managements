// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { notificationStatusSchema } from "@/features/notifications/schemas";
import { maybeTriggerRepeatedDenialAlert } from "@/server/attendance/attendance-engine";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const BRANCH_ID = "22222222-2222-4222-8222-222222222222";
const MEMBER_ID = "33333333-3333-4333-8333-333333333333";
const ATTEMPT_ID = "44444444-4444-4444-8444-444444444444";

function createMockDb(deniedCount: number) {
  return {
    membership_access_attempts: {
      count: vi.fn().mockResolvedValue(deniedCount),
    },
    notifications: {
      upsert: vi.fn().mockResolvedValue({}),
    },
  };
}

describe("maybeTriggerRepeatedDenialAlert", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("skips querying and upserting when threshold is less than 2", async () => {
    const db = createMockDb(10);
    const triggered = await maybeTriggerRepeatedDenialAlert(db as never, {
      orgId: ORG_ID,
      branchId: BRANCH_ID,
      branchName: "Downtown",
      memberId: MEMBER_ID,
      attemptId: ATTEMPT_ID,
      threshold: 1,
      windowMinutes: 15,
    });

    expect(triggered).toBe(false);
    expect(db.membership_access_attempts.count).not.toHaveBeenCalled();
    expect(db.notifications.upsert).not.toHaveBeenCalled();
  });

  it("skips upsert when denied attempts are below threshold", async () => {
    const db = createMockDb(4);
    const triggered = await maybeTriggerRepeatedDenialAlert(db as never, {
      orgId: ORG_ID,
      branchId: BRANCH_ID,
      branchName: "Downtown",
      memberId: MEMBER_ID,
      attemptId: ATTEMPT_ID,
      threshold: 5,
      windowMinutes: 15,
    });

    expect(triggered).toBe(false);
    expect(db.membership_access_attempts.count).toHaveBeenCalledTimes(1);
    expect(db.notifications.upsert).not.toHaveBeenCalled();
  });

  it("enqueues a queued in_app notification matching notif_status_chk when threshold is reached", async () => {
    vi.useFakeTimers();
    const fixedNow = new Date("2026-12-30T21:00:00.000Z");
    vi.setSystemTime(fixedNow);
    const expectedBucket = Math.floor(fixedNow.getTime() / (15 * 60_000));
    const expectedDedupeKey = `access.repeated_denial:${ORG_ID}:${BRANCH_ID}:${MEMBER_ID}:${expectedBucket}`;

    const db = createMockDb(5);
    const triggered = await maybeTriggerRepeatedDenialAlert(db as never, {
      orgId: ORG_ID,
      branchId: BRANCH_ID,
      branchName: "Downtown Suez",
      memberId: MEMBER_ID,
      attemptId: ATTEMPT_ID,
      threshold: 5,
      windowMinutes: 15,
    });

    expect(triggered).toBe(true);
    expect(db.notifications.upsert).toHaveBeenCalledTimes(1);

    const callArg = db.notifications.upsert.mock.calls[0]?.[0];
    expect(callArg.where).toEqual({
      organization_id_dedupe_key: {
        organization_id: ORG_ID,
        dedupe_key: expectedDedupeKey,
      },
    });
    expect(callArg.create.definition_code).toBe("access.repeated_denial");
    expect(callArg.create.channel).toBe("in_app");
    expect(callArg.create.status).toBe("queued");
    expect(notificationStatusSchema.parse(callArg.create.status)).toBe("queued");
    expect(callArg.create.dedupe_key).toBe(expectedDedupeKey);
    expect(callArg.create.payload).toEqual({
      count: 5,
      branch_name: "Downtown Suez",
      window_minutes: 15,
    });
    expect(callArg.update).toEqual({});
  });

  it("uses anon bucket segment when memberId is null", async () => {
    vi.useFakeTimers();
    const fixedNow = new Date("2026-12-30T21:00:00.000Z");
    vi.setSystemTime(fixedNow);
    const expectedBucket = Math.floor(fixedNow.getTime() / (10 * 60_000));
    const expectedDedupeKey = `access.repeated_denial:${ORG_ID}:${BRANCH_ID}:anon:${expectedBucket}`;

    const db = createMockDb(3);
    const triggered = await maybeTriggerRepeatedDenialAlert(db as never, {
      orgId: ORG_ID,
      branchId: BRANCH_ID,
      branchName: "Main Branch",
      memberId: null,
      attemptId: ATTEMPT_ID,
      threshold: 3,
      windowMinutes: 10,
    });

    expect(triggered).toBe(true);
    const callArg = db.notifications.upsert.mock.calls[0]?.[0];
    expect(callArg.create.member_id).toBeNull();
    expect(callArg.create.dedupe_key).toBe(expectedDedupeKey);
    expect(callArg.create.status).toBe("queued");
  });

  it("validates allowed notification statuses against notif_status_chk", () => {
    expect(notificationStatusSchema.safeParse("queued").success).toBe(true);
    expect(notificationStatusSchema.safeParse("sent").success).toBe(true);
    expect(notificationStatusSchema.safeParse("failed").success).toBe(true);
    expect(notificationStatusSchema.safeParse("cancelled").success).toBe(true);
    expect(notificationStatusSchema.safeParse("pending").success).toBe(false);
  });
});
