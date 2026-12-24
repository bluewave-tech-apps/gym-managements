import type { AllowedNavScreen } from "@/server/functions/rbac";

export type SyncStatus =
  | "PENDING"
  | "PROCESSING"
  | "SYNCED"
  | "FAILED"
  | "CONFLICT"
  | "REQUIRES_REVIEW"
  | "REJECTED";

export type SyncEntityType =
  | "member"
  | "membership"
  | "plan"
  | "attendance_event"
  | "payment_intent"
  | "cash_shift"
  | "class_schedule"
  | "class_session"
  | "facility"
  | "branch"
  | "settings";

export type SyncOperationType = "CREATE" | "UPDATE" | "DELETE" | "COMMAND";

export interface SyncOperationRecord {
  id: string;
  idempotencyKey: string;
  entityType: SyncEntityType;
  entityId: string;
  operationType: SyncOperationType;
  payload: Record<string, unknown>;
  baseSnapshot: Record<string, unknown> | null;
  userId: string;
  orgId: string;
  branchId: string | null;
  deviceId: string;
  clientCapturedAt: string;
  serverTimestamp: string | null;
  status: SyncStatus;
  retryCount: number;
  maxRetries: number;
  nextRetryAt: number | null;
  lastError: string | null;
  lastErrorCode: string | null;
  isPermanentError: boolean;
  schemaVersion: number;
  dependsOnOpId: string | null;
  resultEntityId: string | null;
  updatedAt: string;
}

/**
 * Non-secret local session envelope for offline startup within the grace window.
 * Security invariant: NEVER store passwords, access tokens, refresh tokens, or API keys here.
 */
export interface CachedSessionEnvelope {
  userId: string;
  email: string;
  fullName: string;
  orgId: string;
  orgName: string;
  activeBranchId: string | null;
  accountStatus: string;
  mfaRequired: boolean;
  permissions: string[];
  screens: AllowedNavScreen[];
  branches: Array<{ id: string; name: string; code: string | null; timezone: string }>;
  isPlatformAdmin: boolean;
  lastVerifiedAt: string;
  expiresAt: string;
}

export interface CachedMemberRecord {
  id: string;
  organizationId: string;
  branchId: string | null;
  memberNumber: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  status: string;
  activeSubscriptionStatus: string | null;
  activeSubscriptionEndDate: string | null;
  activePlanName: string | null;
  photoUrl: string | null;
  updatedAt: string;
  cachedAt: string;
}

export interface CachedMembershipRecord {
  id: string;
  organizationId: string;
  branchId: string | null;
  memberId: string;
  subscriptionNumber: string;
  planId: string;
  planName: string;
  status: string;
  startDate: string;
  endDate: string;
  freezeDaysUsed: number;
  updatedAt: string;
  cachedAt: string;
}

export interface CachedPlanRecord {
  id: string;
  organizationId: string;
  name: string;
  durationDays: number;
  priceCents: number;
  currency: string;
  isActive: boolean;
  allowFreeze: boolean;
  maxFreezeDays: number | null;
  updatedAt: string;
  cachedAt: string;
}

export interface CachedClassItemRecord {
  id: string;
  kind: "schedule" | "session";
  organizationId: string;
  branchId: string | null;
  title: string;
  className: string;
  trainerName: string | null;
  facilityName: string | null;
  startsAt: string | null;
  endsAt: string | null;
  status: string;
  capacity: number | null;
  bookedCount: number | null;
  recurrenceSummary: string | null;
  updatedAt: string;
  cachedAt: string;
}

export interface CachedBranchRecord {
  id: string;
  organizationId: string;
  name: string;
  code: string | null;
  timezone: string;
  status: string;
  updatedAt: string;
  cachedAt: string;
}

export interface CachedCashShiftRecord {
  id: string;
  organizationId: string;
  branchId: string;
  registerId: string;
  registerName: string;
  shiftNumber: string;
  status: string;
  openingBalanceCents: number;
  currency: string;
  openedAt: string;
  updatedAt: string;
  cachedAt: string;
}

export interface CachedSettingsRecord {
  scopeKey: string; // `${orgId}:${branchId ?? 'org'}:${group}`
  organizationId: string;
  branchId: string | null;
  group: string;
  values: Record<string, unknown>;
  updatedAt: string;
  cachedAt: string;
}

export interface LocalAttendanceRecord {
  clientEventId: string;
  idempotencyKey: string;
  organizationId: string;
  branchId: string;
  userId: string;
  deviceId: string;
  memberId: string | null;
  memberLabel: string | null;
  qrToken: string | null;
  isDynamicQr: boolean;
  entryMethod: "qr" | "manual" | "card";
  scanMode: "auto" | "check_in" | "check_out";
  deviceCapturedAt: string;
  serverTimestamp: string | null;
  verificationState: "LOCAL_PENDING" | "SERVER_VALIDATED" | "REQUIRES_REVIEW" | "DENIED";
  syncStatus: SyncStatus;
  serverMessage: string | null;
  notes: string | null;
}

export interface LocalPaymentIntentRecord {
  clientIntentId: string;
  idempotencyKey: string;
  organizationId: string;
  branchId: string;
  userId: string;
  deviceId: string;
  memberId: string | null;
  memberLabel: string | null;
  subscriptionId: string | null;
  paymentMethod: "cash" | "bank_transfer";
  amountCents: number;
  currency: string;
  cashRegisterId: string | null;
  cashShiftId: string | null;
  transferReference: string | null;
  notes: string | null;
  clientCapturedAt: string;
  serverReceivedAt: string | null;
  status: "LOCAL_PENDING" | "AWAITING_VERIFICATION" | "VERIFIED" | "REJECTED" | "SYNC_FAILED";
  serverMessage: string | null;
}

export interface SyncConflictRecord {
  id: string;
  organizationId: string;
  branchId: string | null;
  syncOperationId: string;
  entityType: SyncEntityType;
  entityId: string;
  conflictReason: string;
  localSnapshot: Record<string, unknown>;
  serverSnapshot: Record<string, unknown>;
  baseSnapshot: Record<string, unknown>;
  resolutionStatus: string;
  resolutionNotes: string | null;
  createdAt: string;
}

export interface SyncCursorRecord {
  cursorKey: string; // `${orgId}:${userId}:${branchId ?? 'all'}:${entityType}`
  entityType: SyncEntityType;
  cursorTimestamp: string;
  cursorId: string | null;
  updatedAt: string;
}

export interface SyncMetaRecord {
  key: string;
  value: string | number | boolean | null;
  updatedAt: string;
}

export interface StorageEstimateInfo {
  usageBytes: number;
  quotaBytes: number;
  percentUsed: number;
}
