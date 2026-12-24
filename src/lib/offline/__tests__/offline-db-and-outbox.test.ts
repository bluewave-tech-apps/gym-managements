import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import {
  clearUserCachesOnLogout,
  closeOfflineDb,
  getOfflineDb,
  OFFLINE_DB_NAME,
  pruneReadOnlyCaches,
} from "../db";
import {
  authEnvelopeRepo,
  memberCacheRepo,
  outboxRepo,
  syncMetaRepo,
} from "../repositories";

async function resetDb() {
  await closeOfflineDb();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(OFFLINE_DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

describe("IndexedDB Offline DB & Outbox Repositories", () => {
  afterEach(async () => {
    await resetDb();
  });

  it("initializes all expected versioned stores safely", async () => {
    const db = await getOfflineDb();
    expect(db.objectStoreNames.contains("auth_envelope")).toBe(true);
    expect(db.objectStoreNames.contains("cached_members")).toBe(true);
    expect(db.objectStoreNames.contains("cached_memberships")).toBe(true);
    expect(db.objectStoreNames.contains("cached_plans")).toBe(true);
    expect(db.objectStoreNames.contains("cached_classes")).toBe(true);
    expect(db.objectStoreNames.contains("cached_cash_shifts")).toBe(true);
    expect(db.objectStoreNames.contains("cached_settings")).toBe(true);
    expect(db.objectStoreNames.contains("local_attendance")).toBe(true);
    expect(db.objectStoreNames.contains("local_payment_intents")).toBe(true);
    expect(db.objectStoreNames.contains("outbox")).toBe(true);
    expect(db.objectStoreNames.contains("sync_conflicts")).toBe(true);
    expect(db.objectStoreNames.contains("sync_cursors")).toBe(true);
    expect(db.objectStoreNames.contains("sync_meta")).toBe(true);
  });

  it("orders eligible outbox operations by entity dependency and blocks dependents until parent syncs", async () => {
    const payOp = await outboxRepo.enqueue({
      entityType: "payment_intent",
      entityId: "pi-1",
      operationType: "CREATE",
      payload: { amountCents: 10000 },
      userId: "u1",
      orgId: "o1",
      branchId: "b1",
      deviceId: "d1",
    });

    const memberCreate = await outboxRepo.enqueue({
      entityType: "member",
      entityId: "m-local",
      operationType: "CREATE",
      payload: { firstName: "Ali", lastName: "Hassan" },
      userId: "u1",
      orgId: "o1",
      branchId: "b1",
      deviceId: "d1",
    });

    const memberUpdateDependent = await outboxRepo.enqueue({
      entityType: "member",
      entityId: "m-local",
      operationType: "UPDATE",
      payload: { primaryPhone: "01000000000" },
      dependsOnOpId: memberCreate.id,
      userId: "u1",
      orgId: "o1",
      branchId: "b1",
      deviceId: "d1",
    });

    const attendanceOp = await outboxRepo.enqueue({
      entityType: "attendance_event",
      entityId: "m-1",
      operationType: "COMMAND",
      payload: { clientEventId: "e-1" },
      userId: "u1",
      orgId: "o1",
      branchId: "b1",
      deviceId: "d1",
    });

    const eligible = await outboxRepo.getEligibleForSync({ userId: "u1", orgId: "o1" });
    expect(eligible.map((o) => o.id)).toEqual([memberCreate.id, attendanceOp.id, payOp.id]);
    expect(eligible.some((o) => o.id === memberUpdateDependent.id)).toBe(false);

    // Once parent syncs, dependent becomes eligible
    await outboxRepo.update(memberCreate.id, { status: "SYNCED" });
    const eligibleAfter = await outboxRepo.getEligibleForSync({ userId: "u1", orgId: "o1" });
    expect(eligibleAfter[0]?.id).toBe(memberUpdateDependent.id);
  });

  it("never retries permanent errors and resets stuck PROCESSING operations safely", async () => {
    const permanent = await outboxRepo.enqueue({
      entityType: "member",
      entityId: "m-perm",
      operationType: "UPDATE",
      payload: { firstName: "Test" },
      userId: "u1",
      orgId: "o1",
      branchId: "b1",
      deviceId: "d1",
    });
    await outboxRepo.update(permanent.id, {
      status: "FAILED",
      isPermanentError: true,
      lastErrorCode: "FORBIDDEN",
    });
    expect(await outboxRepo.resetForManualRetry(permanent.id)).toBeNull();

    const stuck = await outboxRepo.enqueue({
      entityType: "attendance_event",
      entityId: "ev-stuck",
      operationType: "COMMAND",
      payload: { clientEventId: "ev-stuck" },
      userId: "u1",
      orgId: "o1",
      branchId: "b1",
      deviceId: "d1",
    });
    await outboxRepo.update(stuck.id, { status: "PROCESSING" });
    await outboxRepo.resetStuckProcessing();
    const recovered = await outboxRepo.get(stuck.id);
    expect(recovered?.status).toBe("PENDING");
  });

  it("prunes read-only caches without ever discarding pending outbox operations", async () => {
    await memberCacheRepo.upsertMany([
      {
        id: "m1",
        organizationId: "o1",
        branchId: "b1",
        memberNumber: "MEM-001",
        fullName: "Sara Ahmed",
        phone: "01011112222",
        email: "sara@example.com",
        status: "active",
        activeSubscriptionStatus: "active",
        activeSubscriptionEndDate: "2027-01-01",
        activePlanName: "Gold",
        photoUrl: null,
        updatedAt: new Date().toISOString(),
        cachedAt: new Date().toISOString(),
      },
    ]);

    const pending = await outboxRepo.enqueue({
      entityType: "attendance_event",
      entityId: "m1",
      operationType: "COMMAND",
      payload: { clientEventId: "c1" },
      userId: "u1",
      orgId: "o1",
      branchId: "b1",
      deviceId: "d1",
    });

    await pruneReadOnlyCaches();
    expect(await memberCacheRepo.getById("m1")).toBeUndefined();
    expect((await outboxRepo.get(pending.id))?.status).toBe("PENDING");
  });

  it("clears auth envelope and cached data on logout while preserving pending outbox when requested", async () => {
    await authEnvelopeRepo.save({
      userId: "u1",
      email: "staff@gym.test",
      fullName: "Staff User",
      orgId: "o1",
      orgName: "Main Gym",
      activeBranchId: "b1",
      accountStatus: "active",
      mfaRequired: false,
      permissions: ["members.view"],
      screens: [],
      branches: [],
      isPlatformAdmin: false,
      lastVerifiedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    await memberCacheRepo.upsertMany([
      {
        id: "m2",
        organizationId: "o1",
        branchId: "b1",
        memberNumber: "MEM-002",
        fullName: "Omar Ali",
        phone: null,
        email: null,
        status: "active",
        activeSubscriptionStatus: null,
        activeSubscriptionEndDate: null,
        activePlanName: null,
        photoUrl: null,
        updatedAt: new Date().toISOString(),
        cachedAt: new Date().toISOString(),
      },
    ]);
    const pending = await outboxRepo.enqueue({
      entityType: "payment_intent",
      entityId: "pi-2",
      operationType: "CREATE",
      payload: { amountCents: 5000 },
      userId: "u1",
      orgId: "o1",
      branchId: "b1",
      deviceId: "d1",
    });

    await clearUserCachesOnLogout({ userId: "u1", preservePendingOutbox: true });
    expect(await authEnvelopeRepo.get("u1")).toBeUndefined();
    expect(await memberCacheRepo.getById("m2")).toBeUndefined();
    expect((await outboxRepo.get(pending.id))?.status).toBe("PENDING");
  });

  it("persists and reuses stable deviceId in sync_meta", async () => {
    const first = await syncMetaRepo.getOrCreateDeviceId();
    const second = await syncMetaRepo.getOrCreateDeviceId();
    expect(first).toBe(second);
    expect(first.length).toBeGreaterThanOrEqual(8);
  });
});
