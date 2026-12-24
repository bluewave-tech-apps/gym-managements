import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent } from "@/server/lib/audit";
import {
  TRAINING_PERM_GROUPS,
  requireAnyTrainingPermission,
} from "@/server/training-programs/permissions";
import { resolveTrainingSettings } from "@/server/training-programs/settings";

export const getTrainingSettingsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        branchId: z.string().uuid().nullable().optional(),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.settingsManage);
    return resolveTrainingSettings(orgId, data.branchId ?? null);
  });

export const updateTrainingSettingsFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        assessmentValidityMode: z.enum(["no_expiry", "days_from_approval"]),
        assessmentValidityDays: z.number().int().min(1).max(1825).nullable(),
        requireAssessmentApproval: z.boolean(),
        requireAssessmentMakerChecker: z.boolean(),
        allowReassessment: z.boolean(),
        allowMultipleActivePrograms: z.boolean(),
        requirePrimaryTrainer: z.boolean(),
        allowSupportingTrainers: z.boolean(),
        allowCrossBranchAssignments: z.boolean(),
        requireActiveMemberStatus: z.boolean(),
        requireActiveSubscription: z.boolean(),
        allowAssessmentReuseIfValid: z.boolean(),
        blockOnScheduleConflicts: z.boolean(),
        enableSnapshotCustomization: z.boolean(),
        enableCustomizationAfterFirstWorkout: z.boolean(),
        requireChangeReason: z.boolean(),
        allowTrainerCustomization: z.boolean(),
        requireHeadTrainerApprovalForChanges: z.boolean(),
        allowMemberWorkoutLogging: z.boolean(),
        allowTrainerWorkoutLogging: z.boolean(),
        enableTrainerReview: z.boolean(),
        allowWorkoutCorrectionWithAudit: z.boolean(),
        reviewReminderHours: z.number().int().min(1).max(720).nullable(),
        enableManualPause: z.boolean(),
        enableManualResume: z.boolean(),
        enableExtension: z.boolean(),
        maxExtensionDays: z.number().int().min(1).max(365).nullable(),
        requirePauseReason: z.boolean(),
        requireExtensionReason: z.boolean(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.settingsManage);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    return prisma.$transaction(async (tx) => {
      const existing = await tx.training_program_settings.findFirst({
        where: { organization_id: orgId, branch_id: null },
      });

      const payload = {
        assessment_validity_mode: data.assessmentValidityMode,
        assessment_validity_days:
          data.assessmentValidityMode === "no_expiry" ? null : data.assessmentValidityDays,
        require_assessment_approval: data.requireAssessmentApproval,
        require_assessment_maker_checker: data.requireAssessmentMakerChecker,
        allow_reassessment: data.allowReassessment,
        allow_multiple_active_programs: data.allowMultipleActivePrograms,
        require_primary_trainer: data.requirePrimaryTrainer,
        allow_supporting_trainers: data.allowSupportingTrainers,
        allow_cross_branch_assignments: data.allowCrossBranchAssignments,
        require_active_member_status: data.requireActiveMemberStatus,
        require_active_subscription: data.requireActiveSubscription,
        allow_assessment_reuse_if_valid: data.allowAssessmentReuseIfValid,
        block_on_schedule_conflicts: data.blockOnScheduleConflicts,
        enable_snapshot_customization: data.enableSnapshotCustomization,
        enable_customization_after_first_workout: data.enableCustomizationAfterFirstWorkout,
        require_change_reason: data.requireChangeReason,
        allow_trainer_customization: data.allowTrainerCustomization,
        require_head_trainer_approval_for_changes: data.requireHeadTrainerApprovalForChanges,
        allow_member_workout_logging: data.allowMemberWorkoutLogging,
        allow_trainer_workout_logging: data.allowTrainerWorkoutLogging,
        enable_trainer_review: data.enableTrainerReview,
        allow_workout_correction_with_audit: data.allowWorkoutCorrectionWithAudit,
        review_reminder_hours: data.reviewReminderHours,
        enable_manual_pause: data.enableManualPause,
        enable_manual_resume: data.enableManualResume,
        enable_extension: data.enableExtension,
        max_extension_days: data.maxExtensionDays,
        require_pause_reason: data.requirePauseReason,
        require_extension_reason: data.requireExtensionReason,
        updated_by: session.userId,
      };

      const saved = existing
        ? await tx.training_program_settings.update({
            where: { id: existing.id },
            data: payload,
          })
        : await tx.training_program_settings.create({
            data: { organization_id: orgId, branch_id: null, ...payload },
          });

      await tx.training_program_audit_logs.create({
        data: {
          organization_id: orgId,
          entity_type: "training_program_settings",
          entity_id: saved.id,
          action: "settings_updated",
          new_values: payload,
          changed_by: session.userId,
        },
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "training_program_settings.updated",
          entityType: "training_program_settings",
          entityId: saved.id,
          ...meta,
        },
        tx,
      );
      return { ok: true };
    });
  });

export const listTrainingAuditLogsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        entityType: z.string().max(80).optional(),
        action: z.string().max(80).optional(),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(40),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.auditView);
    const prisma = getPrisma();

    const where = {
      organization_id: orgId,
      ...(data.entityType ? { entity_type: data.entityType } : {}),
      ...(data.action ? { action: { contains: data.action, mode: "insensitive" as const } } : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.training_program_audit_logs.count({ where }),
      prisma.training_program_audit_logs.findMany({
        where,
        include: {
          app_users: { select: { full_name: true, email: true } },
        },
        orderBy: { created_at: "desc" },
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    return {
      items: rows.map((r) => ({
        id: r.id,
        entityType: r.entity_type,
        entityId: r.entity_id,
        action: r.action,
        oldValues: r.old_values,
        newValues: r.new_values,
        reason: r.reason,
        changedByName: r.app_users?.full_name ?? r.app_users?.email ?? "System",
        createdAt: r.created_at.toISOString(),
      })),
      total,
      page: data.page,
      pageSize: data.pageSize,
      totalPages: Math.max(1, Math.ceil(total / data.pageSize)),
    };
  });
