import { createHash, randomUUID } from "node:crypto";
import { Prisma } from "@/server/db/generated/prisma/client";
import { AppError } from "@/lib/errors";
import { computeThreeWayFieldDiff } from "@/lib/offline/conflict-diff";
import { getPrisma } from "@/server/db/client";
import { checkUserPermission } from "@/server/auth/authorization";
import type { SessionContext } from "@/server/auth/types";
import { processAttendanceScan } from "@/server/attendance/attendance-engine";
import {
  isDynamicQrToken,
  verifyDynamicQrToken,
} from "@/server/attendance/qr-credential-service";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { evaluateDuplicates } from "@/server/members/duplicates";
import { maskEmail, maskPhone } from "@/server/members/masking";
import { createLogger, redactSensitiveValue } from "@/server/lib/logger";

const syncLogger = createLogger("sync-service");
import {
  offlineAttendanceEventSchema,
  offlineMemberCreateSchema,
  offlineMemberUpdateSchema,
  offlinePaymentIntentSchema,
  registerDeviceSchema,
  resolveConflictSchema,
  reviewPaymentIntentSchema,
  syncPushBatchSchema,
  type SyncPushItemResult,
} from "./schemas";
import type { z } from "zod";

const EDITABLE_MEMBER_FIELDS = [
  "first_name",
  "last_name",
  "primary_phone",
  "email",
  "date_of_birth",
  "gender",
  "address",
  "emergency_contact_name",
  "emergency_contact_phone",
  "notes",
] as const;

function hashPayload(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload ?? {})).digest("hex");
}

function mapMemberPatchToDbColumns(patch: Record<string, unknown>): Record<string, unknown> {
  const map: Record<string, string> = {
    firstName: "first_name",
    lastName: "last_name",
    primaryPhone: "primary_phone",
    email: "email",
    dateOfBirth: "date_of_birth",
    gender: "gender",
    address: "address",
    emergencyContactName: "emergency_contact_name",
    emergencyContactPhone: "emergency_contact_phone",
    notes: "notes",
  };
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) {
    const dbKey = map[k];
    if (dbKey) out[dbKey] = v;
  }
  return out;
}

async function assertPerm(
  session: SessionContext,
  orgId: string,
  permissionCode: string,
  branchId?: string | null,
): Promise<boolean> {
  if (session.isPlatformAdmin) return true;
  const decision = await checkUserPermission(
    session.userId,
    orgId,
    permissionCode,
    branchId ?? null,
  );
  return decision.allowed;
}

export async function registerSyncDevice(params: {
  session: SessionContext;
  organizationId: string;
  input: z.infer<typeof registerDeviceSchema>;
}): Promise<{ deviceId: string; isRevoked: boolean }> {
  const prisma = getPrisma();
  const data = registerDeviceSchema.parse(params.input);

  // Verify requested branch belongs to this organization and caller has branch access
  if (data.branchId) {
    const branch = await prisma.branches.findFirst({
      where: { id: data.branchId, organization_id: params.organizationId },
      select: { id: true },
    });
    if (!branch) {
      throw AppError.validation("Selected branch does not belong to this organization.");
    }
    const allowedInBranch =
      params.session.isPlatformAdmin ||
      (await assertPerm(params.session, params.organizationId, "attendance.scan_qr", data.branchId)) ||
      (await assertPerm(params.session, params.organizationId, "members.view", data.branchId));
    if (!allowedInBranch) {
      throw AppError.forbidden("You do not have access to register a sync device for this branch.");
    }
  }

  const rows = await prisma.$queryRaw<Array<{ id: string; is_revoked: boolean }>>(Prisma.sql`
    INSERT INTO public.sync_devices (
      organization_id, branch_id, user_id, device_fingerprint, device_label,
      platform, app_version, last_seen_at
    ) VALUES (
      ${params.organizationId}::uuid,
      ${data.branchId ?? null}::uuid,
      ${params.session.userId}::uuid,
      ${data.deviceFingerprint},
      ${data.deviceLabel},
      ${data.platform},
      ${data.appVersion ?? null},
      now()
    )
    ON CONFLICT (organization_id, user_id, device_fingerprint) DO UPDATE SET
      branch_id = COALESCE(EXCLUDED.branch_id, public.sync_devices.branch_id),
      device_label = EXCLUDED.device_label,
      platform = EXCLUDED.platform,
      app_version = EXCLUDED.app_version,
      last_seen_at = now(),
      updated_at = now()
    RETURNING id, is_revoked
  `);

  const row = rows[0];
  if (!row) throw new Error("Failed to register sync device.");
  if (row.is_revoked) {
    throw AppError.forbidden("This device has been revoked by an administrator.");
  }
  return { deviceId: row.id, isRevoked: row.is_revoked };
}

/**
 * Server-authoritative batch processor for offline Outbox operations.
 * Guarantees:
 * - Idempotency via UNIQUE (organization_id, idempotency_key)
 * - Strict RBAC + branch scope revalidation on every operation
 * - Duplicate detection & 3-way conflict detection (never naive LWW)
 * - Dynamic QR verification (expired-in-transit -> REQUIRES_REVIEW)
 * - Provisional payment intents ONLY (never mints invoices or activates plans)
 */
export async function processSyncPushBatch(params: {
  session: SessionContext;
  organizationId: string;
  body: z.infer<typeof syncPushBatchSchema>;
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
}): Promise<{ serverTimestamp: string; results: SyncPushItemResult[] }> {
  const prisma = getPrisma();
  const parsed = syncPushBatchSchema.parse(params.body);
  const results: SyncPushItemResult[] = [];
  const serverTimestamp = new Date().toISOString();

  for (const op of parsed.operations) {
    const branchId = op.branchId ?? null;
    const payloadHash = hashPayload(op.payload);

    // 1. Require a registered, non-revoked device owned by (organizationId, session.userId)
    if (!op.deviceId) {
      await logSecurityEvent({
        organizationId: params.organizationId,
        actorUserId: params.session.userId,
        eventType: "unauthorized_device_attempt",
        severity: "medium",
        metadata: { reason: "missing_device_id", clientOpId: op.id },
      });
      results.push({
        clientOpId: op.id,
        idempotencyKey: op.idempotencyKey,
        status: "REJECTED",
        serverTimestamp,
        resultEntityId: null,
        errorCode: "FORBIDDEN",
        errorMessage: "A registered sync device ID is required for offline push operations.",
        replayed: false,
      });
      continue;
    }

    const devRows = await prisma.$queryRaw<Array<{ is_revoked: boolean; user_id: string }>>(Prisma.sql`
      SELECT is_revoked, user_id
      FROM public.sync_devices
      WHERE organization_id = ${params.organizationId}::uuid
        AND id = ${op.deviceId}::uuid
      LIMIT 1
    `);
    const dev = devRows[0];
    if (!dev || dev.is_revoked || dev.user_id !== params.session.userId) {
      await logSecurityEvent({
        organizationId: params.organizationId,
        actorUserId: params.session.userId,
        eventType: "unauthorized_device_attempt",
        severity: "high",
        metadata: {
          deviceId: op.deviceId,
          reason: !dev ? "unknown_device" : dev.is_revoked ? "revoked_device" : "foreign_device",
          clientOpId: op.id,
        },
      });
      results.push({
        clientOpId: op.id,
        idempotencyKey: op.idempotencyKey,
        status: "REJECTED",
        serverTimestamp,
        resultEntityId: null,
        errorCode: "FORBIDDEN",
        errorMessage: "Device is unknown, revoked, or belongs to another user.",
        replayed: false,
      });
      continue;
    }

    // 2. Server-side idempotency replay check (must match caller AND payload hash)
    const existingRows = await prisma.$queryRaw<
      Array<{
        id: string;
        user_id: string;
        payload_hash: string;
        status: SyncPushItemResult["status"];
        result_entity_id: string | null;
        error_code: string | null;
        error_message: string | null;
        server_processed_at: Date | null;
      }>
    >(Prisma.sql`
      SELECT id, user_id, payload_hash, status, result_entity_id, error_code, error_message, server_processed_at
      FROM public.sync_operations
      WHERE organization_id = ${params.organizationId}::uuid
        AND idempotency_key = ${op.idempotencyKey}
      LIMIT 1
    `);

    const existing = existingRows[0];
    if (existing) {
      if (existing.user_id !== params.session.userId || existing.payload_hash !== payloadHash) {
        await logSecurityEvent({
          organizationId: params.organizationId,
          actorUserId: params.session.userId,
          eventType: "suspicious_auth",
          severity: "high",
          metadata: {
            reason:
              existing.user_id !== params.session.userId
                ? "idempotency_key_cross_user_collision"
                : "idempotency_key_payload_mismatch",
            clientOpId: op.id,
          },
        });
        results.push({
          clientOpId: op.id,
          idempotencyKey: op.idempotencyKey,
          status: "REJECTED",
          serverTimestamp,
          resultEntityId: null,
          errorCode: "CONFLICT",
          errorMessage: "Idempotency key has already been used with a different caller or payload.",
          replayed: false,
        });
        continue;
      }
      results.push({
        clientOpId: op.id,
        idempotencyKey: op.idempotencyKey,
        status: existing.status,
        serverTimestamp: (existing.server_processed_at ?? new Date()).toISOString(),
        resultEntityId: existing.result_entity_id,
        errorCode: existing.error_code,
        errorMessage: existing.error_message,
        replayed: true,
      });
      continue;
    }

    // 3. Insert operation row as PROCESSING
    const opRows = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      INSERT INTO public.sync_operations (
        organization_id, branch_id, user_id, device_id, client_op_id,
        idempotency_key, entity_type, entity_id, operation_type,
        schema_version, client_captured_at, status, payload_hash
      ) VALUES (
        ${params.organizationId}::uuid,
        ${branchId}::uuid,
        ${params.session.userId}::uuid,
        ${op.deviceId ?? null}::uuid,
        ${op.id}::uuid,
        ${op.idempotencyKey},
        ${op.entityType},
        ${op.entityId},
        ${op.operationType},
        ${op.schemaVersion},
        ${op.clientCapturedAt}::timestamptz,
        'PROCESSING',
        ${payloadHash}
      )
      RETURNING id
    `);
    const syncOpDbId = opRows[0]?.id;
    if (!syncOpDbId) throw new Error("Failed to insert sync_operations record.");

    const finalize = async (paramsOut: {
      status: SyncPushItemResult["status"];
      resultEntityId?: string | null;
      errorCode?: string | null;
      errorMessage?: string | null;
      conflict?: {
        reason: string;
        localSnapshot: Record<string, unknown>;
        serverSnapshot: Record<string, unknown>;
        baseSnapshot?: Record<string, unknown>;
      };
    }) => {
      let conflictOut: SyncPushItemResult["conflict"] | undefined;
      if (paramsOut.conflict) {
        const cRows = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          INSERT INTO public.sync_conflicts (
            organization_id, branch_id, sync_operation_id, entity_type, entity_id,
            conflict_reason, local_snapshot, server_snapshot, base_snapshot
          ) VALUES (
            ${params.organizationId}::uuid,
            ${branchId}::uuid,
            ${syncOpDbId}::uuid,
            ${op.entityType},
            ${op.entityId},
            ${paramsOut.conflict.reason},
            ${JSON.stringify(redactSensitiveValue(paramsOut.conflict.localSnapshot))}::jsonb,
            ${JSON.stringify(redactSensitiveValue(paramsOut.conflict.serverSnapshot))}::jsonb,
            ${JSON.stringify(redactSensitiveValue(paramsOut.conflict.baseSnapshot ?? {}))}::jsonb
          )
          RETURNING id
        `);
        const cid = cRows[0]?.id;
        if (cid) {
          conflictOut = {
            id: cid,
            reason: paramsOut.conflict.reason,
            localSnapshot: paramsOut.conflict.localSnapshot,
            serverSnapshot: paramsOut.conflict.serverSnapshot,
            baseSnapshot: paramsOut.conflict.baseSnapshot ?? {},
          };
        }
      }

      await prisma.$executeRaw(Prisma.sql`
        UPDATE public.sync_operations
        SET status = ${paramsOut.status},
            result_entity_id = ${paramsOut.resultEntityId ?? null},
            error_code = ${paramsOut.errorCode ?? null},
            error_message = ${paramsOut.errorMessage ?? null},
            server_processed_at = now()
        WHERE organization_id = ${params.organizationId}::uuid
          AND id = ${syncOpDbId}::uuid
      `);

      await logAuditEvent({
        organizationId: params.organizationId,
        branchId,
        actorUserId: params.session.userId,
        action: `sync.${op.entityType}.${op.operationType.toLowerCase()}`,
        entityType: op.entityType,
        entityId: paramsOut.resultEntityId ?? op.entityId,
        changes: [
          {
            fieldName: "sync_status",
            newValue: paramsOut.status,
          },
          ...(paramsOut.errorCode
            ? [{ fieldName: "error_code", newValue: paramsOut.errorCode }]
            : []),
        ],
      });

      results.push({
        clientOpId: op.id,
        idempotencyKey: op.idempotencyKey,
        status: paramsOut.status,
        serverTimestamp: new Date().toISOString(),
        resultEntityId: paramsOut.resultEntityId ?? null,
        errorCode: paramsOut.errorCode ?? null,
        errorMessage: paramsOut.errorMessage ?? null,
        replayed: false,
        conflict: conflictOut,
      });
    };

    try {
      // Strictly reject client mutations to server-authoritative entities
      if (
        op.entityType === "membership" ||
        op.entityType === "plan" ||
        op.entityType === "settings" ||
        op.entityType === "class_session" ||
        op.entityType === "class_schedule" ||
        op.entityType === "cash_shift" ||
        op.entityType === "branch" ||
        op.entityType === "facility"
      ) {
        await finalize({
          status: "REJECTED",
          errorCode: "SERVER_AUTHORITATIVE",
          errorMessage: `${op.entityType} modifications are online-only and server-authoritative.`,
          conflict: {
            reason: "SERVER_AUTHORITATIVE",
            localSnapshot: op.payload,
            serverSnapshot: {},
          },
        });
        continue;
      }

      // ---- MEMBER CREATE (with server-side duplicate detection) ----
      if (op.entityType === "member" && op.operationType === "CREATE") {
        const allowed = await assertPerm(params.session, params.organizationId, "members.create", branchId);
        if (!allowed) {
          await finalize({
            status: "REJECTED",
            errorCode: "FORBIDDEN",
            errorMessage: "Permission members.create is required.",
          });
          continue;
        }
        const memberInput = offlineMemberCreateSchema.parse(op.payload);
        const candidates = await prisma.members.findMany({
          where: {
            organization_id: params.organizationId,
            archived_at: null,
            OR: [
              ...(memberInput.primaryPhone ? [{ primary_phone: memberInput.primaryPhone }] : []),
              ...(memberInput.email ? [{ email: memberInput.email }] : []),
              ...(memberInput.nationalId ? [{ national_id: memberInput.nationalId }] : []),
              {
                AND: [
                  { first_name: { equals: memberInput.firstName, mode: "insensitive" } },
                  { last_name: { equals: memberInput.lastName, mode: "insensitive" } },
                ],
              },
            ],
          },
          select: {
            id: true,
            member_number: true,
            first_name: true,
            last_name: true,
            primary_phone: true,
            email: true,
            national_id: true,
            date_of_birth: true,
            status: true,
          },
          take: 10,
        });

        const dupEval = evaluateDuplicates(
          {
            firstName: memberInput.firstName,
            lastName: memberInput.lastName,
            primaryPhone: memberInput.primaryPhone ?? null,
            email: memberInput.email ?? null,
            nationalId: memberInput.nationalId ?? null,
            dateOfBirth: memberInput.dateOfBirth ?? null,
          },
          candidates.map((c) => ({
            id: c.id,
            memberNumber: c.member_number,
            firstName: c.first_name,
            lastName: c.last_name,
            primaryPhone: c.primary_phone,
            email: c.email,
            nationalId: c.national_id,
            dateOfBirth: c.date_of_birth ? c.date_of_birth.toISOString().slice(0, 10) : null,
            status: c.status,
          })),
          {
            duplicateDetectionEnabled: true,
            allowSharedPhones: false,
            duplicatePhonePolicy: "warn",
            duplicateNationalIdPolicy: "block",
          },
        );

        if (dupEval.outcome === "exact" || dupEval.hasBlockingMatch) {
          const topMatch = dupEval.matches[0];
          await finalize({
            status: "CONFLICT",
            errorCode: "DUPLICATE_MEMBER",
            errorMessage: topMatch?.message ?? "Possible duplicate member detected.",
            conflict: {
              reason: "DUPLICATE_MEMBER",
              localSnapshot: op.payload,
              serverSnapshot: (topMatch ?? {}) as unknown as Record<string, unknown>,
            },
          });
          continue;
        }

        const memberNumber = `OFF-${randomUUID().slice(0, 8).toUpperCase()}`;
        const created = await prisma.members.create({
          data: {
            organization_id: params.organizationId,
            registration_branch_id: branchId,
            preferred_branch_id: branchId,
            member_number: memberNumber,
            first_name: memberInput.firstName,
            last_name: memberInput.lastName,
            primary_phone: memberInput.primaryPhone ?? null,
            email: memberInput.email ?? null,
            national_id: memberInput.nationalId ?? null,
            date_of_birth: memberInput.dateOfBirth ? new Date(memberInput.dateOfBirth) : null,
            gender: memberInput.gender ?? null,
            address: memberInput.address ?? null,
            emergency_contact_name: memberInput.emergencyContactName ?? null,
            emergency_contact_phone: memberInput.emergencyContactPhone ?? null,
            notes: memberInput.notes ?? null,
            status: "pending",
            created_by: params.session.userId,
          },
          select: { id: true },
        });
        await finalize({ status: "SYNCED", resultEntityId: created.id });
        continue;
      }

      // ---- MEMBER UPDATE (3-way field-level conflict check) ----
      if (op.entityType === "member" && op.operationType === "UPDATE") {
        const memberPatch = offlineMemberUpdateSchema.parse(op.payload);
        // Fetch member FIRST so authorization is strictly checked against the member's actual branch(es),
        // never a spoofed client-supplied op.branchId.
        const existingMember = await prisma.members.findFirst({
          where: { organization_id: params.organizationId, id: op.entityId, archived_at: null },
          select: {
            id: true,
            registration_branch_id: true,
            preferred_branch_id: true,
            first_name: true,
            last_name: true,
            primary_phone: true,
            email: true,
            date_of_birth: true,
            gender: true,
            address: true,
            emergency_contact_name: true,
            emergency_contact_phone: true,
            notes: true,
          },
        });
        if (!existingMember) {
          await finalize({
            status: "REJECTED",
            errorCode: "MEMBER_NOT_FOUND",
            errorMessage: "Member record not found in this organization.",
          });
          continue;
        }
        const memberBranches = Array.from(
          new Set(
            [existingMember.registration_branch_id, existingMember.preferred_branch_id].filter(
              (b): b is string => Boolean(b),
            ),
          ),
        );
        const allowedOrg = await assertPerm(params.session, params.organizationId, "members.update", null);
        let allowedBranch = allowedOrg;
        if (!allowedBranch) {
          for (const mb of memberBranches) {
            if (await assertPerm(params.session, params.organizationId, "members.update", mb)) {
              allowedBranch = true;
              break;
            }
          }
        }
        if (!allowedBranch) {
          await logSecurityEvent({
            organizationId: params.organizationId,
            branchId: existingMember.registration_branch_id,
            actorUserId: params.session.userId,
            eventType: "unauthorized_access",
            severity: "high",
            metadata: {
              action: "offline_member_update_cross_branch",
              memberId: existingMember.id,
              claimedBranchId: branchId,
            },
          });
          await finalize({
            status: "REJECTED",
            errorCode: "FORBIDDEN",
            errorMessage: "You do not have permission to update this member's branch record.",
          });
          continue;
        }

        const serverCurrent: Record<string, unknown> = {
          ...existingMember,
          date_of_birth: existingMember.date_of_birth
            ? existingMember.date_of_birth.toISOString().slice(0, 10)
            : null,
        };
        const dbPatch = mapMemberPatchToDbColumns(memberPatch);
        const dbBase = op.baseSnapshot ? mapMemberPatchToDbColumns(op.baseSnapshot) : null;

        const diff = computeThreeWayFieldDiff({
          baseSnapshot: dbBase,
          localPatch: dbPatch,
          serverCurrent,
          allowedFields: EDITABLE_MEMBER_FIELDS,
        });

        if (diff.hasConflicts) {
          await finalize({
            status: "CONFLICT",
            errorCode: "FIELD_CONFLICT",
            errorMessage: `Conflicting edits on: ${diff.conflictingFields.map((c) => c.field).join(", ")}`,
            conflict: {
              reason: "FIELD_CONFLICT",
              localSnapshot: dbPatch,
              serverSnapshot: serverCurrent,
              baseSnapshot: dbBase ?? {},
            },
          });
          continue;
        }

        if (Object.keys(diff.mergedPatch).length > 0) {
          const updateData: Prisma.membersUpdateInput = {
            ...diff.mergedPatch,
            updated_at: new Date(),
          } as Prisma.membersUpdateInput;
          if (typeof diff.mergedPatch.date_of_birth === "string") {
            updateData.date_of_birth = new Date(diff.mergedPatch.date_of_birth);
          }
          await prisma.members.update({
            where: { id: existingMember.id },
            data: updateData,
          });
        }
        await finalize({ status: "SYNCED", resultEntityId: existingMember.id });
        continue;
      }

      // ---- ATTENDANCE EVENT (strict server-side HMAC / replay / subscription check) ----
      if (op.entityType === "attendance_event") {
        if (!branchId) {
          await finalize({
            status: "REJECTED",
            errorCode: "VALIDATION_ERROR",
            errorMessage: "branchId is required for attendance synchronization.",
          });
          continue;
        }
        const canScan =
          (await assertPerm(params.session, params.organizationId, "attendance.check_in", branchId)) ||
          (await assertPerm(params.session, params.organizationId, "membership_access.validate", branchId));
        if (!canScan) {
          await finalize({
            status: "REJECTED",
            errorCode: "FORBIDDEN",
            errorMessage: "Insufficient attendance permission for this branch.",
          });
          continue;
        }

        const eventInput = offlineAttendanceEventSchema.parse(op.payload);

        // If dynamic QR expired in transit, NEVER auto-approve — verify signature and flag REQUIRES_REVIEW
        if (eventInput.qrToken && isDynamicQrToken(eventInput.qrToken)) {
          const verify = verifyDynamicQrToken(eventInput.qrToken);
          if (!verify.valid) {
            if (verify.reason === "expired") {
              await finalize({
                status: "REQUIRES_REVIEW",
                errorCode: "REQUIRES_REVIEW",
                errorMessage:
                  "Dynamic QR token expired before sync arrived. Flagged for staff review (entry not auto-approved).",
                conflict: {
                  reason: "EXPIRED_DYNAMIC_QR",
                  localSnapshot: {
                    clientEventId: eventInput.clientEventId,
                    deviceCapturedAt: op.clientCapturedAt,
                    entryMethod: eventInput.entryMethod,
                    branchId,
                  },
                  serverSnapshot: { reason: "expired", verifiedAt: serverTimestamp },
                },
              });
              continue;
            }
            await finalize({
              status: "REQUIRES_REVIEW",
              errorCode: "REQUIRES_REVIEW",
              errorMessage: "Dynamic QR signature could not be verified.",
              conflict: {
                reason: "INVALID_QR_SIGNATURE",
                localSnapshot: { clientEventId: eventInput.clientEventId, branchId },
                serverSnapshot: { reason: verify.reason ?? "invalid" },
              },
            });
            continue;
          }
        }

        // Delegate authoritative validation & check-in to the existing attendance engine
        const scanResult = await processAttendanceScan({
          actor: {
            organizationId: params.organizationId,
            actorUserId: params.session.userId,
            deviceId: null,
            deviceBoundBranchId: null,
            deviceBoundAccessPointId: null,
            deviceDirection: null,
            requestMeta: params.requestMeta,
          },
          branchId,
          entryMethod: eventInput.entryMethod === "qr" ? "qr" : "manual_search",
          qrToken: eventInput.qrToken ?? undefined,
          memberId: eventInput.memberId ?? undefined,
          scanMode: eventInput.scanMode,
          autoCheckIn: true,
          requestId: eventInput.clientEventId,
          idempotencyKey: op.idempotencyKey,
        });

        if (scanResult.success) {
          await finalize({
            status: "SYNCED",
            resultEntityId: scanResult.attendance?.id ?? scanResult.attemptId,
          });
        } else {
          const reason = scanResult.access.reason ?? "DENIED";
          const conflictReason = reason.includes("EXPIRED")
            ? "EXPIRED_SUBSCRIPTION"
            : reason.includes("FROZEN")
              ? "SUBSCRIPTION_FROZEN"
              : reason.includes("BRANCH")
                ? "BRANCH_ACCESS_DENIED"
                : reason.includes("DUPLICATE") || scanResult.access.decision === "ALREADY_CHECKED_IN"
                  ? "DUPLICATE_EVENT"
                  : "OTHER";
          await finalize({
            status: "REQUIRES_REVIEW",
            resultEntityId: scanResult.attemptId,
            errorCode: "REQUIRES_REVIEW",
            errorMessage:
              scanResult.access.messageEn ??
              `Attendance denied during server revalidation (${reason}). Flagged for review.`,
            conflict: {
              reason: conflictReason,
              localSnapshot: {
                clientEventId: eventInput.clientEventId,
                deviceCapturedAt: op.clientCapturedAt,
                branchId,
              },
              serverSnapshot: {
                decision: scanResult.access.decision,
                reason,
                attemptId: scanResult.attemptId,
              },
            },
          });
        }
        continue;
      }

      // ---- PAYMENT INTENT (STRICTLY provisional — NEVER issues invoice or activates plan) ----
      if (op.entityType === "payment_intent" && op.operationType === "CREATE") {
        if (!branchId) {
          await finalize({
            status: "REJECTED",
            errorCode: "VALIDATION_ERROR",
            errorMessage: "branchId is required for payment intent submission.",
          });
          continue;
        }
        const canCreate = await assertPerm(params.session, params.organizationId, "payments.create", branchId);
        if (!canCreate) {
          await finalize({
            status: "REJECTED",
            errorCode: "FORBIDDEN",
            errorMessage: "Permission payments.create is required.",
          });
          continue;
        }

        const intent = offlinePaymentIntentSchema.parse(op.payload);
        const inserted = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          INSERT INTO public.offline_payment_intents (
            organization_id, branch_id, member_id, subscription_id, payment_method,
            amount_cents, currency, cash_register_id, cash_shift_id,
            transfer_reference, notes, status, submitted_by, submitted_device_id,
            client_captured_at, idempotency_key
          ) VALUES (
            ${params.organizationId}::uuid,
            ${branchId}::uuid,
            ${intent.memberId ?? null}::uuid,
            ${intent.subscriptionId ?? null}::uuid,
            ${intent.paymentMethod},
            ${intent.amountCents},
            ${intent.currency.toUpperCase()},
            ${intent.cashRegisterId ?? null}::uuid,
            ${intent.cashShiftId ?? null}::uuid,
            ${intent.transferReference ?? null},
            ${intent.notes ?? null},
            'awaiting_verification',
            ${params.session.userId}::uuid,
            ${op.deviceId ?? null}::uuid,
            ${op.clientCapturedAt}::timestamptz,
            ${op.idempotencyKey}
          )
          ON CONFLICT (organization_id, idempotency_key) DO UPDATE SET
            updated_at = public.offline_payment_intents.updated_at
          RETURNING id
        `);

        await finalize({
          status: "REQUIRES_REVIEW",
          resultEntityId: inserted[0]?.id ?? null,
          errorCode: "AWAITING_VERIFICATION",
          errorMessage:
            "Provisional payment intent saved. Server verification required before invoice issuance or membership activation.",
        });
        continue;
      }

      await finalize({
        status: "REJECTED",
        errorCode: "VALIDATION_ERROR",
        errorMessage: `Unsupported operation: ${op.entityType}:${op.operationType}`,
      });
    } catch (err) {
      const isAppError = err instanceof AppError;
      const isZodError =
        Boolean(err && typeof err === "object" && "name" in err && (err as { name: string }).name === "ZodError");
      const isValidation = isAppError ? err.status >= 400 && err.status < 500 : isZodError;

      // Never persist/return raw Prisma or internal exception messages to clients
      let safeMessage = "Failed to process operation.";
      if (isAppError) {
        safeMessage = err.message;
      } else if (isZodError) {
        safeMessage = "Invalid operation payload.";
      } else {
        syncLogger.error("Unexpected sync push operation error", {
          organizationId: params.organizationId,
          userId: params.session.userId,
          entityType: op.entityType,
          operationType: op.operationType,
          error: err instanceof Error ? err.message : String(err),
        });
      }

      await finalize({
        status: isValidation ? "REJECTED" : "FAILED",
        errorCode: isValidation ? "VALIDATION_ERROR" : "SERVER_ERROR",
        errorMessage: safeMessage,
      });
    }
  }

  return { serverTimestamp, results };
}

/**
 * Incremental cursor-based read pull for offline caches.
 * Bounded page sizes; strict field allowlist; never dumps entire member databases.
 */
export async function pullIncrementalChanges(params: {
  session: SessionContext;
  organizationId: string;
  branchId: string | null;
  since: string | null;
}) {
  const prisma = getPrisma();
  const sinceDate = params.since ? new Date(params.since) : null;
  const validSince = sinceDate && Number.isFinite(sinceDate.getTime()) ? sinceDate : null;
  const now = new Date();
  const cachedAt = now.toISOString();

  const canViewMembers = await assertPerm(
    params.session,
    params.organizationId,
    "members.view",
    params.branchId,
  );
  const canViewSensitiveMember = await assertPerm(
    params.session,
    params.organizationId,
    "members.view_sensitive",
    params.branchId,
  );
  const canViewPlans = await assertPerm(
    params.session,
    params.organizationId,
    "membership_plans.view",
    params.branchId,
  );
  const canViewClasses = await assertPerm(
    params.session,
    params.organizationId,
    "class_scheduling.view",
    params.branchId,
  );
  const canViewCash = await assertPerm(
    params.session,
    params.organizationId,
    "cash_shifts.view",
    params.branchId,
  );

  const [org, branches, members, plans, classes, cashShifts] = await Promise.all([
    canViewPlans
      ? prisma.organizations.findUnique({
          where: { id: params.organizationId },
          select: { currency_code: true },
        })
      : Promise.resolve(null),
    prisma.branches.findMany({
      where: {
        organization_id: params.organizationId,
        archived_at: null,
        ...(params.branchId ? { id: params.branchId } : {}),
      },
      select: { id: true, organization_id: true, name: true, branch_code: true, timezone: true, status: true, updated_at: true },
      take: 50,
    }),
    canViewMembers
      ? prisma.members.findMany({
          where: {
            organization_id: params.organizationId,
            archived_at: null,
            ...(params.branchId
              ? { OR: [{ registration_branch_id: params.branchId }, { preferred_branch_id: params.branchId }] }
              : {}),
            ...(validSince ? { updated_at: { gt: validSince } } : {}),
          },
          select: {
            id: true,
            organization_id: true,
            registration_branch_id: true,
            member_number: true,
            first_name: true,
            last_name: true,
            primary_phone: true,
            email: true,
            status: true,
            updated_at: true,
            membership_subscriptions: {
              where: { status: { in: ["active", "frozen", "pending_payment"] } },
              orderBy: { end_date: "desc" },
              take: 1,
              select: {
                status: true,
                end_date: true,
                membership_plans: { select: { name: true } },
              },
            },
          },
          orderBy: { updated_at: "desc" },
          take: 250,
        })
      : Promise.resolve([]),
    canViewPlans
      ? prisma.membership_plans.findMany({
          where: {
            organization_id: params.organizationId,
            archived_at: null,
            status: "active",
            ...(validSince ? { updated_at: { gt: validSince } } : {}),
          },
          select: { id: true, organization_id: true, name: true, status: true, updated_at: true },
          take: 100,
        })
      : Promise.resolve([]),
    canViewClasses
      ? prisma.class_sessions.findMany({
          where: {
            organization_id: params.organizationId,
            ...(params.branchId ? { branch_id: params.branchId } : {}),
            starts_at: {
              gte: new Date(now.getTime() - 24 * 60 * 60 * 1000),
              lte: new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000),
            },
          },
          select: {
            id: true,
            organization_id: true,
            branch_id: true,
            starts_at: true,
            ends_at: true,
            capacity: true,
            booked_count: true,
            status: true,
            updated_at: true,
            classes: { select: { name: true } },
          },
          orderBy: { starts_at: "asc" },
          take: 200,
        })
      : Promise.resolve([]),
    canViewCash
      ? prisma.cash_shifts.findMany({
          where: {
            organization_id: params.organizationId,
            status: "open",
            ...(params.branchId ? { branch_id: params.branchId } : {}),
          },
          select: {
            id: true,
            organization_id: true,
            branch_id: true,
            register_id: true,
            shift_number: true,
            currency_code: true,
            opening_balance: true,
            status: true,
            opened_at: true,
            updated_at: true,
          },
          take: 30,
        })
      : Promise.resolve([]),
  ]);

  return {
    success: true,
    serverTimestamp: cachedAt,
    branches: branches.map((b) => ({
      id: b.id,
      organizationId: b.organization_id,
      name: b.name,
      code: b.branch_code,
      timezone: b.timezone,
      status: b.status,
      updatedAt: b.updated_at.toISOString(),
      cachedAt,
    })),
    members: members.map((m) => {
      const sub = m.membership_subscriptions[0];
      return {
        id: m.id,
        organizationId: m.organization_id,
        branchId: m.registration_branch_id,
        memberNumber: m.member_number,
        fullName: `${m.first_name} ${m.last_name}`.trim(),
        phone: canViewSensitiveMember ? m.primary_phone : maskPhone(m.primary_phone),
        email: canViewSensitiveMember ? m.email : maskEmail(m.email),
        status: m.status,
        activeSubscriptionStatus: sub?.status ?? null,
        activeSubscriptionEndDate: sub ? sub.end_date.toISOString().slice(0, 10) : null,
        activePlanName: sub?.membership_plans?.name ?? null,
        photoUrl: null,
        updatedAt: m.updated_at.toISOString(),
        cachedAt,
      };
    }),
    plans: plans.map((p) => ({
      id: p.id,
      organizationId: p.organization_id,
      name: p.name,
      durationDays: 0,
      priceCents: 0,
      currency: org?.currency_code ?? "",
      isActive: p.status === "active",
      allowFreeze: false,
      maxFreezeDays: null,
      updatedAt: p.updated_at.toISOString(),
      cachedAt,
    })),
    classes: classes.map((c) => ({
      id: c.id,
      kind: "session" as const,
      organizationId: c.organization_id,
      branchId: c.branch_id,
      title: c.classes?.name ?? "Class Session",
      className: c.classes?.name ?? "Class Session",
      trainerName: null,
      facilityName: null,
      startsAt: c.starts_at.toISOString(),
      endsAt: c.ends_at.toISOString(),
      status: c.status,
      capacity: c.capacity,
      bookedCount: c.booked_count,
      recurrenceSummary: null,
      updatedAt: c.updated_at.toISOString(),
      cachedAt,
    })),
    cashShifts: cashShifts.map((s) => ({
      id: s.id,
      organizationId: s.organization_id,
      branchId: s.branch_id,
      registerId: s.register_id,
      registerName: s.shift_number,
      shiftNumber: s.shift_number,
      status: s.status,
      openingBalanceCents: Math.round(Number(s.opening_balance) * 100),
      currency: s.currency_code,
      openedAt: s.opened_at.toISOString(),
      updatedAt: s.updated_at.toISOString(),
      cachedAt,
    })),
  };
}

export async function resolveSyncConflict(params: {
  session: SessionContext;
  organizationId: string;
  input: z.infer<typeof resolveConflictSchema>;
}) {
  const prisma = getPrisma();
  const data = resolveConflictSchema.parse(params.input);

  const rows = await prisma.$queryRaw<
    Array<{
      id: string;
      branch_id: string | null;
      sync_operation_id: string;
      entity_type: string;
      entity_id: string;
      conflict_reason: string;
      local_snapshot: Record<string, unknown>;
      resolution_status: string;
    }>
  >(Prisma.sql`
    SELECT id, branch_id, sync_operation_id, entity_type, entity_id,
           conflict_reason, local_snapshot, resolution_status
    FROM public.sync_conflicts
    WHERE organization_id = ${params.organizationId}::uuid
      AND id = ${data.conflictId}::uuid
    LIMIT 1
  `);
  const conflict = rows[0];
  if (!conflict) throw AppError.notFound("Conflict record not found.");
  if (conflict.resolution_status !== "OPEN") {
    throw AppError.conflict("Conflict has already been resolved.");
  }

  const requiredPerm =
    conflict.entity_type === "attendance_event"
      ? "sync.review_attendance"
      : "sync.resolve_conflict";
  const allowed = await assertPerm(
    params.session,
    params.organizationId,
    requiredPerm,
    conflict.branch_id,
  );
  if (!allowed) {
    throw AppError.forbidden(`Permission ${requiredPerm} is required to resolve this conflict.`);
  }

  await prisma.$executeRaw(Prisma.sql`
    UPDATE public.sync_conflicts
    SET resolution_status = ${data.resolution},
        resolution_notes = ${data.notes ?? null},
        resolved_by = ${params.session.userId}::uuid,
        resolved_at = now()
    WHERE organization_id = ${params.organizationId}::uuid
      AND id = ${conflict.id}::uuid
  `);

  await prisma.$executeRaw(Prisma.sql`
    UPDATE public.sync_operations
    SET status = ${data.resolution === "REJECTED" || data.resolution === "DISMISSED" ? "REJECTED" : "SYNCED"},
        server_processed_at = now()
    WHERE organization_id = ${params.organizationId}::uuid
      AND id = ${conflict.sync_operation_id}::uuid
  `);

  await logAuditEvent({
    organizationId: params.organizationId,
    branchId: conflict.branch_id,
    actorUserId: params.session.userId,
    action: "sync.conflict.resolve",
    entityType: conflict.entity_type,
    entityId: conflict.entity_id,
    changes: [
      { fieldName: "conflict_resolution", oldValue: conflict.resolution_status, newValue: data.resolution },
      ...(data.notes ? [{ fieldName: "resolution_notes", newValue: data.notes }] : []),
    ],
  });

  return { success: true, conflictId: conflict.id, resolution: data.resolution };
}

export async function reviewOfflinePaymentIntent(params: {
  session: SessionContext;
  organizationId: string;
  input: z.infer<typeof reviewPaymentIntentSchema>;
}) {
  const prisma = getPrisma();
  const data = reviewPaymentIntentSchema.parse(params.input);

  const rows = await prisma.$queryRaw<
    Array<{ id: string; branch_id: string; status: string; submitted_by: string }>
  >(Prisma.sql`
    SELECT id, branch_id, status, submitted_by
    FROM public.offline_payment_intents
    WHERE organization_id = ${params.organizationId}::uuid
      AND id = ${data.intentId}::uuid
    LIMIT 1
  `);
  const intent = rows[0];
  if (!intent) throw AppError.notFound("Payment intent not found.");
  if (intent.status !== "awaiting_verification") {
    throw AppError.conflict("Payment intent has already been processed.");
  }

  const allowed = await assertPerm(
    params.session,
    params.organizationId,
    "sync.review_payment_intents",
    intent.branch_id,
  );
  if (!allowed) {
    throw AppError.forbidden("Permission sync.review_payment_intents is required.");
  }

  const nextStatus = data.decision === "reject" ? "rejected" : "cancelled";
  await prisma.$executeRaw(Prisma.sql`
    UPDATE public.offline_payment_intents
    SET status = ${nextStatus},
        rejection_reason = ${data.reason},
        verified_by = ${params.session.userId}::uuid,
        verified_at = now()
    WHERE organization_id = ${params.organizationId}::uuid
      AND id = ${intent.id}::uuid
  `);

  await logAuditEvent({
    organizationId: params.organizationId,
    branchId: intent.branch_id,
    actorUserId: params.session.userId,
    action: `sync.payment_intent.${nextStatus}`,
    entityType: "payment_intent",
    entityId: intent.id,
    changes: [
      { fieldName: "status", oldValue: intent.status, newValue: nextStatus },
      { fieldName: "rejection_reason", newValue: data.reason },
    ],
  });

  return { success: true, intentId: intent.id, status: nextStatus };
}
