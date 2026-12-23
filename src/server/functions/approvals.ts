import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import type { Prisma } from "@/server/db/generated/prisma/client";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import {
  checkApprovalEligibility,
  computeNextApprovalState,
  isSnapshotStale,
  type ApprovalStatus,
} from "@/server/approvals/engine";
import { executeApprovedRequest } from "@/server/approvals/executors";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { hashCanonicalJson } from "@/server/lib/security";
import {
  cancelApprovalRequestSchema,
  decideApprovalRequestSchema,
  submitApprovalRequestSchema,
  upsertApprovalPolicySchema,
} from "@/features/approvals/schemas";
import { listParamsSchema } from "@/features/organization/schemas";

export const listApprovalPoliciesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "approvals.view");
    const prisma = getPrisma();

    const rows = await prisma.approval_policies.findMany({
      where: { organization_id: orgId },
      include: {
        roles: { select: { name: true, code: true } },
        permissions: { select: { code: true } },
      },
      orderBy: { action_code: "asc" },
    });

    return rows.map((p) => ({
      id: p.id,
      actionCode: p.action_code,
      requiredRoleName: p.roles?.name ?? null,
      requiredPermissionCode: p.permissions?.code ?? null,
      approvalLevels: p.approval_levels,
      isActive: p.is_active,
    }));
  });

export const upsertApprovalPolicyFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => upsertApprovalPolicySchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "approvals.policies.manage");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    return prisma.$transaction(async (tx) => {
      const policy = await tx.approval_policies.upsert({
        where: {
          organization_id_action_code: {
            organization_id: orgId,
            action_code: data.actionCode,
          },
        },
        create: {
          organization_id: orgId,
          action_code: data.actionCode,
          required_role_id: data.requiredRoleId ?? null,
          required_permission_id: data.requiredPermissionId ?? null,
          approval_levels: data.approvalLevels,
          is_active: data.isActive,
        },
        update: {
          required_role_id: data.requiredRoleId ?? null,
          required_permission_id: data.requiredPermissionId ?? null,
          approval_levels: data.approvalLevels,
          is_active: data.isActive,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "approval_policy.upserted",
          entityType: "approval_policy",
          entityId: policy.id,
          ...meta,
        },
        tx,
      );
      return { id: policy.id };
    });
  });

export interface ApprovalRequestRow {
  id: string;
  requestType: string;
  entityType: string;
  requestedByName: string;
  branchName: string | null;
  status: string;
  executionStatus: string;
  currentLevel: number;
  requiredLevels: number;
  reason: string;
  createdAt: string;
}

export const listApprovalRequestsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listParamsSchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<ApprovalRequestRow[]> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "approvals.view", data.branchId ?? null);
    const prisma = getPrisma();

    const rows = await prisma.approval_requests.findMany({
      where: {
        organization_id: orgId,
        ...(data.status ? { status: data.status } : {}),
        ...(data.branchId ? { branch_id: data.branchId } : {}),
      },
      include: {
        app_users: { select: { full_name: true } },
        branches: { select: { name: true } },
      },
      orderBy: { created_at: "desc" },
      take: data.pageSize,
    });

    return rows.map((r) => ({
      id: r.id,
      requestType: r.request_type,
      entityType: r.entity_type,
      requestedByName: r.app_users.full_name,
      branchName: r.branches?.name ?? null,
      status: r.status,
      executionStatus: r.execution_status,
      currentLevel: r.current_level,
      requiredLevels: r.required_levels,
      reason: r.reason,
      createdAt: r.created_at.toISOString(),
    }));
  });

export const submitApprovalRequestFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => submitApprovalRequestSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "approvals.request", data.branchId ?? null);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    if (data.idempotencyKey) {
      const existing = await prisma.approval_requests.findFirst({
        where: { organization_id: orgId, idempotency_key: data.idempotencyKey },
        select: { id: true, status: true },
      });
      if (existing) return { id: existing.id, status: existing.status, deduplicated: true };
    }

    const policy = await prisma.approval_policies.findUnique({
      where: {
        organization_id_action_code: { organization_id: orgId, action_code: data.requestType },
      },
    });
    const requiredLevels = policy?.is_active ? policy.approval_levels : 1;
    const snapshotHash = data.originalDataSnapshot
      ? hashCanonicalJson(data.originalDataSnapshot)
      : null;

    return prisma.$transaction(async (tx) => {
      const req = await tx.approval_requests.create({
        data: {
          organization_id: orgId,
          branch_id: data.branchId ?? null,
          policy_id: policy?.id ?? null,
          request_type: data.requestType,
          entity_type: data.entityType,
          entity_id: data.entityId ?? null,
          requested_by: session.userId,
          status: "pending",
          current_level: 0,
          required_levels: requiredLevels,
          request_payload: data.requestPayload as Prisma.InputJsonValue,
          original_data_snapshot: (data.originalDataSnapshot ?? undefined) as
            | Prisma.InputJsonValue
            | undefined,
          original_snapshot_hash: snapshotHash,
          reason: data.reason,
          execution_status: "not_executed",
          idempotency_key: data.idempotencyKey ?? null,
        },
      });

      await tx.approval_actions.create({
        data: {
          approval_request_id: req.id,
          action: "submit",
          step_level: 1,
          action_by: session.userId,
          comments: data.reason,
        },
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: data.branchId ?? null,
          actorUserId: session.userId,
          action: "approval_request.submitted",
          entityType: "approval_request",
          entityId: req.id,
          approvalRequestId: req.id,
          ...meta,
        },
        tx,
      );

      return { id: req.id, status: req.status, deduplicated: false };
    });
  });

export const decideApprovalRequestFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => decideApprovalRequestSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const request = await prisma.approval_requests.findFirst({
      where: { id: data.requestId, organization_id: orgId },
      include: { approval_actions: { where: { action: "approve" }, select: { action_by: true } } },
    });
    if (!request) throw AppError.notFound("Approval request");

    await requirePermission(session, orgId, "approvals.approve", request.branch_id);

    const eligibility = checkApprovalEligibility({
      status: request.status as ApprovalStatus,
      requestedBy: request.requested_by,
      actorUserId: session.userId,
      priorApproverIds: request.approval_actions.map((a) => a.action_by),
    });

    if (!eligibility.allowed) {
      if (eligibility.code === "SELF_APPROVAL") {
        await logSecurityEvent({
          organizationId: orgId,
          branchId: request.branch_id,
          actorUserId: session.userId,
          eventType: "self_approval_attempt",
          severity: "high",
          metadata: { requestId: request.id },
          ...meta,
        });
      }
      throw AppError.forbidden(eligibility.message ?? "Approval action not allowed.");
    }

    const next = computeNextApprovalState(
      data.decision,
      request.current_level,
      request.required_levels,
    );

    // Separate approval outcome from execution outcome (stale snapshot check)
    let executionStatus = request.execution_status;
    let executionError: string | null = null;
    if (next.status === "approved") {
      if (isSnapshotStale(request.original_snapshot_hash, data.currentEntitySnapshot)) {
        executionStatus = "execution_failed";
        executionError = "Target record changed since submission (stale snapshot).";
      } else {
        executionStatus = "not_executed";
      }
    }

    return prisma.$transaction(async (tx) => {
      await tx.approval_actions.create({
        data: {
          approval_request_id: request.id,
          action: data.decision,
          step_level: Math.max(1, next.nextLevel),
          action_by: session.userId,
          comments: data.comments ?? null,
        },
      });

      const updated = await tx.approval_requests.update({
        where: { id: request.id },
        data: {
          status: next.status,
          current_level: next.nextLevel,
          completed_at: next.completed ? new Date() : null,
          execution_status: executionStatus,
          execution_error: executionError,
        },
      });

      if (executionStatus === "execution_failed") {
        await tx.approval_actions.create({
          data: {
            approval_request_id: request.id,
            action: "execution_failed",
            step_level: Math.max(1, next.nextLevel),
            action_by: session.userId,
            comments: executionError,
          },
        });
      } else if (next.status === "approved") {
        const execOutcome = await executeApprovedRequest(tx, {
          organizationId: orgId,
          requestId: request.id,
          requestType: request.request_type,
          branchId: request.branch_id,
          entityId: request.entity_id,
          payload: (request.request_payload as Record<string, unknown> | null) ?? {},
          approverUserId: session.userId,
          comments: data.comments ?? null,
          requestMeta: meta,
        });
        if (execOutcome.handled) {
          executionStatus = execOutcome.executionStatus;
          executionError = execOutcome.executionError;
          await tx.approval_requests.update({
            where: { id: request.id },
            data: {
              execution_status: executionStatus,
              execution_error: executionError,
              executed_at: executionStatus === "executed" ? new Date() : null,
            },
          });
          await tx.approval_actions.create({
            data: {
              approval_request_id: request.id,
              action: executionStatus === "executed" ? "execute" : "execution_failed",
              step_level: Math.max(1, next.nextLevel),
              action_by: session.userId,
              comments: executionError ?? `Executed ${request.request_type}`,
            },
          });
        }
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: request.branch_id,
          actorUserId: session.userId,
          action: `approval_request.${data.decision}d`,
          entityType: "approval_request",
          entityId: request.id,
          approvalRequestId: request.id,
          ...meta,
          changes: [{ fieldName: "status", oldValue: request.status, newValue: next.status }],
        },
        tx,
      );

      return {
        id: updated.id,
        status: updated.status,
        executionStatus,
        executionError,
      };
    });
  });

export const cancelApprovalRequestFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => cancelApprovalRequestSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    return prisma.$transaction(async (tx) => {
      const request = await tx.approval_requests.findFirst({
        where: {
          id: data.requestId,
          organization_id: orgId,
          requested_by: session.userId,
          status: "pending",
        },
      });
      if (!request) throw AppError.notFound("Pending approval request owned by you");

      await tx.approval_requests.update({
        where: { id: request.id },
        data: { status: "cancelled", completed_at: new Date() },
      });
      await tx.approval_actions.create({
        data: {
          approval_request_id: request.id,
          action: "cancel",
          step_level: 1,
          action_by: session.userId,
          comments: data.comments ?? "Cancelled by requester",
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: request.branch_id,
          actorUserId: session.userId,
          action: "approval_request.cancelled",
          entityType: "approval_request",
          entityId: request.id,
          approvalRequestId: request.id,
          ...meta,
        },
        tx,
      );
      return { ok: true };
    });
  });
