import { Store, useStore } from "@tanstack/react-store";

export type ConnectivityState = "online" | "offline" | "server_unreachable";

export interface SyncStoreState {
  connectivity: ConnectivityState;
  isSyncing: boolean;
  sessionExpired: boolean;
  lastSyncAt: string | null;
  pendingCount: number;
  processingCount: number;
  failedCount: number;
  conflictCount: number;
  reviewCount: number;
  syncedCount: number;
  rejectedCount: number;
  storageUsageBytes: number;
  storageQuotaBytes: number;
  lastError: string | null;
  activeUserId: string | null;
  activeOrgId: string | null;
  activeBranchId: string | null;
}

export const syncStore = new Store<SyncStoreState>({
  connectivity: typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "online",
  isSyncing: false,
  sessionExpired: false,
  lastSyncAt: null,
  pendingCount: 0,
  processingCount: 0,
  failedCount: 0,
  conflictCount: 0,
  reviewCount: 0,
  syncedCount: 0,
  rejectedCount: 0,
  storageUsageBytes: 0,
  storageQuotaBytes: 0,
  lastError: null,
  activeUserId: null,
  activeOrgId: null,
  activeBranchId: null,
});

export function useSyncState<TSelected = SyncStoreState>(
  selector?: (state: SyncStoreState) => TSelected,
): TSelected {
  return useStore(syncStore, (state) =>
    selector ? selector(state) : (state as unknown as TSelected),
  );
}

export function patchSyncState(patch: Partial<SyncStoreState>): void {
  syncStore.setState((s) => ({ ...s, ...patch }));
}

export function getAttentionCount(state: SyncStoreState): number {
  return state.failedCount + state.conflictCount + state.reviewCount + state.rejectedCount;
}
