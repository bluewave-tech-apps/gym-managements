import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { destroyOfflineCryptoKey } from "./crypto";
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
  StorageEstimateInfo,
  SyncConflictRecord,
  SyncCursorRecord,
  SyncMetaRecord,
  SyncOperationRecord,
} from "./types";

export const OFFLINE_DB_NAME = "gym-management-offline";
export const OFFLINE_DB_VERSION = 1;

export interface GymOfflineDBSchema extends DBSchema {
  auth_envelope: {
    key: string;
    value: CachedSessionEnvelope;
  };
  cached_members: {
    key: string;
    value: CachedMemberRecord;
    indexes: {
      by_org: string;
      by_branch: string;
      by_member_number: string;
      by_phone: string;
      by_cached_at: string;
    };
  };
  cached_memberships: {
    key: string;
    value: CachedMembershipRecord;
    indexes: {
      by_org: string;
      by_member: string;
      by_status: string;
    };
  };
  cached_plans: {
    key: string;
    value: CachedPlanRecord;
    indexes: {
      by_org: string;
    };
  };
  cached_classes: {
    key: string;
    value: CachedClassItemRecord;
    indexes: {
      by_org: string;
      by_branch: string;
      by_starts_at: string;
    };
  };
  cached_branches: {
    key: string;
    value: CachedBranchRecord;
    indexes: {
      by_org: string;
    };
  };
  cached_cash_shifts: {
    key: string;
    value: CachedCashShiftRecord;
    indexes: {
      by_org: string;
      by_branch: string;
    };
  };
  cached_settings: {
    key: string;
    value: CachedSettingsRecord;
    indexes: {
      by_org: string;
    };
  };
  local_attendance: {
    key: string;
    value: LocalAttendanceRecord;
    indexes: {
      by_org: string;
      by_branch: string;
      by_user: string;
      by_status: string;
      by_captured_at: string;
    };
  };
  local_payment_intents: {
    key: string;
    value: LocalPaymentIntentRecord;
    indexes: {
      by_org: string;
      by_branch: string;
      by_user: string;
      by_status: string;
    };
  };
  outbox: {
    key: string;
    value: SyncOperationRecord;
    indexes: {
      by_status: string;
      by_user: string;
      by_org: string;
      by_idempotency_key: string;
      by_entity: string;
      by_captured_at: string;
    };
  };
  sync_conflicts: {
    key: string;
    value: SyncConflictRecord;
    indexes: {
      by_org: string;
      by_status: string;
    };
  };
  sync_cursors: {
    key: string;
    value: SyncCursorRecord;
    indexes: {
      by_entity: string;
    };
  };
  sync_meta: {
    key: string;
    value: SyncMetaRecord;
  };
}

let dbPromise: Promise<IDBPDatabase<GymOfflineDBSchema>> | null = null;

/**
 * Versioned IndexedDB upgrade handler.
 * Safety invariant: future schema upgrades MUST be additive and preserve
 * `outbox`, `local_attendance`, and `local_payment_intents` intact.
 */
export function upgradeOfflineDb(
  db: IDBPDatabase<GymOfflineDBSchema>,
  oldVersion: number,
): void {
  if (oldVersion < 1) {
    db.createObjectStore("auth_envelope", { keyPath: "userId" });

    const members = db.createObjectStore("cached_members", { keyPath: "id" });
    members.createIndex("by_org", "organizationId");
    members.createIndex("by_branch", "branchId");
    members.createIndex("by_member_number", "memberNumber");
    members.createIndex("by_phone", "phone");
    members.createIndex("by_cached_at", "cachedAt");

    const memberships = db.createObjectStore("cached_memberships", { keyPath: "id" });
    memberships.createIndex("by_org", "organizationId");
    memberships.createIndex("by_member", "memberId");
    memberships.createIndex("by_status", "status");

    const plans = db.createObjectStore("cached_plans", { keyPath: "id" });
    plans.createIndex("by_org", "organizationId");

    const classes = db.createObjectStore("cached_classes", { keyPath: "id" });
    classes.createIndex("by_org", "organizationId");
    classes.createIndex("by_branch", "branchId");
    classes.createIndex("by_starts_at", "startsAt");

    const branches = db.createObjectStore("cached_branches", { keyPath: "id" });
    branches.createIndex("by_org", "organizationId");

    const shifts = db.createObjectStore("cached_cash_shifts", { keyPath: "id" });
    shifts.createIndex("by_org", "organizationId");
    shifts.createIndex("by_branch", "branchId");

    const settings = db.createObjectStore("cached_settings", { keyPath: "scopeKey" });
    settings.createIndex("by_org", "organizationId");

    const attendance = db.createObjectStore("local_attendance", { keyPath: "clientEventId" });
    attendance.createIndex("by_org", "organizationId");
    attendance.createIndex("by_branch", "branchId");
    attendance.createIndex("by_user", "userId");
    attendance.createIndex("by_status", "syncStatus");
    attendance.createIndex("by_captured_at", "deviceCapturedAt");

    const intents = db.createObjectStore("local_payment_intents", { keyPath: "clientIntentId" });
    intents.createIndex("by_org", "organizationId");
    intents.createIndex("by_branch", "branchId");
    intents.createIndex("by_user", "userId");
    intents.createIndex("by_status", "status");

    const outbox = db.createObjectStore("outbox", { keyPath: "id" });
    outbox.createIndex("by_status", "status");
    outbox.createIndex("by_user", "userId");
    outbox.createIndex("by_org", "orgId");
    outbox.createIndex("by_idempotency_key", "idempotencyKey", { unique: true });
    outbox.createIndex("by_entity", "entityId");
    outbox.createIndex("by_captured_at", "clientCapturedAt");

    const conflicts = db.createObjectStore("sync_conflicts", { keyPath: "id" });
    conflicts.createIndex("by_org", "organizationId");
    conflicts.createIndex("by_status", "resolutionStatus");

    const cursors = db.createObjectStore("sync_cursors", { keyPath: "cursorKey" });
    cursors.createIndex("by_entity", "entityType");

    db.createObjectStore("sync_meta", { keyPath: "key" });
  }
}

export async function getOfflineDb(): Promise<IDBPDatabase<GymOfflineDBSchema>> {
  if (typeof indexedDB === "undefined") {
    throw new Error("IndexedDB is not available in this environment.");
  }
  if (!dbPromise) {
    dbPromise = openDB<GymOfflineDBSchema>(OFFLINE_DB_NAME, OFFLINE_DB_VERSION, {
      upgrade(db, oldVersion) {
        upgradeOfflineDb(db, oldVersion);
      },
      blocked() {
        console.warn("[offline-db] Database upgrade blocked by another open tab.");
      },
      blocking() {
        // Gracefully close so another tab can complete upgrade safely
        void dbPromise?.then((db) => db.close());
        dbPromise = null;
      },
      terminated() {
        dbPromise = null;
      },
    });
  }
  return dbPromise;
}

/** Used in tests and clean teardown. */
export async function closeOfflineDb(): Promise<void> {
  if (!dbPromise) return;
  const db = await dbPromise;
  db.close();
  dbPromise = null;
}

/** Inspect browser storage usage safely. */
export async function getStorageEstimate(): Promise<StorageEstimateInfo> {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) {
    return { usageBytes: 0, quotaBytes: 0, percentUsed: 0 };
  }
  try {
    const estimate = await navigator.storage.estimate();
    const usageBytes = estimate.usage ?? 0;
    const quotaBytes = estimate.quota ?? 0;
    const percentUsed = quotaBytes > 0 ? Math.min(100, Math.round((usageBytes / quotaBytes) * 100)) : 0;
    return { usageBytes, quotaBytes, percentUsed };
  } catch {
    return { usageBytes: 0, quotaBytes: 0, percentUsed: 0 };
  }
}

export function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: string }).name ?? "";
  return name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED";
}

/**
 * Evicts read-only cached server snapshots when storage quota is tight.
 * NEVER touches `outbox`, `local_attendance`, `local_payment_intents`, or `sync_conflicts`.
 */
export async function pruneReadOnlyCaches(): Promise<void> {
  const db = await getOfflineDb();
  const tx = db.transaction(
    ["cached_members", "cached_memberships", "cached_classes", "sync_cursors"],
    "readwrite",
  );
  await Promise.all([
    tx.objectStore("cached_members").clear(),
    tx.objectStore("cached_memberships").clear(),
    tx.objectStore("cached_classes").clear(),
    tx.objectStore("sync_cursors").clear(),
    tx.done,
  ]);
}

/**
 * Clears user-specific read caches, auth envelope, synced outbox records,
 * conflict snapshots, and (unless preserving unsynced pending work on offline
 * logout) all local attendance/payment queues and the Web Crypto AES-GCM key.
 */
export async function clearUserCachesOnLogout(options: {
  userId?: string;
  preservePendingOutbox?: boolean;
}): Promise<void> {
  const db = await getOfflineDb();
  const storesToClear: Array<
    | "auth_envelope"
    | "cached_members"
    | "cached_memberships"
    | "cached_plans"
    | "cached_classes"
    | "cached_branches"
    | "cached_cash_shifts"
    | "cached_settings"
    | "sync_cursors"
    | "sync_conflicts"
    | "sync_meta"
  > = [
    "auth_envelope",
    "cached_members",
    "cached_memberships",
    "cached_plans",
    "cached_classes",
    "cached_branches",
    "cached_cash_shifts",
    "cached_settings",
    "sync_cursors",
    "sync_conflicts",
    "sync_meta",
  ];

  const tx = db.transaction(storesToClear, "readwrite");
  await Promise.all([...storesToClear.map((s) => tx.objectStore(s).clear()), tx.done]);

  const queueTx = db.transaction(["outbox", "local_attendance", "local_payment_intents"], "readwrite");
  const outboxStore = queueTx.objectStore("outbox");
  const attStore = queueTx.objectStore("local_attendance");
  const payStore = queueTx.objectStore("local_payment_intents");

  if (!options.preservePendingOutbox) {
    // Full logout / clean sign-out: remove all local PII, QR tokens, and payment intents
    await Promise.all([outboxStore.clear(), attStore.clear(), payStore.clear(), queueTx.done]);
    await destroyOfflineCryptoKey();
    return;
  }

  // Preserving strictly unsynced pending ops — still purge SYNCED/REJECTED records containing PII
  let outCursor = await outboxStore.openCursor();
  while (outCursor) {
    const status = outCursor.value.status;
    const isTerminal = status === "SYNCED" || status === "REJECTED";
    const isForeignUser = Boolean(options.userId && outCursor.value.userId !== options.userId);
    if (isTerminal || isForeignUser) {
      await outCursor.delete();
    }
    outCursor = await outCursor.continue();
  }

  let attCursor = await attStore.openCursor();
  while (attCursor) {
    const isSynced = attCursor.value.syncStatus === "SYNCED" || attCursor.value.syncStatus === "REJECTED";
    const isForeignUser = Boolean(options.userId && attCursor.value.userId !== options.userId);
    if (isSynced || isForeignUser) {
      await attCursor.delete();
    }
    attCursor = await attCursor.continue();
  }

  let payCursor = await payStore.openCursor();
  while (payCursor) {
    const isTerminal =
      payCursor.value.status === "VERIFIED" || payCursor.value.status === "REJECTED";
    const isForeignUser = Boolean(options.userId && payCursor.value.userId !== options.userId);
    if (isTerminal || isForeignUser) {
      await payCursor.delete();
    }
    payCursor = await payCursor.continue();
  }

  await queueTx.done;
}
