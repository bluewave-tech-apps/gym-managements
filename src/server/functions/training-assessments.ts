import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError, ErrorCodes } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { checkUserPermission, requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import {
  TRAINING_PERM_GROUPS,
  requireAnyTrainingPermission,
  resolveTrainingReadScope,
} from "@/server/training-programs/permissions";
import { resolveTrainingSettings } from "@/server/training-programs/settings";
import {
  computeAssessmentExpiresAt,
  isAssessmentValid,
  parseIsoDate,
} from "@/server/training-programs/dates";
import {
  assessmentMetricInputSchema,
  createAssessmentSchema,
  difficultyLevelSchema,
  isoDateSchema,
} from "@/features/training-programs/schemas";

async function nextTrainingCode(
  orgId: string,
  seqType: "assessment" | "assignment",
): Promise<string> {
  const rows = await getPrisma().$queryRaw<Array<{ code: string }>>`
    SELECT app_security.next_training_number(${orgId}::uuid, ${seqType}::text) AS code
  `;
  const code = rows[0]?.code;
  if (!code) throw new AppError(ErrorCodes.INTERNAL, `Failed to allocate ${seqType} number.`);
  return code;
}

export const listAssessmentFormOptionsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.assessmentsView);
    const prisma = getPrisma();

    const [branches, members, goals] = await Promise.all([
      prisma.branches.findMany({
        where: { organization_id: orgId, status: "active", archived_at: null },
        select: { id: true, name: true, branch_code: true },
        orderBy: { name: "asc" },
      }),
      prisma.members.findMany({
        where: { organization_id: orgId, deleted_at: null, status: "active" },
        select: {
          id: true,
          member_number: true,
          first_name: true,
          last_name: true,
          preferred_branch_id: true,
        },
        orderBy: [{ first_name: "asc" }, { last_name: "asc" }],
        take: 250,
      }),
      prisma.training_goals.findMany({
        where: { is_active: true, OR: [{ organization_id: null }, { organization_id: orgId }] },
        select: { id: true, name: true },
        orderBy: [{ sort_order: "asc" }, { name: "asc" }],
      }),
    ]);

    return {
      branches: branches.map((b) => ({ id: b.id, name: b.name, code: b.branch_code })),
      members: members.map((m) => ({
        id: m.id,
        memberNumber: m.member_number,
        fullName: [m.first_name, m.last_name].filter(Boolean).join(" ").trim() || m.member_number,
        preferredBranchId: m.preferred_branch_id,
      })),
      goals,
    };
  });

export const listAssessmentsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        branchId: z.string().uuid().optional(),
        memberId: z.string().uuid().optional(),
        status: z.enum(["all", "draft", "submitted", "approved", "rejected"]).default("all"),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(25),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const scope = await resolveTrainingReadScope(
      session,
      orgId,
      TRAINING_PERM_GROUPS.assessmentsView,
      data.branchId ?? null,
    );
    const prisma = getPrisma();

    const where = {
      organization_id: orgId,
      ...(data.status === "all" ? {} : { status: data.status }),
      ...(data.memberId ? { member_id: data.memberId } : {}),
      ...(scope.branchIds ? { branch_id: { in: scope.branchIds } } : {}),
      ...(scope.memberIdOnly ? { member_id: scope.memberIdOnly } : {}),
      ...(scope.trainerIdOnly
        ? {
            members: {
              member_training_programs: {
                some: {
                  member_program_trainers: {
                    some: { trainer_id: scope.trainerIdOnly, is_active: true },
                  },
                },
              },
            },
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.member_training_assessments.count({ where }),
      prisma.member_training_assessments.findMany({
        where,
        include: {
          members: {
            select: { id: true, first_name: true, last_name: true, member_number: true },
          },
          branches: { select: { id: true, name: true } },
          member_assessment_goals: {
            where: { priority: "primary" },
            include: { training_goals: { select: { name: true } } },
          },
        },
        orderBy: [{ assessment_date: "desc" }, { created_at: "desc" }],
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const now = new Date();
    return {
      items: rows.map((a) => ({
        id: a.id,
        assessmentNumber: a.assessment_number,
        memberId: a.member_id,
        memberName:
          [a.members.first_name, a.members.last_name].filter(Boolean).join(" ").trim() ||
          a.members.member_number,
        memberNumber: a.members.member_number,
        branchId: a.branch_id,
        branchName: a.branches.name,
        assessmentDate: a.assessment_date.toISOString().slice(0, 10),
        fitnessLevel: a.fitness_level,
        primaryGoal: a.member_assessment_goals[0]?.training_goals.name ?? null,
        status: a.status,
        isValidForAssignment: isAssessmentValid(a.status, a.expires_at, now),
        approvedAt: a.approved_at?.toISOString() ?? null,
        expiresAt: a.expires_at?.toISOString() ?? null,
        isExpired: Boolean(a.expires_at && a.expires_at.getTime() < now.getTime()),
      })),
      total,
      page: data.page,
      pageSize: data.pageSize,
      totalPages: Math.max(1, Math.ceil(total / data.pageSize)),
    };
  });

export const listValidAssessmentsForMemberFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({ organizationId: z.string().uuid().optional(), memberId: z.string().uuid() })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.assessmentsView);
    const now = new Date();

    const rows = await getPrisma().member_training_assessments.findMany({
      where: {
        organization_id: orgId,
        member_id: data.memberId,
        status: "approved",
        OR: [{ expires_at: null }, { expires_at: { gte: now } }],
      },
      include: {
        branches: { select: { name: true } },
        member_assessment_goals: {
          where: { priority: "primary" },
          include: { training_goals: { select: { name: true } } },
        },
      },
      orderBy: { approved_at: "desc" },
    });

    return rows.map((a) => ({
      id: a.id,
      assessmentNumber: a.assessment_number,
      branchId: a.branch_id,
      branchName: a.branches.name,
      assessmentDate: a.assessment_date.toISOString().slice(0, 10),
      approvedAt: a.approved_at?.toISOString() ?? null,
      expiresAt: a.expires_at?.toISOString() ?? null,
      fitnessLevel: a.fitness_level,
      primaryGoal: a.member_assessment_goals[0]?.training_goals.name ?? null,
    }));
  });

export const getAssessmentFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({ organizationId: z.string().uuid().optional(), assessmentId: z.string().uuid() })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.assessmentsView);
    const prisma = getPrisma();

    const a = await prisma.member_training_assessments.findFirst({
      where: { organization_id: orgId, id: data.assessmentId },
      include: {
        members: {
          select: { id: true, first_name: true, last_name: true, member_number: true, status: true },
        },
        branches: { select: { id: true, name: true } },
        member_assessment_goals: {
          include: { training_goals: { select: { id: true, name: true } } },
        },
        member_assessment_metrics: { orderBy: [{ metric_category: "asc" }, { sort_order: "asc" }] },
        _count: { select: { member_training_programs: true } },
      },
    });
    if (!a) throw AppError.notFound("Assessment");

    // Read-only medical profile awareness gated strictly by members.view_medical
    const medicalPerm = session.isPlatformAdmin
      ? { allowed: true }
      : await checkUserPermission(session.userId, orgId, "members.view_medical", a.branch_id);

    let medicalSummary: {
      visible: boolean;
      hasMedicalFlags: boolean;
      clearanceStatus: string | null;
      notesPreview: string | null;
    } = {
      visible: false,
      hasMedicalFlags: false,
      clearanceStatus: null,
      notesPreview: null,
    };

    if (medicalPerm.allowed) {
      const mp = await prisma.member_medical_profiles.findFirst({
        where: { organization_id: orgId, member_id: a.member_id },
        select: {
          has_medical_conditions: true,
          medical_notes: true,
          allergies: true,
          physical_restrictions: true,
        },
      });
      if (mp) {
        const hasFlags = Boolean(
          mp.has_medical_conditions ||
            (mp.allergies && mp.allergies.trim()) ||
            (mp.physical_restrictions && mp.physical_restrictions.trim()) ||
            (mp.medical_notes && mp.medical_notes.trim()),
        );
        medicalSummary = {
          visible: true,
          hasMedicalFlags: hasFlags,
          clearanceStatus: hasFlags ? "review_recommended" : "no_flags_recorded",
          notesPreview:
            [mp.physical_restrictions, mp.medical_notes, mp.allergies]
              .filter(Boolean)
              .join(" · ") || null,
        };
      } else {
        medicalSummary = {
          visible: true,
          hasMedicalFlags: false,
          clearanceStatus: null,
          notesPreview: null,
        };
      }
    }

    const now = new Date();
    return {
      id: a.id,
      assessmentNumber: a.assessment_number,
      memberId: a.member_id,
      memberName:
        [a.members.first_name, a.members.last_name].filter(Boolean).join(" ").trim() ||
        a.members.member_number,
      memberNumber: a.members.member_number,
      branchId: a.branch_id,
      branchName: a.branches.name,
      assessmentDate: a.assessment_date.toISOString().slice(0, 10),
      fitnessLevel: a.fitness_level,
      trainingExperience: a.training_experience,
      preferredTrainingDays: a.preferred_training_days,
      preferredSessionDurationMinutes: a.preferred_session_duration_minutes,
      trainerNotes: a.trainer_notes,
      recommendations: a.recommendations,
      status: a.status,
      isValidForAssignment: isAssessmentValid(a.status, a.expires_at, now),
      isExpired: Boolean(a.expires_at && a.expires_at.getTime() < now.getTime()),
      submittedAt: a.submitted_at?.toISOString() ?? null,
      approvedAt: a.approved_at?.toISOString() ?? null,
      expiresAt: a.expires_at?.toISOString() ?? null,
      rejectedAt: a.rejected_at?.toISOString() ?? null,
      rejectionReason: a.rejection_reason,
      createdBy: a.created_by,
      assignmentCount: a._count.member_training_programs,
      goals: a.member_assessment_goals.map((g) => ({
        goalId: g.goal_id,
        name: g.training_goals.name,
        priority: g.priority,
      })),
      metrics: a.member_assessment_metrics.map((m) => ({
        id: m.id,
        metricCategory: m.metric_category,
        metricCode: m.metric_code,
        label: m.label,
        numericValue: m.numeric_value !== null ? Number(m.numeric_value) : null,
        textValue: m.text_value,
        unit: m.unit,
        notes: m.notes,
      })),
      medicalSummary,
    };
  });

export const createAssessmentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createAssessmentSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(
      session,
      orgId,
      TRAINING_PERM_GROUPS.assessmentsCreate,
      data.branchId,
    );
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const [member, branch] = await Promise.all([
      prisma.members.findFirst({
        where: { organization_id: orgId, id: data.memberId, deleted_at: null },
        select: { id: true },
      }),
      prisma.branches.findFirst({
        where: { organization_id: orgId, id: data.branchId, status: "active" },
        select: { id: true },
      }),
    ]);
    if (!member) throw new AppError(ErrorCodes.VALIDATION, "Member not found in this gym.");
    if (!branch) throw new AppError(ErrorCodes.VALIDATION, "Branch not found or inactive.");

    const num = await nextTrainingCode(orgId, "assessment");
    const secGoals = data.secondaryGoalIds.filter((id) => id !== data.primaryGoalId);

    return prisma.$transaction(async (tx) => {
      const created = await tx.member_training_assessments.create({
        data: {
          organization_id: orgId,
          branch_id: data.branchId,
          member_id: data.memberId,
          assessment_number: num,
          assessment_date: parseIsoDate(data.assessmentDate),
          fitness_level: data.fitnessLevel,
          training_experience: data.trainingExperience ?? null,
          preferred_training_days: data.preferredTrainingDays,
          preferred_session_duration_minutes: data.preferredSessionDurationMinutes ?? null,
          trainer_notes: data.trainerNotes ?? null,
          recommendations: data.recommendations ?? null,
          status: "draft",
          created_by: session.userId,
          updated_by: session.userId,
        },
      });

      await tx.member_assessment_goals.createMany({
        data: [
          {
            organization_id: orgId,
            assessment_id: created.id,
            goal_id: data.primaryGoalId,
            priority: "primary",
          },
          ...secGoals.map((goalId) => ({
            organization_id: orgId,
            assessment_id: created.id,
            goal_id: goalId,
            priority: "secondary",
          })),
        ],
      });

      if (data.metrics.length > 0) {
        await tx.member_assessment_metrics.createMany({
          data: data.metrics.map((m, idx) => ({
            organization_id: orgId,
            assessment_id: created.id,
            metric_category: m.metricCategory,
            metric_code: m.metricCode,
            label: m.label,
            numeric_value: m.numericValue ?? null,
            text_value: m.textValue ?? null,
            unit: m.unit ?? null,
            notes: m.notes ?? null,
            sort_order: idx + 1,
          })),
        });
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: data.branchId,
          actorUserId: session.userId,
          action: "training_assessment.created",
          entityType: "member_training_assessment",
          entityId: created.id,
          ...meta,
        },
        tx,
      );

      return { id: created.id, assessmentNumber: created.assessment_number };
    });
  });

export const updateDraftAssessmentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        assessmentId: z.string().uuid(),
        assessmentDate: isoDateSchema.optional(),
        fitnessLevel: difficultyLevelSchema.optional(),
        trainingExperience: z.string().max(1000).nullable().optional(),
        preferredTrainingDays: z.array(z.number().int().min(1).max(7)).max(7).optional(),
        preferredSessionDurationMinutes: z.number().int().min(10).max(300).nullable().optional(),
        trainerNotes: z.string().max(2000).nullable().optional(),
        recommendations: z.string().max(2000).nullable().optional(),
        metrics: z.array(assessmentMetricInputSchema).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const a = await prisma.member_training_assessments.findFirst({
      where: { organization_id: orgId, id: data.assessmentId },
    });
    if (!a) throw AppError.notFound("Assessment");
    await requireAnyTrainingPermission(
      session,
      orgId,
      TRAINING_PERM_GROUPS.assessmentsUpdate,
      a.branch_id,
    );
    if (a.status !== "draft") {
      throw new AppError(
        ErrorCodes.CONFLICT,
        "Only draft assessments can be edited. Create a reassessment to update an approved assessment.",
      );
    }

    return prisma.$transaction(async (tx) => {
      await tx.member_training_assessments.update({
        where: { id: a.id },
        data: {
          assessment_date: data.assessmentDate ? parseIsoDate(data.assessmentDate) : a.assessment_date,
          fitness_level: data.fitnessLevel ?? a.fitness_level,
          training_experience:
            data.trainingExperience !== undefined ? data.trainingExperience : a.training_experience,
          preferred_training_days: data.preferredTrainingDays ?? a.preferred_training_days,
          preferred_session_duration_minutes:
            data.preferredSessionDurationMinutes !== undefined
              ? data.preferredSessionDurationMinutes
              : a.preferred_session_duration_minutes,
          trainer_notes: data.trainerNotes !== undefined ? data.trainerNotes : a.trainer_notes,
          recommendations:
            data.recommendations !== undefined ? data.recommendations : a.recommendations,
          updated_by: session.userId,
        },
      });
      if (data.metrics) {
        await tx.member_assessment_metrics.deleteMany({
          where: { organization_id: orgId, assessment_id: a.id },
        });
        if (data.metrics.length > 0) {
          await tx.member_assessment_metrics.createMany({
            data: data.metrics.map((m, idx) => ({
              organization_id: orgId,
              assessment_id: a.id,
              metric_category: m.metricCategory,
              metric_code: m.metricCode,
              label: m.label,
              numeric_value: m.numericValue ?? null,
              text_value: m.textValue ?? null,
              unit: m.unit ?? null,
              notes: m.notes ?? null,
              sort_order: idx + 1,
            })),
          });
        }
      }
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: a.branch_id,
          actorUserId: session.userId,
          action: "training_assessment.updated",
          entityType: "member_training_assessment",
          entityId: a.id,
          ...meta,
        },
        tx,
      );
      return { id: a.id };
    });
  });

export const submitAssessmentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({ organizationId: z.string().uuid().optional(), assessmentId: z.string().uuid() })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const a = await prisma.member_training_assessments.findFirst({
      where: { organization_id: orgId, id: data.assessmentId },
    });
    if (!a) throw AppError.notFound("Assessment");
    await requireAnyTrainingPermission(
      session,
      orgId,
      TRAINING_PERM_GROUPS.assessmentsSubmit,
      a.branch_id,
    );
    if (a.status !== "draft") {
      throw new AppError(ErrorCodes.CONFLICT, "Only draft assessments can be submitted.");
    }

    return prisma.$transaction(async (tx) => {
      await tx.member_training_assessments.update({
        where: { id: a.id },
        data: {
          status: "submitted",
          submitted_at: new Date(),
          submitted_by: session.userId,
          updated_by: session.userId,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: a.branch_id,
          actorUserId: session.userId,
          action: "training_assessment.submitted",
          entityType: "member_training_assessment",
          entityId: a.id,
          ...meta,
        },
        tx,
      );
      return { id: a.id, status: "submitted" };
    });
  });

export const approveAssessmentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({ organizationId: z.string().uuid().optional(), assessmentId: z.string().uuid() })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const a = await prisma.member_training_assessments.findFirst({
      where: { organization_id: orgId, id: data.assessmentId },
    });
    if (!a) throw AppError.notFound("Assessment");
    await requireAnyTrainingPermission(
      session,
      orgId,
      TRAINING_PERM_GROUPS.assessmentsApprove,
      a.branch_id,
    );
    if (a.status !== "submitted") {
      throw new AppError(ErrorCodes.CONFLICT, "Only submitted assessments can be approved.");
    }

    const settings = await resolveTrainingSettings(orgId, a.branch_id);
    if (settings.requireAssessmentMakerChecker && a.created_by === session.userId) {
      await logSecurityEvent({
        organizationId: orgId,
        branchId: a.branch_id,
        actorUserId: session.userId,
        eventType: "self_approval_attempt",
        severity: "medium",
        metadata: { assessmentId: a.id },
        ...meta,
      });
      throw AppError.forbidden("Maker-checker policy prevents self-approval of assessments.");
    }

    const approvedAt = new Date();
    const expiresAt = computeAssessmentExpiresAt(
      approvedAt,
      settings.assessmentValidityMode,
      settings.assessmentValidityDays,
    );

    return prisma.$transaction(async (tx) => {
      await tx.member_training_assessments.update({
        where: { id: a.id },
        data: {
          status: "approved",
          approved_at: approvedAt,
          approved_by: session.userId,
          expires_at: expiresAt,
          updated_by: session.userId,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: a.branch_id,
          actorUserId: session.userId,
          action: "training_assessment.approved",
          entityType: "member_training_assessment",
          entityId: a.id,
          ...meta,
        },
        tx,
      );
      await logSecurityEvent(
        {
          organizationId: orgId,
          branchId: a.branch_id,
          actorUserId: session.userId,
          eventType: "training_assessment_approved",
          severity: "info",
          metadata: { assessmentId: a.id, expiresAt: expiresAt?.toISOString() ?? null },
          ...meta,
        },
        { db: tx },
      );
      return { id: a.id, status: "approved", expiresAt: expiresAt?.toISOString() ?? null };
    });
  });

export const rejectAssessmentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        assessmentId: z.string().uuid(),
        reason: z.string().trim().min(3).max(1000),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const a = await prisma.member_training_assessments.findFirst({
      where: { organization_id: orgId, id: data.assessmentId },
    });
    if (!a) throw AppError.notFound("Assessment");
    await requireAnyTrainingPermission(
      session,
      orgId,
      TRAINING_PERM_GROUPS.assessmentsReject,
      a.branch_id,
    );
    if (a.status !== "submitted") {
      throw new AppError(ErrorCodes.CONFLICT, "Only submitted assessments can be rejected.");
    }

    return prisma.$transaction(async (tx) => {
      await tx.member_training_assessments.update({
        where: { id: a.id },
        data: {
          status: "rejected",
          rejected_at: new Date(),
          rejected_by: session.userId,
          rejection_reason: data.reason,
          updated_by: session.userId,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: a.branch_id,
          actorUserId: session.userId,
          action: "training_assessment.rejected",
          entityType: "member_training_assessment",
          entityId: a.id,
          ...meta,
        },
        tx,
      );
      await logSecurityEvent(
        {
          organizationId: orgId,
          branchId: a.branch_id,
          actorUserId: session.userId,
          eventType: "training_assessment_rejected",
          severity: "info",
          metadata: { assessmentId: a.id, reason: data.reason },
          ...meta,
        },
        { db: tx },
      );
      return { id: a.id, status: "rejected" };
    });
  });

export const createReassessmentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        sourceAssessmentId: z.string().uuid(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const src = await prisma.member_training_assessments.findFirst({
      where: { organization_id: orgId, id: data.sourceAssessmentId },
      include: { member_assessment_goals: true, member_assessment_metrics: true },
    });
    if (!src) throw AppError.notFound("Assessment");
    await requireAnyTrainingPermission(
      session,
      orgId,
      TRAINING_PERM_GROUPS.assessmentsCreate,
      src.branch_id,
    );

    const settings = await resolveTrainingSettings(orgId, src.branch_id);
    if (!settings.allowReassessment) {
      throw AppError.forbidden("Reassessment is disabled in training program settings.");
    }

    const num = await nextTrainingCode(orgId, "assessment");

    return prisma.$transaction(async (tx) => {
      const created = await tx.member_training_assessments.create({
        data: {
          organization_id: orgId,
          branch_id: src.branch_id,
          member_id: src.member_id,
          assessment_number: num,
          assessment_date: new Date(),
          fitness_level: src.fitness_level,
          training_experience: src.training_experience,
          preferred_training_days: src.preferred_training_days,
          preferred_session_duration_minutes: src.preferred_session_duration_minutes,
          status: "draft",
          created_by: session.userId,
          updated_by: session.userId,
        },
      });
      if (src.member_assessment_goals.length > 0) {
        await tx.member_assessment_goals.createMany({
          data: src.member_assessment_goals.map((g) => ({
            organization_id: orgId,
            assessment_id: created.id,
            goal_id: g.goal_id,
            priority: g.priority,
            notes: g.notes,
          })),
        });
      }
      await tx.member_training_assessments.update({
        where: { id: src.id },
        data: { superseded_by_assessment_id: created.id },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: src.branch_id,
          actorUserId: session.userId,
          action: "training_assessment.reassessment_created",
          entityType: "member_training_assessment",
          entityId: created.id,
          ...meta,
        },
        tx,
      );
      return { id: created.id };
    });
  });
