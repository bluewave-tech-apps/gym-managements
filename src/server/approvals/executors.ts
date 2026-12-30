import type { Prisma } from "@/server/db/generated/prisma/client";
import { logAuditEvent } from "@/server/lib/audit";
import { generateReferenceCode } from "@/server/memberships/codes";
import { isoDateToUtcDate, todayInTimezone, toIsoDateString } from "@/server/memberships/dates";
import { recordScheduleChange } from "@/server/scheduling/audit";
import { queueSchedulingDomainEvent } from "@/server/scheduling/notifications";
import { getSessionBookingSummary } from "@/server/scheduling/booking-integration";
import type { BookingImpactPolicy } from "@/server/scheduling/types";

export interface ExecuteApprovedRequestInput {
  organizationId: string;
  requestId: string;
  requestType: string;
  branchId: string | null;
  entityId: string | null;
  payload: Record<string, unknown>;
  approverUserId: string;
  comments?: string | null;
  requestMeta?: {
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  };
}

export interface ExecutionOutcome {
  handled: boolean;
  executionStatus: "executed" | "execution_failed" | "skipped";
  executionError: string | null;
}

/**
 * Post-approval execution dispatcher executed transactionally inside `decideApprovalRequestFn`.
 * Covers: `payments.refund`, `subscriptions.discount`, `freezes.approve`,
 * `subscription_cancellations.approve`, and `entitlements.adjust`.
 */
export async function executeApprovedRequest(
  tx: Prisma.TransactionClient,
  input: ExecuteApprovedRequestInput,
): Promise<ExecutionOutcome> {
  const { organizationId, requestId, requestType, payload, approverUserId } = input;
  const now = new Date();

  try {
    switch (requestType) {
      case "refunds.approve": {
        const refundRequestId = String(payload.refundRequestId ?? input.entityId ?? "");
        if (!refundRequestId) {
          return { handled: true, executionStatus: "execution_failed", executionError: "Missing refundRequestId." };
        }
        const req = await tx.refund_requests.findFirst({
          where: { id: refundRequestId, organization_id: organizationId },
        });
        if (!req) {
          return { handled: true, executionStatus: "execution_failed", executionError: "Refund request not found." };
        }
        if (req.status === "pending_approval" || req.status === "requested") {
          await tx.refund_requests.update({
            where: { id: req.id },
            data: {
              status: "approved",
              decided_by: approverUserId,
              decided_at: now,
              decision_notes: input.comments ?? "Approved via approval workflow",
            },
          });
          await tx.notifications.createMany({
            data: [
              {
                organization_id: organizationId,
                branch_id: req.branch_id,
                definition_code: "refund.approved",
                member_id: req.member_id,
                recipient_user_id: req.requested_by,
                entity_type: "refund_request",
                entity_id: req.id,
                channel: "in_app",
                payload: { request_number: req.request_number },
                dedupe_key: `refund.approved:${req.id}`,
              },
            ],
            skipDuplicates: true,
          });
        }
        await logAuditEvent(
          {
            organizationId,
            branchId: input.branchId,
            actorUserId: approverUserId,
            action: "refund_request.approved_via_workflow",
            entityType: "refund_request",
            entityId: refundRequestId,
            approvalRequestId: requestId,
            ...input.requestMeta,
          },
          tx,
        );
        return { handled: true, executionStatus: "executed", executionError: null };
      }

      case "cash_reconciliation.approve": {
        const reconciliationId = String(payload.reconciliationId ?? "");
        if (reconciliationId) {
          await tx.$queryRaw`
            SELECT * FROM app_security.decide_cash_reconciliation(
              ${organizationId}::uuid,
              ${reconciliationId}::uuid,
              'approve'::text,
              ${approverUserId}::uuid,
              ${input.comments ?? "Approved via approval workflow"}::text
            )
          `;
        }
        return { handled: true, executionStatus: "executed", executionError: null };
      }

      case "cash_adjustment.approve": {
        const shiftId = String(payload.shiftId ?? input.entityId ?? "");
        const direction = payload.direction === "out" ? "out" : "in";
        const amount = String(payload.amount ?? "0");
        const reason = String(payload.reason ?? input.comments ?? "Approved cash adjustment");
        const idempotencyKey = payload.idempotencyKey ? String(payload.idempotencyKey) : `cash_adj:${requestId}`;
        if (shiftId) {
          await tx.$queryRaw`
            SELECT * FROM app_security.record_cash_shift_movement(
              ${organizationId}::uuid,
              ${shiftId}::uuid,
              'adjustment'::text,
              ${direction}::text,
              ${amount}::numeric,
              ${reason}::text,
              ${approverUserId}::uuid,
              ${approverUserId}::uuid,
              ${requestId}::uuid,
              ${idempotencyKey}::text,
              ${input.requestMeta?.requestId ?? null}::text
            )
          `;
        }
        return { handled: true, executionStatus: "executed", executionError: null };
      }

      case "payments.refund": {
        const paymentId = String(payload.paymentId ?? "");
        const amount = String(payload.amount ?? "0");
        let currencyCode = payload.currencyCode ? String(payload.currencyCode).trim().toUpperCase() : "";
        if (!currencyCode) {
          const payment = await tx.payments.findFirst({
            where: { id: paymentId, organization_id: organizationId },
            select: { currency_code: true },
          });
          if (!payment) {
            return {
              handled: true,
              executionStatus: "execution_failed",
              executionError: "Payment not found for refund approval.",
            };
          }
          currencyCode = payment.currency_code;
        }
        const reason = String(payload.reason ?? input.comments ?? "Approved refund");
        const referenceNumber = payload.referenceNumber ? String(payload.referenceNumber) : null;
        const idempotencyKey = payload.idempotencyKey ? String(payload.idempotencyKey) : `approval:${requestId}`;

        const settings = await tx.membership_settings.findUnique({
          where: { organization_id: organizationId },
        });
        const refundNumber = generateReferenceCode(settings?.refund_code_prefix ?? "REF");

        await tx.$queryRaw`
          SELECT * FROM app_security.process_payment_refund(
            ${organizationId}::uuid,
            ${paymentId}::uuid,
            ${refundNumber}::text,
            ${amount}::numeric,
            ${currencyCode}::char(3),
            ${reason}::text,
            ${referenceNumber}::text,
            ${requestId}::uuid,
            ${approverUserId}::uuid,
            ${idempotencyKey}::text
          )
        `;

        await logAuditEvent(
          {
            organizationId,
            branchId: input.branchId,
            actorUserId: approverUserId,
            action: "payment.refund_executed_via_approval",
            entityType: "payment",
            entityId: paymentId || null,
            approvalRequestId: requestId,
            ...input.requestMeta,
          },
          tx,
        );
        return { handled: true, executionStatus: "executed", executionError: null };
      }

      case "subscriptions.discount": {
        const subscriptionId = String(payload.subscriptionId ?? input.entityId ?? "");
        if (subscriptionId) {
          const sub = await tx.membership_subscriptions.findFirst({
            where: { id: subscriptionId, organization_id: organizationId },
          });
          if (sub && sub.status === "pending_approval") {
            await tx.membership_subscriptions.update({
              where: { id: sub.id },
              data: { status: "pending_payment", updated_by: approverUserId },
            });
            await tx.subscription_status_history.create({
              data: {
                organization_id: organizationId,
                subscription_id: sub.id,
                from_status: "pending_approval",
                to_status: "pending_payment",
                reason: "Discount approved",
                source: "approval",
                actor_user_id: approverUserId,
                metadata: { approvalRequestId: requestId },
              },
            });
          }
        }
        return { handled: true, executionStatus: "executed", executionError: null };
      }

      case "freezes.approve": {
        const freezeId = String(payload.freezeId ?? input.entityId ?? "");
        const freeze = await tx.membership_freezes.findFirst({
          where: { id: freezeId, organization_id: organizationId },
          include: {
            membership_subscriptions: { include: { branches: { select: { timezone: true } } } },
          },
        });
        if (!freeze) {
          return { handled: true, executionStatus: "execution_failed", executionError: "Freeze record not found." };
        }
        if (freeze.status !== "pending") {
          return { handled: true, executionStatus: "skipped", executionError: `Freeze is already '${freeze.status}'.` };
        }

        const sub = freeze.membership_subscriptions;
        const today = todayInTimezone(sub.branches.timezone);
        const startIso = toIsoDateString(freeze.start_date);
        const shouldActivateNow = startIso <= today && sub.status === "active";

        await tx.membership_freezes.update({
          where: { id: freeze.id },
          data: {
            status: shouldActivateNow ? "active" : "approved",
            approved_by: approverUserId,
            decided_by: approverUserId,
            approved_at: now,
          },
        });

        if (shouldActivateNow) {
          const newEnd = new Date(sub.end_date.getTime() + freeze.planned_days * 86_400_000);
          await tx.membership_subscriptions.update({
            where: { id: sub.id },
            data: { status: "frozen", end_date: newEnd, status_reason: freeze.reason, updated_by: approverUserId },
          });
          await tx.$queryRaw`
            SELECT app_security.apply_freeze_to_entitlements(
              ${organizationId}::uuid,
              ${sub.id}::uuid,
              ${freeze.planned_days}::integer,
              'freeze'::text
            )
          `;
          await tx.subscription_branch_access.updateMany({
            where: { organization_id: organizationId, subscription_id: sub.id },
            data: { valid_until_exclusive: isoDateToUtcDate(toIsoDateString(new Date(newEnd.getTime() + 86_400_000))) },
          });
          await tx.subscription_status_history.create({
            data: {
              organization_id: organizationId,
              subscription_id: sub.id,
              from_status: "active",
              to_status: "frozen",
              reason: freeze.reason,
              source: "freeze",
              actor_user_id: approverUserId,
              metadata: { freezeId: freeze.id, approvalRequestId: requestId },
            },
          });
        }

        await tx.notifications.createMany({
          data: [
            {
              organization_id: organizationId,
              branch_id: sub.branch_id,
              definition_code: "freeze.approved",
              member_id: sub.member_id,
              entity_type: "subscription_freeze",
              entity_id: freeze.id,
              channel: "in_app",
              payload: { subscription_number: sub.subscription_number, freeze_id: freeze.id },
              dedupe_key: `freeze.approved:${freeze.id}`,
            },
          ],
          skipDuplicates: true,
        });

        return { handled: true, executionStatus: "executed", executionError: null };
      }

      case "subscription_cancellations.approve": {
        const cancellationId = String(payload.cancellationId ?? input.entityId ?? "");
        const req = await tx.subscription_cancellation_requests.findFirst({
          where: { id: cancellationId, organization_id: organizationId },
          include: { membership_subscriptions: { select: { subscription_number: true, member_id: true } } },
        });
        if (!req) {
          return { handled: true, executionStatus: "execution_failed", executionError: "Cancellation request not found." };
        }
        const nextStatus = req.refund_required && Number(req.refund_amount ?? 0) > 0 ? "refund_pending" : "cancellation_pending";
        await tx.subscription_cancellation_requests.update({
          where: { id: req.id },
          data: { status: nextStatus, approved_by: approverUserId, approved_at: now },
        });
        await tx.notifications.createMany({
          data: [
            {
              organization_id: organizationId,
              branch_id: req.branch_id,
              definition_code: "cancellation.approved",
              member_id: req.membership_subscriptions.member_id,
              entity_type: "subscription_cancellation",
              entity_id: req.id,
              channel: "in_app",
              payload: { subscription_number: req.membership_subscriptions.subscription_number },
              dedupe_key: `cancellation.approved:${req.id}`,
            },
          ],
          skipDuplicates: true,
        });
        return { handled: true, executionStatus: "executed", executionError: null };
      }

      case "entitlements.adjust": {
        const entitlementId = String(payload.entitlementId ?? input.entityId ?? "");
        const branchId = String(payload.branchId ?? input.branchId ?? "");
        const quantity = Math.abs(Number(payload.quantity ?? 0));
        const deltaSign = Number(payload.deltaSign ?? 1) >= 0 ? 1 : -1;
        const reason = String(payload.reason ?? input.comments ?? "Approved entitlement adjustment");
        const adjustmentReference = payload.adjustmentReference ? String(payload.adjustmentReference) : null;
        const idempotencyKey = payload.idempotencyKey ? String(payload.idempotencyKey) : `ent_adj_approval:${requestId}`;

        await tx.$queryRaw`
          SELECT * FROM app_security.apply_entitlement_operation(
            ${organizationId}::uuid,
            ${entitlementId}::uuid,
            ${branchId}::uuid,
            'adjustment'::text,
            ${quantity}::integer,
            'manual_adjustment'::text,
            'approval_request'::text,
            ${requestId}::uuid,
            ${idempotencyKey}::text,
            NULL::date,
            ${approverUserId}::uuid,
            ${reason}::text,
            ${adjustmentReference}::text,
            ${approverUserId}::uuid,
            ${now.toISOString()}::timestamptz,
            NULL::uuid,
            ${deltaSign}::integer
          )
        `;
        return { handled: true, executionStatus: "executed", executionError: null };
      }

      case "class_scheduling.late_cancel": {
        const sessionId = String(payload.sessionId ?? input.entityId ?? "");
        const reason = String(payload.reason ?? input.comments ?? "Approved late cancellation");
        const policy = (payload.bookingImpactPolicy as BookingImpactPolicy) ?? "PRESERVE_AND_NOTIFY";
        const sess = await tx.class_sessions.findFirst({
          where: { organization_id: organizationId, id: sessionId },
          include: { classes: { select: { name: true } } },
        });
        if (!sess) {
          return { handled: true, executionStatus: "execution_failed", executionError: "Class session not found." };
        }
        if (sess.status === "completed" || sess.status === "cancelled") {
          return { handled: true, executionStatus: "skipped", executionError: null };
        }
        const bk = await getSessionBookingSummary(tx, organizationId, sess.id);
        await tx.class_sessions.update({
          where: { id: sess.id },
          data: {
            status: "cancelled",
            booking_availability: "closed",
            cancel_reason: reason,
            cancelled_at: now,
            cancelled_by: approverUserId,
            updated_by: approverUserId,
          },
        });
        await tx.session_status_history.create({
          data: {
            organization_id: organizationId,
            session_id: sess.id,
            from_status: sess.status,
            to_status: "cancelled",
            reason,
            actor_user_id: approverUserId,
            metadata: { approvalRequestId: requestId, bookingImpactPolicy: policy },
          },
        });
        await recordScheduleChange(tx, {
          organizationId,
          branchId: sess.branch_id,
          scheduleId: sess.schedule_id,
          sessionId: sess.id,
          entityType: "session",
          action: "class_session.late_cancelled_approved",
          fieldChanges: [{ field: "status", oldValue: sess.status, newValue: "cancelled" }],
          bookingImpactPolicy: policy,
          affectedBookingCount: bk.confirmedCount + bk.pendingCount,
          reason,
          approvalRequestId: requestId,
          actorUserId: approverUserId,
          ...input.requestMeta,
        });
        await queueSchedulingDomainEvent(tx, {
          organizationId,
          branchId: sess.branch_id,
          eventType: "class_session.cancelled",
          aggregateType: "class_session",
          aggregateId: sess.id,
          idempotencyKey: `session_cancel_app:${requestId}`,
          payload: {
            session_id: sess.id,
            class_name: sess.classes.name,
            reason,
            booking_impact_policy: policy,
            affected_booking_count: bk.confirmedCount + bk.pendingCount,
          },
          affectedMemberIds: [...bk.activeMemberIds, ...bk.waitlistedMemberIds],
        });
        return { handled: true, executionStatus: "executed", executionError: null };
      }

      case "class_scheduling.capacity_override": {
        const sessionId = String(payload.sessionId ?? input.entityId ?? "");
        const newCapacity = Number(payload.newCapacity ?? 0);
        const sess = await tx.class_sessions.findFirst({
          where: { organization_id: organizationId, id: sessionId },
        });
        if (!sess || !Number.isInteger(newCapacity) || newCapacity < Math.max(1, sess.booked_count)) {
          return { handled: true, executionStatus: "execution_failed", executionError: "Invalid session or capacity." };
        }
        await tx.class_sessions.update({
          where: { id: sess.id },
          data: { capacity: newCapacity, updated_by: approverUserId },
        });
        await recordScheduleChange(tx, {
          organizationId,
          branchId: sess.branch_id,
          scheduleId: sess.schedule_id,
          sessionId: sess.id,
          entityType: "session",
          action: "class_session.capacity_override_approved",
          fieldChanges: [{ field: "capacity", oldValue: sess.capacity, newValue: newCapacity }],
          reason: String(payload.reason ?? input.comments ?? "Approved capacity override"),
          approvalRequestId: requestId,
          actorUserId: approverUserId,
          ...input.requestMeta,
        });
        return { handled: true, executionStatus: "executed", executionError: null };
      }

      case "class_scheduling.warning_override":
      case "class_scheduling.critical_change": {
        const sessionId = String(payload.sessionId ?? input.entityId ?? "");
        const branchId = input.branchId ?? (payload.branchId ? String(payload.branchId) : null);
        await recordScheduleChange(tx, {
          organizationId,
          branchId,
          sessionId: sessionId || null,
          entityType: "session",
          action: `${requestType}.approved`,
          reason: String(payload.reason ?? input.comments ?? "Approved via workflow"),
          approvalRequestId: requestId,
          actorUserId: approverUserId,
          ...input.requestMeta,
        });
        return { handled: true, executionStatus: "executed", executionError: null };
      }

      default:
        return { handled: false, executionStatus: "skipped", executionError: null };
    }
  } catch (err) {
    return {
      handled: true,
      executionStatus: "execution_failed",
      executionError: err instanceof Error ? err.message : "Approval execution failed.",
    };
  }
}
