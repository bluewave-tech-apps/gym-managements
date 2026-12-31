import { clientEnv } from "@/config/env";
import { requestBackgroundSync } from "@/lib/pwa/register-sw";
import { patchSyncState, syncStore } from "@/stores/sync-store";
import { classifySyncError, computeRetryDelayMs } from "./backoff";
import { getStorageEstimate } from "./db";
import {
  attendanceLocalRepo,
  branchCacheRepo,
  cashCacheRepo,
  conflictCacheRepo,
  memberCacheRepo,
  membershipCacheRepo,
  outboxRepo,
  paymentIntentLocalRepo,
  scheduleCacheRepo,
  settingsCacheRepo,
  syncCursorRepo,
  syncMetaRepo,
} from "./repositories";
import type { SyncPushItemResult } from "@/server/sync/schemas";
import type {
  CachedBranchRecord,
  CachedCashShiftRecord,
  CachedClassItemRecord,
  CachedMemberRecord,
  CachedMembershipRecord,
  CachedPlanRecord,
  CachedSettingsRecord,
  SyncConflictRecord,
} from "./types";

const SYNC_TIMEOUT_MS = 15_000;
const HEALTH_TIMEOUT_MS = 4_000;
const AUTO_INTERVAL_MS = 60_000;

interface SyncPullResponse {
  success: boolean;
  serverTimestamp: string;
  members?: CachedMemberRecord[];
  memberships?: CachedMembershipRecord[];
  plans?: CachedPlanRecord[];
  classes?: CachedClassItemRecord[];
  branches?: CachedBranchRecord[];
  cashShifts?: CachedCashShiftRecord[];
  settings?: CachedSettingsRecord[];
  conflicts?: SyncConflictRecord[];
  cursors?: Record<string, string>;
}

function detectPlatform(): "web" | "android_pwa" | "ios_pwa" | "desktop_pwa" | "tablet_pwa" {
  if (typeof window === "undefined") return "web";
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const standalone =
    window.matchMedia?.("(display-mode: standalone)").matches === true || nav.standalone === true;
  const ua = nav.userAgent || "";
  if (standalone) {
    if (/iPad|iPhone|iPod/.test(ua)) return "ios_pwa";
    if (/Android/i.test(ua)) return "android_pwa";
    return "desktop_pwa";
  }
  return "web";
}

async function fetchJsonWithTimeout<T>(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<{ status: number; data: T | null; networkError: boolean }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      credentials: "same-origin",
      signal: controller.signal,
    });
    const text = await res.text();
    let data: T | null = null;
    if (text) {
      try {
        data = JSON.parse(text) as T;
      } catch {
        data = null;
      }
    }
    return { status: res.status, data, networkError: false };
  } catch {
    return { status: 0, data: null, networkError: true };
  } finally {
    clearTimeout(timer);
  }
}

class SyncEngine {
  private running = false;
  private initialized = false;
  private deviceRegistered = false;
  private deviceRegistrationPromise: Promise<string> | null = null;
  private deviceRegisterRetryAfter = 0;
  private deviceRegisterFailures = 0;
  private cleanupFns: Array<() => void> = [];
  private onDataSynced?: () => void;

  /**
   * Starts connectivity, visibility, online, and periodic foreground listeners.
   * Safe to call multiple times (idempotent).
   */
  start(options: {
    userId: string;
    orgId: string;
    branchId: string | null;
    onDataSynced?: () => void;
  }): () => void {
    patchSyncState({
      activeUserId: options.userId,
      activeOrgId: options.orgId,
      activeBranchId: options.branchId,
      connectivity: typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "online",
    });
    this.onDataSynced = options.onDataSynced;

    if (typeof window === "undefined") return () => {};

    if (!this.initialized) {
      this.initialized = true;

      const handleOnline = () => {
        patchSyncState({ connectivity: "online" });
        void this.syncNow("online_event");
      };

      const handleOffline = () => {
        patchSyncState({ connectivity: "offline" });
      };

      const handleVisibility = () => {
        if (document.visibilityState === "visible" && navigator.onLine) {
          void this.syncNow("visibility");
        }
      };

      window.addEventListener("online", handleOnline);
      window.addEventListener("offline", handleOffline);
      document.addEventListener("visibilitychange", handleVisibility);

      const intervalId = window.setInterval(() => {
        if (document.visibilityState === "visible" && navigator.onLine) {
          void this.syncNow("periodic");
        }
      }, AUTO_INTERVAL_MS);

      this.cleanupFns.push(() => {
        window.removeEventListener("online", handleOnline);
        window.removeEventListener("offline", handleOffline);
        document.removeEventListener("visibilitychange", handleVisibility);
        window.clearInterval(intervalId);
        this.initialized = false;
      });
    }

    void this.refreshCounts();
    if (navigator.onLine) {
      void this.syncNow("startup");
    }

    return () => {
      this.stop();
    };
  }

  stop(): void {
    for (const fn of this.cleanupFns.splice(0)) fn();
  }

  /** Recomputes queue badges + storage usage from IndexedDB without network calls. */
  async refreshCounts(): Promise<void> {
    if (typeof indexedDB === "undefined") return;
    const { activeUserId, activeOrgId } = syncStore.state;
    if (!activeUserId || !activeOrgId) return;

    try {
      const [summary, lastSync, storage] = await Promise.all([
        outboxRepo.countSummary(activeUserId, activeOrgId),
        syncMetaRepo.get("last_successful_sync_at"),
        getStorageEstimate(),
      ]);
      patchSyncState({
        pendingCount: summary.pending,
        processingCount: summary.processing,
        failedCount: summary.failed,
        conflictCount: summary.conflict,
        reviewCount: summary.review,
        syncedCount: summary.synced,
        rejectedCount: summary.rejected,
        lastSyncAt: typeof lastSync === "string" ? lastSync : null,
        storageUsageBytes: storage.usageBytes,
        storageQuotaBytes: storage.quotaBytes,
      });
    } catch {
      // Ignore if DB unavailable in restricted browser contexts
    }
  }

  /** Enqueues background sync fallback + immediately attempts push when online. */
  async notifyOutboxChanged(): Promise<void> {
    await this.refreshCounts();
    void requestBackgroundSync("gym-sync-outbox");
    if (typeof navigator !== "undefined" && navigator.onLine) {
      void this.syncNow("enqueue");
    }
  }

  /** Probes actual backend reachability (never blindly trusts navigator.onLine). */
  async checkServerReachability(): Promise<boolean> {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      patchSyncState({ connectivity: "offline" });
      return false;
    }
    const probe = await fetchJsonWithTimeout<{ ok: boolean }>(
      "/api/sync/health",
      { method: "GET", cache: "no-store" },
      HEALTH_TIMEOUT_MS,
    );
    if (probe.networkError || probe.status === 0 || probe.status >= 502) {
      patchSyncState({ connectivity: "server_unreachable" });
      return false;
    }
    patchSyncState({ connectivity: "online" });
    return true;
  }

  private async ensureDeviceRegistered(branchId: string | null): Promise<string> {
    const fingerprint = await syncMetaRepo.getOrCreateDeviceId();
    const cachedServerId = await syncMetaRepo.get("server_device_id");
    if (this.deviceRegistered && typeof cachedServerId === "string" && cachedServerId.length > 0) {
      return cachedServerId;
    }

    if (Date.now() < this.deviceRegisterRetryAfter) {
      return typeof cachedServerId === "string" ? cachedServerId : fingerprint;
    }

    if (this.deviceRegistrationPromise) {
      return this.deviceRegistrationPromise;
    }

    this.deviceRegistrationPromise = (async () => {
      try {
        const platform = detectPlatform();
        const res = await fetchJsonWithTimeout<{ success: boolean; deviceId?: string }>(
          "/api/sync/devices",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              deviceFingerprint: fingerprint,
              deviceLabel: `${platform.replace("_", " ").toUpperCase()} (${fingerprint.slice(0, 6)})`,
              platform,
              branchId,
              appVersion: "0.1.0",
            }),
          },
          SYNC_TIMEOUT_MS,
        );

        if (res.status === 200 && res.data?.deviceId) {
          this.deviceRegistered = true;
          this.deviceRegisterFailures = 0;
          this.deviceRegisterRetryAfter = 0;
          await syncMetaRepo.set("server_device_id", res.data.deviceId);
          return res.data.deviceId;
        }

        if (res.networkError || res.status === 0 || res.status >= 500 || res.status === 429) {
          this.deviceRegisterFailures += 1;
          this.deviceRegisterRetryAfter = Date.now() + computeRetryDelayMs(this.deviceRegisterFailures);
        }
        return typeof cachedServerId === "string" ? cachedServerId : fingerprint;
      } finally {
        this.deviceRegistrationPromise = null;
      }
    })();

    return this.deviceRegistrationPromise;
  }

  /**
   * Single-flight synchronization cycle:
   * 1. Probe reachability.
   * 2. Recover any interrupted `PROCESSING` ops.
   * 3. Push eligible outbox ops in dependency order.
   * 4. Pull incremental cursor snapshots.
   * 5. Update counts & invalidate React Query caches.
   */
  async syncNow(reason: string = "manual"): Promise<void> {
    if (this.running) return;
    if (typeof indexedDB === "undefined") return;
    const { activeUserId, activeOrgId, activeBranchId } = syncStore.state;
    if (!activeUserId || !activeOrgId) return;

    this.running = true;
    patchSyncState({ isSyncing: true, lastError: null });

    try {
      const reachable = await this.checkServerReachability();
      if (!reachable) return;

      await outboxRepo.resetStuckProcessing();
      const serverDeviceId = await this.ensureDeviceRegistered(activeBranchId);

      // 1. Push phase (loop bounded to avoid runaway loops)
      let pushMadeChanges = false;
      const batchSize = clientEnv.VITE_SYNC_BATCH_SIZE ?? 25;
      for (let round = 0; round < 5; round++) {
        const eligible = await outboxRepo.getEligibleForSync({
          userId: activeUserId,
          orgId: activeOrgId,
          limit: batchSize,
        });
        if (eligible.length === 0) break;

        for (const op of eligible) {
          await outboxRepo.update(op.id, { status: "PROCESSING" });
        }
        await this.refreshCounts();

        const isUuid = (v: string | null | undefined) =>
          typeof v === "string" &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

        const pushRes = await fetchJsonWithTimeout<{
          success: boolean;
          results?: SyncPushItemResult[];
          error?: { code?: string; message?: string };
        }>(
          "/api/sync/push",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              operations: eligible.map((op) => ({
                id: op.id,
                idempotencyKey: op.idempotencyKey,
                entityType: op.entityType,
                entityId: op.entityId,
                operationType: op.operationType,
                payload: op.payload,
                baseSnapshot: op.baseSnapshot,
                branchId: op.branchId,
                deviceId: isUuid(serverDeviceId) ? serverDeviceId : null,
                clientCapturedAt: op.clientCapturedAt,
                schemaVersion: op.schemaVersion,
              })),
            }),
          },
          SYNC_TIMEOUT_MS,
        );

        if (pushRes.status === 401) {
          for (const op of eligible) {
            await outboxRepo.update(op.id, { status: "PENDING" });
          }
          patchSyncState({
            sessionExpired: true,
            lastError: "Your session has expired. Please sign in again.",
          });
          return;
        }

        if (pushRes.networkError || pushRes.status === 0 || pushRes.status >= 500 || pushRes.status === 429) {
          const classified = classifySyncError({
            status: pushRes.status,
            isNetworkError: pushRes.networkError,
          });
          for (const op of eligible) {
            const nextRetryCount = op.retryCount + 1;
            const delay = computeRetryDelayMs(nextRetryCount);
            await outboxRepo.update(op.id, {
              status: "FAILED",
              retryCount: nextRetryCount,
              nextRetryAt: Date.now() + delay,
              lastError: pushRes.data?.error?.message ?? "Temporary connectivity issue. Will retry.",
              lastErrorCode: classified.classification,
              isPermanentError: false,
            });
          }
          patchSyncState({
            connectivity: pushRes.networkError ? "server_unreachable" : "online",
            lastError: `Sync deferred (${reason}).`,
          });
          return;
        }

        if (!pushRes.data?.results) {
          const classified = classifySyncError({
            status: pushRes.status,
            code: pushRes.data?.error?.code,
          });
          for (const op of eligible) {
            await outboxRepo.update(op.id, {
              status: classified.retryable ? "FAILED" : "REJECTED",
              isPermanentError: !classified.retryable,
              lastError: pushRes.data?.error?.message ?? "Server rejected batch.",
              lastErrorCode: pushRes.data?.error?.code ?? classified.classification,
            });
          }
          break;
        }

        pushMadeChanges = true;
        const newConflicts: SyncConflictRecord[] = [];
        for (const item of pushRes.data.results) {
          const original = eligible.find((o) => o.id === item.clientOpId);
          if (!original) continue;

          const isPermanent =
            item.status === "REJECTED" ||
            item.status === "CONFLICT" ||
            item.status === "REQUIRES_REVIEW" ||
            item.errorCode === "FORBIDDEN" ||
            item.errorCode === "VALIDATION_ERROR" ||
            item.errorCode === "SERVER_AUTHORITATIVE";

          const nextRetryCount =
            item.status === "FAILED" ? original.retryCount + 1 : original.retryCount;

          await outboxRepo.update(original.id, {
            status: item.status,
            serverTimestamp: item.serverTimestamp,
            resultEntityId: item.resultEntityId,
            retryCount: nextRetryCount,
            nextRetryAt:
              item.status === "FAILED" && !isPermanent ? Date.now() + computeRetryDelayMs(nextRetryCount) : null,
            lastError: item.errorMessage,
            lastErrorCode: item.errorCode,
            isPermanentError: isPermanent,
          });

          if (original.entityType === "attendance_event") {
            const clientEventId = String(original.payload.clientEventId ?? original.entityId);
            await attendanceLocalRepo.updateStatus(clientEventId, {
              syncStatus: item.status,
              serverTimestamp: item.serverTimestamp,
              serverMessage: item.errorMessage,
              verificationState:
                item.status === "SYNCED"
                  ? "SERVER_VALIDATED"
                  : item.status === "REQUIRES_REVIEW" || item.status === "CONFLICT"
                    ? "REQUIRES_REVIEW"
                    : "DENIED",
            });
          }

          if (original.entityType === "payment_intent") {
            const clientIntentId = String(original.payload.clientIntentId ?? original.entityId);
            await paymentIntentLocalRepo.updateStatus(clientIntentId, {
              status:
                item.status === "SYNCED" || item.status === "REQUIRES_REVIEW"
                  ? "AWAITING_VERIFICATION"
                  : "SYNC_FAILED",
              serverReceivedAt: item.serverTimestamp,
              serverMessage:
                item.errorMessage ??
                "Received by server — awaiting verification before invoice issuance.",
            });
          }

          if (item.conflict) {
            newConflicts.push({
              id: item.conflict.id,
              organizationId: original.orgId,
              branchId: original.branchId,
              syncOperationId: original.id,
              entityType: original.entityType,
              entityId: original.entityId,
              conflictReason: item.conflict.reason,
              localSnapshot: item.conflict.localSnapshot,
              serverSnapshot: item.conflict.serverSnapshot,
              baseSnapshot: item.conflict.baseSnapshot,
              resolutionStatus: "OPEN",
              resolutionNotes: null,
              createdAt: item.serverTimestamp,
            });
          }
        }

        if (newConflicts.length > 0) {
          await conflictCacheRepo.upsertMany(newConflicts);
        }
      }

      // 2. Pull phase (incremental cursor-based)
      const cursorKey = `${activeOrgId}:${activeUserId}:${activeBranchId ?? "all"}:all`;
      const cursor = await syncCursorRepo.get(cursorKey);
      const params = new URLSearchParams();
      if (activeBranchId) params.set("branchId", activeBranchId);
      if (cursor?.cursorTimestamp) params.set("since", cursor.cursorTimestamp);

      const pullRes = await fetchJsonWithTimeout<SyncPullResponse>(
        `/api/sync/pull?${params.toString()}`,
        { method: "GET", cache: "no-store" },
        SYNC_TIMEOUT_MS,
      );

      if (pullRes.status === 401) {
        patchSyncState({
          sessionExpired: true,
          lastError: "Your session has expired. Please sign in again.",
        });
        return;
      }

      if (pullRes.status === 200 && pullRes.data?.success) {
        const d = pullRes.data;
        await Promise.all([
          d.members?.length ? memberCacheRepo.upsertMany(d.members) : Promise.resolve(),
          d.memberships?.length ? membershipCacheRepo.upsertMany(d.memberships) : Promise.resolve(),
          d.plans?.length ? membershipCacheRepo.upsertPlans(d.plans) : Promise.resolve(),
          d.classes?.length ? scheduleCacheRepo.upsertMany(d.classes) : Promise.resolve(),
          d.branches?.length ? branchCacheRepo.upsertMany(d.branches) : Promise.resolve(),
          d.cashShifts?.length ? cashCacheRepo.upsertShifts(d.cashShifts) : Promise.resolve(),
          d.settings?.length ? settingsCacheRepo.upsertMany(d.settings) : Promise.resolve(),
          d.conflicts?.length ? conflictCacheRepo.upsertMany(d.conflicts) : Promise.resolve(),
        ]);

        await syncCursorRepo.put({
          cursorKey,
          entityType: "member",
          cursorTimestamp: d.serverTimestamp,
          cursorId: null,
          updatedAt: d.serverTimestamp,
        });
        await syncMetaRepo.set("last_successful_sync_at", d.serverTimestamp);
        patchSyncState({ sessionExpired: false, connectivity: "online" });
      }

      if (pushMadeChanges || pullRes.status === 200) {
        this.onDataSynced?.();
      }
    } finally {
      this.running = false;
      patchSyncState({ isSyncing: false });
      await this.refreshCounts();
    }
  }
}

export const syncEngine = new SyncEngine();
