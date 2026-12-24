import { createServerFn } from "@tanstack/react-start";
import { Prisma } from "@/server/db/generated/prisma/client";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { checkUserPermission, requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getPrisma } from "@/server/db/client";
import { logAuditEvent } from "@/server/lib/audit";
import { resolveConflictSchema, reviewPaymentIntentSchema } from "@/server/sync/schemas";
import { resolveSyncConflict, reviewOfflinePaymentIntent } from "@/server/sync/sync-service";

export interface SyncOperationListItem {
  id: string;
  clientOpId: string;
  branchId: string | null;
  userId: string;
  entityType: string;
  entityId: string;
  operationType: string;
  status: string;
  errorCode: string | null;
  errorMessage: string | null;
  clientCapturedAt: string;
  serverProcessedAt: string | null;
}

export type SerializableJson =
  | string
  | number
  | boolean
  | null
  | SerializableJson[]
  | { [key: string]: SerializableJson };

export interface SyncConflictListItem {
  id: string;
  branchId: string | null;
  syncOperationId: string;
  entityType: string;
  entityId: string;
  conflictReason: string;
  localSnapshot: Record<string, SerializableJson>;
  serverSnapshot: Record<string, SerializableJson>;
  baseSnapshot: Record<string, SerializableJson>;
  resolutionStatus: string;
  resolutionNotes: string | null;
  createdAt: string;
}

export interface OfflinePaymentIntentListItem {
  id: string;
  branchId: string;
  memberId: string | null;
  subscriptionId: string | null;
  paymentMethod: "cash" | "bank_transfer";
  amountCents: number;
  currency: string;
  transferReference: string | null;
  notes: string | null;
  status: string;
  submittedBy: string;
  clientCapturedAt: string;
  serverReceivedAt: string;
  rejectionReason: string | null;
}

export interface SyncDeviceListItem {
  id: string;
  branchId: string | null;
  userId: string;
  deviceLabel: string;
  platform: string;
  appVersion: string | null;
  lastSeenAt: string;
  lastSyncAt: string | null;
  isRevoked: boolean;
}

async function can(
  userId: string,
  isPlatformAdmin: boolean,
  orgId: string,
  perm: string,
  branchId?: string | null,
): Promise<boolean> {
  if (isPlatformAdmin) return true;
  const d = await checkUserPermission(userId, orgId, perm, branchId ?? null);
  return d.allowed;
}

export const listSyncOperationsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        branchId: z.string().uuid().nullable().optional(),
        limit: z.number().int().min(1).max(100).default(50),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data }): Promise<SyncOperationListItem[]> => {
    const session = await requireActiveSession();
    const prisma = getPrisma();
    const orgId = resolveActiveOrgId(session);
    const canAll = await can(session.userId, session.isPlatformAdmin, orgId, "sync.view_all");
    const canBranch = data.branchId
      ? await can(session.userId, session.isPlatformAdmin, orgId, "sync.view_branch", data.branchId)
      : false;

    const scopeClause = canAll
      ? Prisma.sql`TRUE`
      : canBranch && data.branchId
        ? Prisma.sql`(branch_id = ${data.branchId}::uuid OR user_id = ${session.userId}::uuid)`
        : Prisma.sql`user_id = ${session.userId}::uuid`;

    const rows = await prisma.$queryRaw<
      Array<{
        id: string;
        client_op_id: string;
        branch_id: string | null;
        user_id: string;
        entity_type: string;
        entity_id: string;
        operation_type: string;
        status: string;
        error_code: string | null;
        error_message: string | null;
        client_captured_at: Date;
        server_processed_at: Date | null;
      }>
    >(Prisma.sql`
      SELECT id, client_op_id, branch_id, user_id, entity_type, entity_id,
             operation_type, status, error_code, error_message,
             client_captured_at, server_processed_at
      FROM public.sync_operations
      WHERE organization_id = ${orgId}::uuid
        AND ${scopeClause}
      ORDER BY created_at DESC
      LIMIT ${data.limit}
    `);

    return rows.map((r) => ({
      id: r.id,
      clientOpId: r.client_op_id,
      branchId: r.branch_id,
      userId: r.user_id,
      entityType: r.entity_type,
      entityId: r.entity_id,
      operationType: r.operation_type,
      status: r.status,
      errorCode: r.error_code,
      errorMessage: r.error_message,
      clientCapturedAt: r.client_captured_at.toISOString(),
      serverProcessedAt: r.server_processed_at ? r.server_processed_at.toISOString() : null,
    }));
  });

export const listSyncConflictsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ branchId: z.string().uuid().nullable().optional() }).parse(input ?? {}),
  )
  .handler(async ({ data }): Promise<SyncConflictListItem[]> => {
    const session = await requireActiveSession();
    const prisma = getPrisma();
    const orgId = resolveActiveOrgId(session);
    const canAll = await can(session.userId, session.isPlatformAdmin, orgId, "sync.view_all");
    const canBranch = data.branchId
      ? (await can(session.userId, session.isPlatformAdmin, orgId, "sync.view_branch", data.branchId)) ||
        (await can(session.userId, session.isPlatformAdmin, orgId, "sync.resolve_conflict", data.branchId)) ||
        (await can(session.userId, session.isPlatformAdmin, orgId, "sync.review_attendance", data.branchId))
      : false;

    const scopeClause = canAll
      ? Prisma.sql`TRUE`
      : canBranch && data.branchId
        ? Prisma.sql`c.branch_id = ${data.branchId}::uuid`
        : Prisma.sql`so.user_id = ${session.userId}::uuid`;

    const rows = await prisma.$queryRaw<
      Array<{
        id: string;
        branch_id: string | null;
        sync_operation_id: string;
        entity_type: string;
        entity_id: string;
        conflict_reason: string;
        local_snapshot: Record<string, unknown>;
        server_snapshot: Record<string, unknown>;
        base_snapshot: Record<string, unknown>;
        resolution_status: string;
        resolution_notes: string | null;
        created_at: Date;
      }>
    >(Prisma.sql`
      SELECT c.id, c.branch_id, c.sync_operation_id, c.entity_type, c.entity_id,
             c.conflict_reason, c.local_snapshot, c.server_snapshot, c.base_snapshot,
             c.resolution_status, c.resolution_notes, c.created_at
      FROM public.sync_conflicts c
      JOIN public.sync_operations so
        ON so.organization_id = c.organization_id AND so.id = c.sync_operation_id
      WHERE c.organization_id = ${orgId}::uuid
        AND ${scopeClause}
      ORDER BY c.created_at DESC
      LIMIT 100
    `);

    return rows.map((r) => ({
      id: r.id,
      branchId: r.branch_id,
      syncOperationId: r.sync_operation_id,
      entityType: r.entity_type,
      entityId: r.entity_id,
      conflictReason: r.conflict_reason,
      localSnapshot: (r.local_snapshot ?? {}) as Record<string, SerializableJson>,
      serverSnapshot: (r.server_snapshot ?? {}) as Record<string, SerializableJson>,
      baseSnapshot: (r.base_snapshot ?? {}) as Record<string, SerializableJson>,
      resolutionStatus: r.resolution_status,
      resolutionNotes: r.resolution_notes,
      createdAt: r.created_at.toISOString(),
    }));
  });

export const resolveSyncConflictFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => resolveConflictSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session);
    return resolveSyncConflict({ session, organizationId: orgId, input: data });
  });

export const listOfflinePaymentIntentsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ branchId: z.string().uuid().nullable().optional() }).parse(input ?? {}),
  )
  .handler(async ({ data }): Promise<OfflinePaymentIntentListItem[]> => {
    const session = await requireActiveSession();
    const prisma = getPrisma();
    const orgId = resolveActiveOrgId(session);
    const canAll = await can(session.userId, session.isPlatformAdmin, orgId, "sync.view_all");
    const canReview = data.branchId
      ? await can(session.userId, session.isPlatformAdmin, orgId, "sync.review_payment_intents", data.branchId)
      : false;

    const scopeClause = canAll
      ? Prisma.sql`TRUE`
      : canReview && data.branchId
        ? Prisma.sql`branch_id = ${data.branchId}::uuid`
        : Prisma.sql`submitted_by = ${session.userId}::uuid`;

    const rows = await prisma.$queryRaw<
      Array<{
        id: string;
        branch_id: string;
        member_id: string | null;
        subscription_id: string | null;
        payment_method: "cash" | "bank_transfer";
        amount_cents: bigint | number;
        currency: string;
        transfer_reference: string | null;
        notes: string | null;
        status: string;
        submitted_by: string;
        client_captured_at: Date;
        server_received_at: Date;
        rejection_reason: string | null;
      }>
    >(Prisma.sql`
      SELECT id, branch_id, member_id, subscription_id, payment_method, amount_cents,
             currency, transfer_reference, notes, status, submitted_by,
             client_captured_at, server_received_at, rejection_reason
      FROM public.offline_payment_intents
      WHERE organization_id = ${orgId}::uuid
        AND ${scopeClause}
      ORDER BY created_at DESC
      LIMIT 100
    `);

    return rows.map((r) => ({
      id: r.id,
      branchId: r.branch_id,
      memberId: r.member_id,
      subscriptionId: r.subscription_id,
      paymentMethod: r.payment_method,
      amountCents: Number(r.amount_cents),
      currency: r.currency,
      transferReference: r.transfer_reference,
      notes: r.notes,
      status: r.status,
      submittedBy: r.submitted_by,
      clientCapturedAt: r.client_captured_at.toISOString(),
      serverReceivedAt: r.server_received_at.toISOString(),
      rejectionReason: r.rejection_reason,
    }));
  });

export const reviewOfflinePaymentIntentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => reviewPaymentIntentSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session);
    return reviewOfflinePaymentIntent({ session, organizationId: orgId, input: data });
  });

export const listSyncDevicesFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<SyncDeviceListItem[]> => {
    const session = await requireActiveSession();
    const prisma = getPrisma();
    const orgId = resolveActiveOrgId(session);
    const canManage = await can(session.userId, session.isPlatformAdmin, orgId, "sync.manage_devices");

    const rows = await prisma.$queryRaw<
      Array<{
        id: string;
        branch_id: string | null;
        user_id: string;
        device_label: string;
        platform: string;
        app_version: string | null;
        last_seen_at: Date;
        last_sync_at: Date | null;
        is_revoked: boolean;
      }>
    >(Prisma.sql`
      SELECT id, branch_id, user_id, device_label, platform, app_version,
             last_seen_at, last_sync_at, is_revoked
      FROM public.sync_devices
      WHERE organization_id = ${orgId}::uuid
        AND ${canManage ? Prisma.sql`TRUE` : Prisma.sql`user_id = ${session.userId}::uuid`}
      ORDER BY last_seen_at DESC
      LIMIT 100
    `);

    return rows.map((r) => ({
      id: r.id,
      branchId: r.branch_id,
      userId: r.user_id,
      deviceLabel: r.device_label,
      platform: r.platform,
      appVersion: r.app_version,
      lastSeenAt: r.last_seen_at.toISOString(),
      lastSyncAt: r.last_sync_at ? r.last_sync_at.toISOString() : null,
      isRevoked: r.is_revoked,
    }));
  },
);

export const revokeSyncDeviceFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ deviceId: z.string().uuid() }).parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const prisma = getPrisma();
    const orgId = resolveActiveOrgId(session);
    const allowed = await can(session.userId, session.isPlatformAdmin, orgId, "sync.manage_devices");
    if (!allowed) {
      throw AppError.forbidden("Permission sync.manage_devices is required.");
    }
    await prisma.$executeRaw(Prisma.sql`
      UPDATE public.sync_devices
      SET is_revoked = true, revoked_at = now(), revoked_by = ${session.userId}::uuid
      WHERE organization_id = ${orgId}::uuid AND id = ${data.deviceId}::uuid
    `);
    await logAuditEvent({
      organizationId: orgId,
      actorUserId: session.userId,
      action: "sync.device.revoke",
      entityType: "sync_device",
      entityId: data.deviceId,
    });
    return { success: true };
  });
