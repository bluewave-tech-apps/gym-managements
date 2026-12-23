import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { getPrisma } from "@/server/db/client";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { assertCanAccessMember, hasAnyOrgPermission } from "@/server/members/scope";
import { memberMedicalUpsertSchema } from "@/features/members/schemas-extended";

export const getMemberMedicalProfileFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        memberId: z.string().uuid(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await assertCanAccessMember(session, orgId, data.memberId);

    const allowed =
      session.isPlatformAdmin ||
      (await hasAnyOrgPermission(session, orgId, "members.view_medical"));
    if (!allowed) {
      throw AppError.forbidden(
        "Medical profile access requires members.view_medical permission.",
      );
    }

    const db = getPrisma();
    const meta = getRequestMeta();
    const settings = await db.membership_settings.findUnique({
      where: { organization_id: orgId },
      select: { medical_profile_enabled: true },
    });
    if (settings && !settings.medical_profile_enabled) {
      return { enabled: false as const, profile: null };
    }

    const profile = await db.member_medical_profiles.findUnique({
      where: {
        organization_id_member_id: {
          organization_id: orgId,
          member_id: data.memberId,
        },
      },
      include: { app_users: { select: { full_name: true } } },
    });

    await logSecurityEvent({
      organizationId: orgId,
      actorUserId: session.userId,
      eventType: "medical_profile_viewed",
      severity: "info",
      metadata: { memberId: data.memberId },
      ...meta,
    });

    return {
      enabled: true as const,
      profile: profile
        ? {
            id: profile.id,
            hasMedicalConditions: profile.has_medical_conditions,
            medicalNotes: profile.medical_notes,
            allergies: profile.allergies,
            physicalRestrictions: profile.physical_restrictions,
            emergencyMedicalNotes: profile.emergency_medical_notes,
            lastUpdatedAt: profile.last_updated_at.toISOString(),
            updatedByName: profile.app_users?.full_name ?? "System",
          }
        : null,
    };
  });

export const upsertMemberMedicalProfileFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberMedicalUpsertSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await assertCanAccessMember(session, orgId, data.memberId);

    const allowed =
      session.isPlatformAdmin ||
      (await hasAnyOrgPermission(session, orgId, "members.update_medical"));
    if (!allowed) {
      throw AppError.forbidden(
        "Updating medical profiles requires members.update_medical permission.",
      );
    }

    const db = getPrisma();
    const meta = getRequestMeta();
    const now = new Date();

    return db.$transaction(async (tx) => {
      const record = await tx.member_medical_profiles.upsert({
        where: {
          organization_id_member_id: {
            organization_id: orgId,
            member_id: data.memberId,
          },
        },
        create: {
          organization_id: orgId,
          member_id: data.memberId,
          has_medical_conditions: data.hasMedicalConditions,
          medical_notes: data.medicalNotes ?? null,
          allergies: data.allergies ?? null,
          physical_restrictions: data.physicalRestrictions ?? null,
          emergency_medical_notes: data.emergencyMedicalNotes ?? null,
          last_updated_at: now,
          updated_by: session.userId,
        },
        update: {
          has_medical_conditions: data.hasMedicalConditions,
          medical_notes: data.medicalNotes ?? null,
          allergies: data.allergies ?? null,
          physical_restrictions: data.physicalRestrictions ?? null,
          emergency_medical_notes: data.emergencyMedicalNotes ?? null,
          last_updated_at: now,
          updated_by: session.userId,
        },
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "member.medical_updated",
          entityType: "member",
          entityId: data.memberId,
          changes: [
            {
              fieldName: "has_medical_conditions",
              oldValue: null,
              newValue: data.hasMedicalConditions,
            },
          ],
          ...meta,
        },
        tx,
      );

      await logSecurityEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          eventType: "medical_profile_updated",
          severity: "medium",
          metadata: { memberId: data.memberId },
          ...meta,
        },
        { db: tx },
      );

      return { id: record.id, lastUpdatedAt: record.last_updated_at.toISOString() };
    });
  });
