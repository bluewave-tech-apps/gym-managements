import {
  attendanceLocalRepo,
  outboxRepo,
  paymentIntentLocalRepo,
  syncMetaRepo,
} from "./repositories";
import { syncEngine } from "./sync-engine";
import type { LocalAttendanceRecord, LocalPaymentIntentRecord, SyncOperationRecord } from "./types";

function newId(): string {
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

/** Queue a new member registration locally for duplicate-checked server sync. */
export async function queueOfflineMemberCreate(params: {
  userId: string;
  orgId: string;
  branchId: string | null;
  payload: {
    firstName: string;
    lastName: string;
    primaryPhone?: string | null;
    email?: string | null;
    nationalId?: string | null;
    dateOfBirth?: string | null;
    gender?: "male" | "female" | "other" | "prefer_not_to_say" | null;
    address?: string | null;
    emergencyContactName?: string | null;
    emergencyContactPhone?: string | null;
    notes?: string | null;
  };
}): Promise<SyncOperationRecord> {
  const deviceId = await syncMetaRepo.getOrCreateDeviceId();
  const tempEntityId = `local-member-${newId()}`;
  const op = await outboxRepo.enqueue({
    entityType: "member",
    entityId: tempEntityId,
    operationType: "CREATE",
    payload: params.payload as unknown as Record<string, unknown>,
    userId: params.userId,
    orgId: params.orgId,
    branchId: params.branchId,
    deviceId,
  });
  await syncEngine.notifyOutboxChanged();
  return op;
}

/** Queue a permitted member profile update with base snapshot for 3-way conflict detection. */
export async function queueOfflineMemberUpdate(params: {
  userId: string;
  orgId: string;
  branchId: string | null;
  memberId: string;
  baseSnapshot: Record<string, unknown>;
  patch: Record<string, unknown>;
}): Promise<SyncOperationRecord> {
  const deviceId = await syncMetaRepo.getOrCreateDeviceId();
  const op = await outboxRepo.enqueue({
    entityType: "member",
    entityId: params.memberId,
    operationType: "UPDATE",
    payload: params.patch,
    baseSnapshot: params.baseSnapshot,
    userId: params.userId,
    orgId: params.orgId,
    branchId: params.branchId,
    deviceId,
  });
  await syncEngine.notifyOutboxChanged();
  return op;
}

/**
 * Records a provisional offline attendance event.
 * Security invariant: ALWAYS marked LOCAL_PENDING (never grants guaranteed physical entry).
 */
export async function queueOfflineAttendanceEvent(params: {
  userId: string;
  orgId: string;
  branchId: string;
  memberId?: string | null;
  memberLabel?: string | null;
  qrToken?: string | null;
  entryMethod: "qr" | "manual" | "card";
  scanMode?: "auto" | "check_in" | "check_out";
  notes?: string | null;
}): Promise<{ localRecord: LocalAttendanceRecord; operation: SyncOperationRecord }> {
  const deviceId = await syncMetaRepo.getOrCreateDeviceId();
  const clientEventId = newId();
  const idempotencyKey = `attendance:${params.branchId}:${clientEventId}`;
  const isDynamicQr = Boolean(params.qrToken?.trim().startsWith("gmd_v1."));
  const nowIso = new Date().toISOString();

  const localRecord: LocalAttendanceRecord = {
    clientEventId,
    idempotencyKey,
    organizationId: params.orgId,
    branchId: params.branchId,
    userId: params.userId,
    deviceId,
    memberId: params.memberId ?? null,
    memberLabel: params.memberLabel ?? null,
    qrToken: params.qrToken?.trim() ?? null,
    isDynamicQr,
    entryMethod: params.entryMethod,
    scanMode: params.scanMode ?? "auto",
    deviceCapturedAt: nowIso,
    serverTimestamp: null,
    verificationState: "LOCAL_PENDING",
    syncStatus: "PENDING",
    serverMessage: null,
    notes: params.notes ?? null,
  };

  await attendanceLocalRepo.put(localRecord);

  const operation = await outboxRepo.enqueue({
    id: clientEventId,
    idempotencyKey,
    entityType: "attendance_event",
    entityId: params.memberId ?? clientEventId,
    operationType: "COMMAND",
    payload: {
      clientEventId,
      qrToken: localRecord.qrToken,
      memberId: localRecord.memberId,
      entryMethod: localRecord.entryMethod,
      scanMode: localRecord.scanMode,
      notes: localRecord.notes,
    },
    userId: params.userId,
    orgId: params.orgId,
    branchId: params.branchId,
    deviceId,
  });

  await syncEngine.notifyOutboxChanged();
  return { localRecord, operation };
}

/**
 * Records a strictly provisional offline payment intent (Cash or Bank Transfer).
 * Financial invariant: NEVER issues an invoice, receipt number, or activates a subscription.
 */
export async function queueOfflinePaymentIntent(params: {
  userId: string;
  orgId: string;
  branchId: string;
  memberId?: string | null;
  memberLabel?: string | null;
  subscriptionId?: string | null;
  paymentMethod: "cash" | "bank_transfer";
  amountCents: number;
  currency?: string;
  cashRegisterId?: string | null;
  cashShiftId?: string | null;
  transferReference?: string | null;
  notes?: string | null;
}): Promise<{ localRecord: LocalPaymentIntentRecord; operation: SyncOperationRecord }> {
  const deviceId = await syncMetaRepo.getOrCreateDeviceId();
  const clientIntentId = newId();
  const idempotencyKey = `payment_intent:${params.branchId}:${clientIntentId}`;
  const nowIso = new Date().toISOString();

  const localRecord: LocalPaymentIntentRecord = {
    clientIntentId,
    idempotencyKey,
    organizationId: params.orgId,
    branchId: params.branchId,
    userId: params.userId,
    deviceId,
    memberId: params.memberId ?? null,
    memberLabel: params.memberLabel ?? null,
    subscriptionId: params.subscriptionId ?? null,
    paymentMethod: params.paymentMethod,
    amountCents: Math.round(params.amountCents),
    currency: (params.currency ?? "EGP").toUpperCase(),
    cashRegisterId: params.cashRegisterId ?? null,
    cashShiftId: params.cashShiftId ?? null,
    transferReference: params.transferReference ?? null,
    notes: params.notes ?? null,
    clientCapturedAt: nowIso,
    serverReceivedAt: null,
    status: "LOCAL_PENDING",
    serverMessage: "Saved offline — awaits server verification.",
  };

  await paymentIntentLocalRepo.put(localRecord);

  const operation = await outboxRepo.enqueue({
    id: clientIntentId,
    idempotencyKey,
    entityType: "payment_intent",
    entityId: clientIntentId,
    operationType: "CREATE",
    payload: {
      clientIntentId,
      memberId: localRecord.memberId,
      subscriptionId: localRecord.subscriptionId,
      paymentMethod: localRecord.paymentMethod,
      amountCents: localRecord.amountCents,
      currency: localRecord.currency,
      cashRegisterId: localRecord.cashRegisterId,
      cashShiftId: localRecord.cashShiftId,
      transferReference: localRecord.transferReference,
      notes: localRecord.notes,
    },
    userId: params.userId,
    orgId: params.orgId,
    branchId: params.branchId,
    deviceId,
  });

  await syncEngine.notifyOutboxChanged();
  return { localRecord, operation };
}
