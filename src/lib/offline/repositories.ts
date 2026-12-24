import { getOfflineDb, isQuotaExceededError, pruneReadOnlyCaches } from "./db";
import {
  decryptOfflineJson,
  decryptOfflineString,
  encryptOfflineJson,
  encryptOfflineString,
} from "./crypto";
import type {
  CachedBranchRecord,
  CachedCashShiftRecord,
  CachedClassItemRecord,
  CachedMemberRecord,
  CachedMembershipRecord,
  CachedPlanRecord,
  CachedSessionEnvelope,
  CachedSettingsRecord,
  LocalAttendanceRecord,
  LocalPaymentIntentRecord,
  SyncConflictRecord,
  SyncCursorRecord,
  SyncEntityType,
  SyncOperationRecord,
  SyncOperationType,
  SyncStatus,
} from "./types";

const ENTITY_DEPENDENCY_RANK: Record<SyncEntityType, number> = {
  member: 1,
  membership: 2,
  plan: 2,
  branch: 2,
  facility: 2,
  settings: 2,
  cash_shift: 3,
  class_schedule: 3,
  class_session: 3,
  attendance_event: 4,
  payment_intent: 5,
};

function generateUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
    bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  throw new Error("Cryptographically secure random generator is unavailable in this environment.");
}

async function safeCacheWrite(fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    if (isQuotaExceededError(err)) {
      await pruneReadOnlyCaches();
      try {
        await fn();
      } catch {
        // Drop read-only cache write gracefully; NEVER throw and disrupt outbox
      }
      return;
    }
    throw err;
  }
}

export const authEnvelopeRepo = {
  async save(envelope: CachedSessionEnvelope): Promise<void> {
    const db = await getOfflineDb();
    await db.put("auth_envelope", envelope);
  },
  async get(userId: string): Promise<CachedSessionEnvelope | undefined> {
    const db = await getOfflineDb();
    return db.get("auth_envelope", userId);
  },
  async getLatest(): Promise<CachedSessionEnvelope | null> {
    const db = await getOfflineDb();
    const all = await db.getAll("auth_envelope");
    if (all.length === 0) return null;
    all.sort((a, b) => b.lastVerifiedAt.localeCompare(a.lastVerifiedAt));
    return all[0] ?? null;
  },
  async clear(): Promise<void> {
    const db = await getOfflineDb();
    await db.clear("auth_envelope");
  },
};

export const memberCacheRepo = {
  async upsertMany(records: CachedMemberRecord[]): Promise<void> {
    if (records.length === 0) return;
    await safeCacheWrite(async () => {
      const db = await getOfflineDb();
      const tx = db.transaction("cached_members", "readwrite");
      await Promise.all([...records.map((r) => tx.store.put(r)), tx.done]);
    });
  },
  async getById(id: string): Promise<CachedMemberRecord | undefined> {
    const db = await getOfflineDb();
    return db.get("cached_members", id);
  },
  async search(params: {
    organizationId: string;
    branchId?: string | null;
    query?: string;
    limit?: number;
  }): Promise<CachedMemberRecord[]> {
    const db = await getOfflineDb();
    const all = await db.getAllFromIndex("cached_members", "by_org", params.organizationId);
    const q = (params.query ?? "").trim().toLowerCase();
    const limit = params.limit ?? 50;

    return all
      .filter((m) => {
        if (params.branchId && m.branchId && m.branchId !== params.branchId) return false;
        if (!q) return true;
        return (
          m.fullName.toLowerCase().includes(q) ||
          m.memberNumber.toLowerCase().includes(q) ||
          (m.phone ?? "").toLowerCase().includes(q) ||
          (m.email ?? "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit);
  },
};

export const membershipCacheRepo = {
  async upsertMany(records: CachedMembershipRecord[]): Promise<void> {
    if (records.length === 0) return;
    await safeCacheWrite(async () => {
      const db = await getOfflineDb();
      const tx = db.transaction("cached_memberships", "readwrite");
      await Promise.all([...records.map((r) => tx.store.put(r)), tx.done]);
    });
  },
  async listByMember(memberId: string): Promise<CachedMembershipRecord[]> {
    const db = await getOfflineDb();
    return db.getAllFromIndex("cached_memberships", "by_member", memberId);
  },
  async upsertPlans(plans: CachedPlanRecord[]): Promise<void> {
    if (plans.length === 0) return;
    await safeCacheWrite(async () => {
      const db = await getOfflineDb();
      const tx = db.transaction("cached_plans", "readwrite");
      await Promise.all([...plans.map((p) => tx.store.put(p)), tx.done]);
    });
  },
  async listPlans(organizationId: string): Promise<CachedPlanRecord[]> {
    const db = await getOfflineDb();
    return db.getAllFromIndex("cached_plans", "by_org", organizationId);
  },
};

export const scheduleCacheRepo = {
  async upsertMany(items: CachedClassItemRecord[]): Promise<void> {
    if (items.length === 0) return;
    await safeCacheWrite(async () => {
      const db = await getOfflineDb();
      const tx = db.transaction("cached_classes", "readwrite");
      await Promise.all([...items.map((i) => tx.store.put(i)), tx.done]);
    });
  },
  async list(params: { organizationId: string; branchId?: string | null }): Promise<CachedClassItemRecord[]> {
    const db = await getOfflineDb();
    const all = await db.getAllFromIndex("cached_classes", "by_org", params.organizationId);
    return all
      .filter((i) => !params.branchId || !i.branchId || i.branchId === params.branchId)
      .sort((a, b) => (a.startsAt ?? "").localeCompare(b.startsAt ?? ""));
  },
};

export const branchCacheRepo = {
  async upsertMany(items: CachedBranchRecord[]): Promise<void> {
    if (items.length === 0) return;
    await safeCacheWrite(async () => {
      const db = await getOfflineDb();
      const tx = db.transaction("cached_branches", "readwrite");
      await Promise.all([...items.map((i) => tx.store.put(i)), tx.done]);
    });
  },
  async list(organizationId: string): Promise<CachedBranchRecord[]> {
    const db = await getOfflineDb();
    return db.getAllFromIndex("cached_branches", "by_org", organizationId);
  },
};

export const cashCacheRepo = {
  async upsertShifts(items: CachedCashShiftRecord[]): Promise<void> {
    if (items.length === 0) return;
    await safeCacheWrite(async () => {
      const db = await getOfflineDb();
      const tx = db.transaction("cached_cash_shifts", "readwrite");
      await Promise.all([...items.map((i) => tx.store.put(i)), tx.done]);
    });
  },
  async listShifts(organizationId: string, branchId?: string | null): Promise<CachedCashShiftRecord[]> {
    const db = await getOfflineDb();
    const all = await db.getAllFromIndex("cached_cash_shifts", "by_org", organizationId);
    return all.filter((s) => !branchId || s.branchId === branchId);
  },
};

export const settingsCacheRepo = {
  async upsertMany(items: CachedSettingsRecord[]): Promise<void> {
    if (items.length === 0) return;
    await safeCacheWrite(async () => {
      const db = await getOfflineDb();
      const tx = db.transaction("cached_settings", "readwrite");
      await Promise.all([...items.map((i) => tx.store.put(i)), tx.done]);
    });
  },
  async list(organizationId: string): Promise<CachedSettingsRecord[]> {
    const db = await getOfflineDb();
    return db.getAllFromIndex("cached_settings", "by_org", organizationId);
  },
};

export const attendanceLocalRepo = {
  async put(record: LocalAttendanceRecord): Promise<void> {
    const db = await getOfflineDb();
    const encrypted: LocalAttendanceRecord = {
      ...record,
      qrToken: record.qrToken ? await encryptOfflineString(record.qrToken) : null,
    };
    await db.put("local_attendance", encrypted);
  },
  async get(clientEventId: string): Promise<LocalAttendanceRecord | undefined> {
    const db = await getOfflineDb();
    const row = await db.get("local_attendance", clientEventId);
    if (!row) return undefined;
    return {
      ...row,
      qrToken: row.qrToken ? await decryptOfflineString(row.qrToken) : null,
    };
  },
  async listRecent(organizationId: string, limit = 50): Promise<LocalAttendanceRecord[]> {
    const db = await getOfflineDb();
    const all = await db.getAllFromIndex("local_attendance", "by_org", organizationId);
    const sliced = all
      .sort((a, b) => b.deviceCapturedAt.localeCompare(a.deviceCapturedAt))
      .slice(0, limit);
    return Promise.all(
      sliced.map(async (row) => ({
        ...row,
        qrToken: row.qrToken ? await decryptOfflineString(row.qrToken) : null,
      })),
    );
  },
  async updateStatus(
    clientEventId: string,
    patch: Partial<
      Pick<LocalAttendanceRecord, "syncStatus" | "verificationState" | "serverTimestamp" | "serverMessage">
    >,
  ): Promise<void> {
    const db = await getOfflineDb();
    const existing = await db.get("local_attendance", clientEventId);
    if (!existing) return;
    await db.put("local_attendance", { ...existing, ...patch });
  },
};

export const paymentIntentLocalRepo = {
  async put(record: LocalPaymentIntentRecord): Promise<void> {
    const db = await getOfflineDb();
    const encrypted: LocalPaymentIntentRecord = {
      ...record,
      transferReference: record.transferReference
        ? await encryptOfflineString(record.transferReference)
        : null,
    };
    await db.put("local_payment_intents", encrypted);
  },
  async get(clientIntentId: string): Promise<LocalPaymentIntentRecord | undefined> {
    const db = await getOfflineDb();
    const row = await db.get("local_payment_intents", clientIntentId);
    if (!row) return undefined;
    return {
      ...row,
      transferReference: row.transferReference
        ? await decryptOfflineString(row.transferReference)
        : null,
    };
  },
  async list(organizationId: string): Promise<LocalPaymentIntentRecord[]> {
    const db = await getOfflineDb();
    const all = await db.getAllFromIndex("local_payment_intents", "by_org", organizationId);
    const sorted = all.sort((a, b) => b.clientCapturedAt.localeCompare(a.clientCapturedAt));
    return Promise.all(
      sorted.map(async (row) => ({
        ...row,
        transferReference: row.transferReference
          ? await decryptOfflineString(row.transferReference)
          : null,
      })),
    );
  },
  async updateStatus(
    clientIntentId: string,
    patch: Partial<Pick<LocalPaymentIntentRecord, "status" | "serverReceivedAt" | "serverMessage">>,
  ): Promise<void> {
    const db = await getOfflineDb();
    const existing = await db.get("local_payment_intents", clientIntentId);
    if (!existing) return;
    await db.put("local_payment_intents", { ...existing, ...patch });
  },
};

export interface EnqueueOperationInput {
  id?: string;
  idempotencyKey?: string;
  entityType: SyncEntityType;
  entityId: string;
  operationType: SyncOperationType;
  payload: Record<string, unknown>;
  baseSnapshot?: Record<string, unknown> | null;
  userId: string;
  orgId: string;
  branchId: string | null;
  deviceId: string;
  maxRetries?: number;
  dependsOnOpId?: string | null;
}

export const outboxRepo = {
  async enqueue(input: EnqueueOperationInput): Promise<SyncOperationRecord> {
    const db = await getOfflineDb();
    const id = input.id ?? generateUuid();
    const now = new Date().toISOString();
    const record: SyncOperationRecord = {
      id,
      idempotencyKey: input.idempotencyKey ?? `${input.entityType}:${input.entityId}:${id}`,
      entityType: input.entityType,
      entityId: input.entityId,
      operationType: input.operationType,
      payload: input.payload,
      baseSnapshot: input.baseSnapshot ?? null,
      userId: input.userId,
      orgId: input.orgId,
      branchId: input.branchId,
      deviceId: input.deviceId,
      clientCapturedAt: now,
      serverTimestamp: null,
      status: "PENDING",
      retryCount: 0,
      maxRetries: input.maxRetries ?? 5,
      nextRetryAt: null,
      lastError: null,
      lastErrorCode: null,
      isPermanentError: false,
      schemaVersion: 1,
      dependsOnOpId: input.dependsOnOpId ?? null,
      resultEntityId: null,
      updatedAt: now,
    };
    const storedRecord: SyncOperationRecord = {
      ...record,
      payload: (await encryptOfflineJson(record.payload)) as Record<string, unknown>,
      baseSnapshot: record.baseSnapshot
        ? ((await encryptOfflineJson(record.baseSnapshot)) as Record<string, unknown>)
        : null,
    };
    await db.put("outbox", storedRecord);
    return record;
  },

  async get(id: string): Promise<SyncOperationRecord | undefined> {
    const db = await getOfflineDb();
    const row = await db.get("outbox", id);
    if (!row) return undefined;
    return {
      ...row,
      payload: (await decryptOfflineJson(row.payload)) ?? {},
      baseSnapshot: row.baseSnapshot ? await decryptOfflineJson(row.baseSnapshot) : null,
    };
  },

  async listByOrg(orgId: string): Promise<SyncOperationRecord[]> {
    const db = await getOfflineDb();
    const all = await db.getAllFromIndex("outbox", "by_org", orgId);
    const sorted = all.sort((a, b) => b.clientCapturedAt.localeCompare(a.clientCapturedAt));
    return Promise.all(
      sorted.map(async (row) => ({
        ...row,
        payload: (await decryptOfflineJson(row.payload)) ?? {},
        baseSnapshot: row.baseSnapshot ? await decryptOfflineJson(row.baseSnapshot) : null,
      })),
    );
  },

  async getEligibleForSync(params: {
    userId: string;
    orgId: string;
    nowMs?: number;
    limit?: number;
  }): Promise<SyncOperationRecord[]> {
    const db = await getOfflineDb();
    const nowMs = params.nowMs ?? Date.now();
    const limit = params.limit ?? 25;
    const all = await db.getAllFromIndex("outbox", "by_user", params.userId);
    const syncedIds = new Set(all.filter((op) => op.status === "SYNCED").map((op) => op.id));

    const eligible = all
      .filter((op) => {
        if (op.orgId !== params.orgId) return false;
        if (op.isPermanentError) return false;
        if (op.status !== "PENDING" && op.status !== "FAILED") return false;
        if (op.status === "FAILED" && op.retryCount >= op.maxRetries) return false;
        if (op.nextRetryAt !== null && op.nextRetryAt > nowMs) return false;
        if (op.dependsOnOpId && !syncedIds.has(op.dependsOnOpId)) return false;
        return true;
      })
      .sort((a, b) => {
        const rankDiff = ENTITY_DEPENDENCY_RANK[a.entityType] - ENTITY_DEPENDENCY_RANK[b.entityType];
        if (rankDiff !== 0) return rankDiff;
        const opDiff =
          (a.operationType === "CREATE" ? 0 : 1) - (b.operationType === "CREATE" ? 0 : 1);
        if (opDiff !== 0) return opDiff;
        return a.clientCapturedAt.localeCompare(b.clientCapturedAt);
      })
      .slice(0, limit);

    return Promise.all(
      eligible.map(async (row) => ({
        ...row,
        payload: (await decryptOfflineJson(row.payload)) ?? {},
        baseSnapshot: row.baseSnapshot ? await decryptOfflineJson(row.baseSnapshot) : null,
      })),
    );
  },

  async update(
    id: string,
    patch: Partial<SyncOperationRecord>,
  ): Promise<SyncOperationRecord | null> {
    const db = await getOfflineDb();
    const existing = await db.get("outbox", id);
    if (!existing) return null;
    const encryptedPatch: Partial<SyncOperationRecord> = { ...patch };
    if (patch.payload !== undefined) {
      encryptedPatch.payload = (await encryptOfflineJson(patch.payload)) as Record<string, unknown>;
    }
    if (patch.baseSnapshot !== undefined) {
      encryptedPatch.baseSnapshot = patch.baseSnapshot
        ? ((await encryptOfflineJson(patch.baseSnapshot)) as Record<string, unknown>)
        : null;
    }
    const updated: SyncOperationRecord = {
      ...existing,
      ...encryptedPatch,
      updatedAt: new Date().toISOString(),
    };
    await db.put("outbox", updated);
    return {
      ...updated,
      payload: (await decryptOfflineJson(updated.payload)) ?? {},
      baseSnapshot: updated.baseSnapshot ? await decryptOfflineJson(updated.baseSnapshot) : null,
    };
  },

  async resetForManualRetry(id: string): Promise<SyncOperationRecord | null> {
    const db = await getOfflineDb();
    const existing = await db.get("outbox", id);
    if (!existing || existing.status === "SYNCED" || existing.isPermanentError) return null;
    const updated: SyncOperationRecord = {
      ...existing,
      status: "PENDING",
      retryCount: 0,
      nextRetryAt: null,
      lastError: null,
      lastErrorCode: null,
      updatedAt: new Date().toISOString(),
    };
    await db.put("outbox", updated);
    return updated;
  },

  async countSummary(userId: string, orgId: string): Promise<{
    pending: number;
    processing: number;
    failed: number;
    conflict: number;
    review: number;
    synced: number;
    rejected: number;
  }> {
    const db = await getOfflineDb();
    const all = await db.getAllFromIndex("outbox", "by_user", userId);
    const scoped = all.filter((op) => op.orgId === orgId);
    const counts = {
      pending: 0,
      processing: 0,
      failed: 0,
      conflict: 0,
      review: 0,
      synced: 0,
      rejected: 0,
    };
    for (const op of scoped) {
      if (op.status === "PENDING") counts.pending++;
      else if (op.status === "PROCESSING") counts.processing++;
      else if (op.status === "FAILED") counts.failed++;
      else if (op.status === "CONFLICT") counts.conflict++;
      else if (op.status === "REQUIRES_REVIEW") counts.review++;
      else if (op.status === "SYNCED") counts.synced++;
      else if (op.status === "REJECTED") counts.rejected++;
    }
    return counts;
  },

  async resetStuckProcessing(): Promise<void> {
    const db = await getOfflineDb();
    const processing = await db.getAllFromIndex("outbox", "by_status", "PROCESSING");
    if (processing.length === 0) return;
    const tx = db.transaction("outbox", "readwrite");
    const now = new Date().toISOString();
    for (const op of processing) {
      await tx.store.put({ ...op, status: "PENDING" as SyncStatus, updatedAt: now });
    }
    await tx.done;
  },
};

export const conflictCacheRepo = {
  async upsertMany(items: SyncConflictRecord[]): Promise<void> {
    if (items.length === 0) return;
    const encrypted = await Promise.all(
      items.map(async (item) => ({
        ...item,
        localSnapshot: (await encryptOfflineJson(item.localSnapshot)) as SyncConflictRecord["localSnapshot"],
        serverSnapshot: (await encryptOfflineJson(item.serverSnapshot)) as SyncConflictRecord["serverSnapshot"],
        baseSnapshot: (await encryptOfflineJson(item.baseSnapshot)) as SyncConflictRecord["baseSnapshot"],
      })),
    );
    const db = await getOfflineDb();
    const tx = db.transaction("sync_conflicts", "readwrite");
    await Promise.all([...encrypted.map((i) => tx.store.put(i)), tx.done]);
  },
  async list(organizationId: string): Promise<SyncConflictRecord[]> {
    const db = await getOfflineDb();
    const all = await db.getAllFromIndex("sync_conflicts", "by_org", organizationId);
    const sorted = all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return Promise.all(
      sorted.map(async (item) => ({
        ...item,
        localSnapshot: (await decryptOfflineJson(item.localSnapshot)) ?? item.localSnapshot,
        serverSnapshot: (await decryptOfflineJson(item.serverSnapshot)) ?? item.serverSnapshot,
        baseSnapshot: (await decryptOfflineJson(item.baseSnapshot)) ?? item.baseSnapshot,
      })),
    );
  },
};

export const syncCursorRepo = {
  async get(cursorKey: string): Promise<SyncCursorRecord | undefined> {
    const db = await getOfflineDb();
    return db.get("sync_cursors", cursorKey);
  },
  async put(record: SyncCursorRecord): Promise<void> {
    const db = await getOfflineDb();
    await db.put("sync_cursors", record);
  },
};

export const syncMetaRepo = {
  async get(key: string): Promise<string | number | boolean | null> {
    const db = await getOfflineDb();
    const row = await db.get("sync_meta", key);
    return row?.value ?? null;
  },
  async set(key: string, value: string | number | boolean | null): Promise<void> {
    const db = await getOfflineDb();
    await db.put("sync_meta", { key, value, updatedAt: new Date().toISOString() });
  },
  async getOrCreateDeviceId(): Promise<string> {
    const existing = await this.get("device_id");
    if (typeof existing === "string" && existing.length >= 8) return existing;
    const created = generateUuid();
    await this.set("device_id", created);
    return created;
  },
};
