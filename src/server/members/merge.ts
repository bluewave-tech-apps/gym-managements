import { AppError, ErrorCodes } from "@/lib/errors";
import type { Prisma } from "@/server/db/generated/prisma/client";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";

export interface MergeMembersParams {
  orgId: string;
  sourceMemberId: string;
  targetMemberId: string;
  actorUserId: string;
  reason: string;
}

export interface MergeSummary {
  subscriptionsMoved: number;
  paymentsMoved: number;
  refundsMoved: number;
  attendanceMoved: number;
  accessAttemptsMoved: number;
  contactsMoved: number;
  addressesMoved: number;
  emergencyContactsMoved: number;
  guardiansMoved: number;
  documentsMoved: number;
  consentsMoved: number;
  notesMoved: number;
  tagsMoved: number;
  statusHistoryMoved: number;
  qrCredentialsRevoked: number;
}

export async function mergeMembersTx(
  tx: Prisma.TransactionClient,
  params: MergeMembersParams,
): Promise<{ mergeId: string; summary: MergeSummary }> {
  const { orgId, sourceMemberId, targetMemberId, actorUserId, reason } = params;

  if (sourceMemberId === targetMemberId) {
    throw new AppError(
      ErrorCodes.VALIDATION,
      "Cannot merge a member into themselves.",
    );
  }

  const [source, target] = await Promise.all([
    tx.members.findFirst({
      where: { id: sourceMemberId, organization_id: orgId },
    }),
    tx.members.findFirst({
      where: { id: targetMemberId, organization_id: orgId },
    }),
  ]);

  if (!source || !target) {
    throw new AppError(
      ErrorCodes.NOT_FOUND,
      "Source or target member was not found in this organization.",
    );
  }
  if (source.merged_into_member_id) {
    throw new AppError(
      ErrorCodes.CONFLICT,
      "Source member has already been merged.",
    );
  }
  if (target.merged_into_member_id) {
    throw new AppError(
      ErrorCodes.CONFLICT,
      "Target member has already been merged and cannot receive records.",
    );
  }

  // Reassign financial & operational history (never delete historical rows)
  const subs = await tx.membership_subscriptions.updateMany({
    where: { organization_id: orgId, member_id: sourceMemberId },
    data: { member_id: targetMemberId },
  });
  const pays = await tx.payments.updateMany({
    where: { organization_id: orgId, member_id: sourceMemberId },
    data: { member_id: targetMemberId },
  });
  // Refunds are linked to payments via payment_id and move automatically with their parent payment.
  const refundsCount = await tx.payment_refunds.count({
    where: { organization_id: orgId, payments: { member_id: targetMemberId } },
  });
  const attendance = await tx.attendance_records.updateMany({
    where: { organization_id: orgId, member_id: sourceMemberId },
    data: { member_id: targetMemberId },
  });
  const accessAttempts = await tx.membership_access_attempts.updateMany({
    where: { organization_id: orgId, member_id: sourceMemberId },
    data: { member_id: targetMemberId },
  });

  // Demote conflicting primaries before moving contacts/addresses/emergency/guardians
  const targetPrimaryContactTypes = new Set(
    (
      await tx.member_contacts.findMany({
        where: {
          organization_id: orgId,
          member_id: targetMemberId,
          is_primary: true,
        },
        select: { contact_type: true },
      })
    ).map((c) => c.contact_type),
  );
  const sourceContacts = await tx.member_contacts.findMany({
    where: { organization_id: orgId, member_id: sourceMemberId },
  });
  for (const c of sourceContacts) {
    await tx.member_contacts.update({
      where: { id: c.id },
      data: {
        member_id: targetMemberId,
        is_primary:
          c.is_primary && !targetPrimaryContactTypes.has(c.contact_type),
      },
    });
  }

  const hasTargetAddr = await tx.member_addresses.findFirst({
    where: {
      organization_id: orgId,
      member_id: targetMemberId,
      is_primary: true,
    },
    select: { id: true },
  });
  if (hasTargetAddr) {
    await tx.member_addresses.updateMany({
      where: {
        organization_id: orgId,
        member_id: sourceMemberId,
        is_primary: true,
      },
      data: { is_primary: false },
    });
  }
  const addresses = await tx.member_addresses.updateMany({
    where: { organization_id: orgId, member_id: sourceMemberId },
    data: { member_id: targetMemberId },
  });

  const hasTargetEc = await tx.member_emergency_contacts.findFirst({
    where: {
      organization_id: orgId,
      member_id: targetMemberId,
      is_primary: true,
    },
    select: { id: true },
  });
  if (hasTargetEc) {
    await tx.member_emergency_contacts.updateMany({
      where: {
        organization_id: orgId,
        member_id: sourceMemberId,
        is_primary: true,
      },
      data: { is_primary: false },
    });
  }
  const emergencyContacts = await tx.member_emergency_contacts.updateMany({
    where: { organization_id: orgId, member_id: sourceMemberId },
    data: { member_id: targetMemberId },
  });

  // Guardians: skip duplicates already attached to target
  const targetGuardians = new Set(
    (
      await tx.member_guardian_relationships.findMany({
        where: { organization_id: orgId, member_id: targetMemberId },
        select: { guardian_id: true },
      })
    ).map((g) => g.guardian_id),
  );
  const hasTargetPrimaryGuardian = await tx.member_guardian_relationships.findFirst({
    where: {
      organization_id: orgId,
      member_id: targetMemberId,
      is_primary: true,
    },
    select: { id: true },
  });
  const sourceGuardians = await tx.member_guardian_relationships.findMany({
    where: { organization_id: orgId, member_id: sourceMemberId },
  });
  let guardiansMoved = 0;
  for (const g of sourceGuardians) {
    if (targetGuardians.has(g.guardian_id)) continue;
    await tx.member_guardian_relationships.update({
      where: { id: g.id },
      data: {
        member_id: targetMemberId,
        is_primary: g.is_primary && !hasTargetPrimaryGuardian,
      },
    });
    guardiansMoved++;
  }

  const documents = await tx.member_documents.updateMany({
    where: { organization_id: orgId, member_id: sourceMemberId },
    data: { member_id: targetMemberId },
  });
  const consents = await tx.member_consents.updateMany({
    where: { organization_id: orgId, member_id: sourceMemberId },
    data: { member_id: targetMemberId },
  });
  const notes = await tx.member_notes.updateMany({
    where: { organization_id: orgId, member_id: sourceMemberId },
    data: { member_id: targetMemberId },
  });

  // Tags: avoid duplicate tag assignments
  const targetTags = new Set(
    (
      await tx.member_tag_assignments.findMany({
        where: { organization_id: orgId, member_id: targetMemberId },
        select: { tag_id: true },
      })
    ).map((t) => t.tag_id),
  );
  const sourceTags = await tx.member_tag_assignments.findMany({
    where: { organization_id: orgId, member_id: sourceMemberId },
  });
  let tagsMoved = 0;
  for (const t of sourceTags) {
    if (targetTags.has(t.tag_id)) {
      await tx.member_tag_assignments.delete({ where: { id: t.id } });
    } else {
      await tx.member_tag_assignments.update({
        where: { id: t.id },
        data: { member_id: targetMemberId },
      });
      tagsMoved++;
    }
  }

  // Revoke source QR credentials so old QR cannot bypass merged member
  const qrRevoked = await tx.member_credentials.updateMany({
    where: {
      organization_id: orgId,
      member_id: sourceMemberId,
      status: "active",
    },
    data: {
      status: "revoked",
      revoked_at: new Date(),
      revoked_by: actorUserId,
      revocation_reason: `Merged into ${target.member_number}`,
    },
  });

  // Archive & link source member (never hard-delete)
  const now = new Date();
  await tx.members.update({
    where: { id: sourceMemberId },
    data: {
      status: "archived",
      status_reason: `Merged into ${target.member_number}: ${reason.trim()}`,
      merged_into_member_id: targetMemberId,
      archived_at: now,
      deleted_at: now,
      updated_by: actorUserId,
    },
  });

  await tx.member_status_history.create({
    data: {
      organization_id: orgId,
      member_id: sourceMemberId,
      old_status: source.status,
      new_status: "archived",
      reason: `Merged into ${target.member_number}: ${reason.trim()}`,
      changed_by: actorUserId,
    },
  });

  const summary: MergeSummary = {
    subscriptionsMoved: subs.count,
    paymentsMoved: pays.count,
    refundsMoved: refundsCount,
    attendanceMoved: attendance.count,
    accessAttemptsMoved: accessAttempts.count,
    contactsMoved: sourceContacts.length,
    addressesMoved: addresses.count,
    emergencyContactsMoved: emergencyContacts.count,
    guardiansMoved,
    documentsMoved: documents.count,
    consentsMoved: consents.count,
    notesMoved: notes.count,
    tagsMoved,
    statusHistoryMoved: 0,
    qrCredentialsRevoked: qrRevoked.count,
  };

  const mergeRecord = await tx.member_merges.create({
    data: {
      organization_id: orgId,
      source_member_id: sourceMemberId,
      target_member_id: targetMemberId,
      reason: reason.trim(),
      summary_json: summary as unknown as Prisma.InputJsonValue,
      merged_by: actorUserId,
    },
  });

  await logAuditEvent(
    {
      organizationId: orgId,
      actorUserId,
      action: "member.merged",
      entityType: "member",
      entityId: targetMemberId,
      changes: [
        {
          fieldName: "merged_source_member_id",
          oldValue: sourceMemberId,
          newValue: targetMemberId,
        },
        {
          fieldName: "reason",
          oldValue: null,
          newValue: reason.trim(),
        },
      ],
    },
    tx,
  );

  await logSecurityEvent(
    {
      organizationId: orgId,
      actorUserId,
      eventType: "member_merged",
      severity: "high",
      metadata: {
        mergeId: mergeRecord.id,
        sourceMemberId,
        sourceMemberNumber: source.member_number,
        targetMemberId,
        targetMemberNumber: target.member_number,
        summary,
      },
    },
    { db: tx },
  );

  return { mergeId: mergeRecord.id, summary };
}
