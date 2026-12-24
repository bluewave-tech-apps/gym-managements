import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError, ErrorCodes } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import {
  TRAINING_PERM_GROUPS,
  isTrainerAssignedToProgram,
  requireAnyTrainingPermission,
  resolveTrainingReadScope,
} from "@/server/training-programs/permissions";
import { resolveTrainingSettings } from "@/server/training-programs/settings";
import {
  computeInitialAssignmentStatus,
  computePlannedEndDate,
  isAssessmentValid,
  parseIsoDate,
} from "@/server/training-programs/dates";
import { detectProgramConflicts } from "@/server/training-programs/conflicts";
import { cloneTemplateVersionToMemberSnapshot } from "@/server/training-programs/snapshot";
import {
  buildFieldDiff,
  validateExercisePrescription,
  type MeasurementType,
} from "@/server/training-programs/validation";
import {
  validateCancelTransition,
  validateCompleteTransition,
  validateExtension,
  validatePauseTransition,
  validateResumeTransition,
  type MemberProgramStatus,
} from "@/server/training-programs/lifecycle";
import { queueTrainingNotification } from "@/server/training-programs/notifications";
import {
  createAssignmentSchema,
  isoDateSchema,
  prescriptionSchema,
} from "@/features/training-programs/schemas";

async function nextAssignmentCode(orgId: string): Promise<string> {
  const rows = await getPrisma().$queryRaw<Array<{ code: string }>>`
    SELECT app_security.next_training_number(${orgId}::uuid, 'assignment'::text) AS code
  `;
  const code = rows[0]?.code;
  if (!code) throw new AppError(ErrorCodes.INTERNAL, "Failed to allocate assignment number.");
  return code;
}

function formatTrainerName(t: {
  employees: { employee_number: string; app_users: { full_name: string | null } | null };
}): string {
  return t.employees.app_users?.full_name?.trim() || t.employees.employee_number;
}

function formatMemberName(m: {
  first_name: string;
  last_name: string;
  member_number: string;
}): string {
  return [m.first_name, m.last_name].filter(Boolean).join(" ").trim() || m.member_number;
}

export const listAssignmentWizardOptionsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    // Only roles permitted to create assignments may open the wizard options
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.assignmentsCreate);
    const prisma = getPrisma();

    const [branches, members, publishedVersions, trainers] = await Promise.all([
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
      prisma.training_program_versions.findMany({
        where: {
          organization_id: orgId,
          status: "published",
          training_programs_training_program_versions_organization_id_program_idTotraining_programs: {
            status: { not: "archived" },
          },
        },
        include: {
          training_programs_training_program_versions_organization_id_program_idTotraining_programs: {
            select: { id: true, code: true, name: true },
          },
          training_program_goals: {
            include: { training_goals: { select: { code: true, name: true } } },
          },
          training_program_weeks: {
            include: { training_program_sessions: { select: { day_number: true } } },
          },
        },
        orderBy: [{ published_at: "desc" }],
      }),
      prisma.trainers.findMany({
        where: { organization_id: orgId, status: "active" },
        include: {
          employees: {
            select: {
              employee_number: true,
              primary_branch_id: true,
              app_users: { select: { full_name: true } },
            },
          },
          trainer_branch_assignments: {
            where: { status: "active" },
            select: { branch_id: true },
          },
        },
      }),
    ]);

    return {
      branches: branches.map((b) => ({ id: b.id, name: b.name, code: b.branch_code })),
      members: members.map((m) => ({
        id: m.id,
        memberNumber: m.member_number,
        fullName: formatMemberName(m),
        preferredBranchId: m.preferred_branch_id,
      })),
      publishedVersions: publishedVersions.map((v) => ({
        versionId: v.id,
        programId: v.program_id,
        programCode:
          v.training_programs_training_program_versions_organization_id_program_idTotraining_programs
            .code,
        programName:
          v.training_programs_training_program_versions_organization_id_program_idTotraining_programs
            .name,
        versionNumber: v.version_number,
        title: v.title,
        durationWeeks: v.duration_weeks,
        daysPerWeek: v.days_per_week,
        estimatedSessionMinutes: v.estimated_session_minutes ?? 60,
        goals: v.training_program_goals.map((g) => g.training_goals.name),
        trainingDays: Array.from(
          new Set(
            v.training_program_weeks.flatMap((w) =>
              w.training_program_sessions.map((s) => s.day_number),
            ),
          ),
        ).sort(),
      })),
      trainers: trainers.map((t) => ({
        id: t.id,
        name: formatTrainerName(t),
        specialization: t.specialization,
        branchIds: Array.from(
          new Set([
            ...(t.employees.primary_branch_id ? [t.employees.primary_branch_id] : []),
            ...t.trainer_branch_assignments.map((ba) => ba.branch_id),
          ]),
        ),
      })),
    };
  });

export const previewAssignmentConflictsFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        memberId: z.string().uuid(),
        sourceVersionId: z.string().uuid(),
        startDate: isoDateSchema,
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.assignmentsCreate);
    const prisma = getPrisma();

    const [candidate, activePrograms] = await Promise.all([
      prisma.training_program_versions.findFirst({
        where: { organization_id: orgId, id: data.sourceVersionId, status: "published" },
        include: {
          training_programs_training_program_versions_organization_id_program_idTotraining_programs: {
            select: { name: true },
          },
          training_program_goals: { include: { training_goals: { select: { code: true } } } },
          training_program_weeks: {
            include: { training_program_sessions: { select: { day_number: true } } },
          },
        },
      }),
      prisma.member_training_programs.findMany({
        where: {
          organization_id: orgId,
          member_id: data.memberId,
          status: { in: ["scheduled", "active"] },
        },
        include: {
          member_program_sessions: { select: { day_number: true } },
        },
      }),
    ]);

    if (!candidate) throw AppError.notFound("Published program version");

    const plannedEndDate = computePlannedEndDate(data.startDate, candidate.duration_weeks);
    const candidateDays = Array.from(
      new Set(
        candidate.training_program_weeks.flatMap((w) =>
          w.training_program_sessions.map((s) => s.day_number),
        ),
      ),
    ).sort();

    const warnings = detectProgramConflicts(
      activePrograms.map((p) => {
        const gList = Array.isArray(p.goals_snapshot)
          ? (p.goals_snapshot as Array<{ code?: string }>)
          : [];
        return {
          id: p.id,
          programName: p.program_name,
          trainingDays: Array.from(
            new Set(p.member_program_sessions.map((s) => s.day_number)),
          ).sort(),
          estimatedSessionMinutes: p.estimated_session_minutes ?? 60,
          goalCodes: gList.map((g) => g.code ?? "").filter(Boolean),
          startDate: p.start_date.toISOString().slice(0, 10),
          plannedEndDate: p.planned_end_date.toISOString().slice(0, 10),
        };
      }),
      {
        programName:
          candidate
            .training_programs_training_program_versions_organization_id_program_idTotraining_programs
            .name,
        trainingDays: candidateDays,
        estimatedSessionMinutes: candidate.estimated_session_minutes ?? 60,
        goalCodes: candidate.training_program_goals.map((g) => g.training_goals.code),
        startDate: data.startDate,
        plannedEndDate,
      },
    );

    return {
      startDate: data.startDate,
      plannedEndDate,
      initialStatus: computeInitialAssignmentStatus(data.startDate),
      existingActiveCount: activePrograms.length,
      existingActivePrograms: activePrograms.map((p) => ({
        id: p.id,
        assignmentNumber: p.assignment_number,
        programName: p.program_name,
        status: p.status,
        startDate: p.start_date.toISOString().slice(0, 10),
        plannedEndDate: p.planned_end_date.toISOString().slice(0, 10),
      })),
      warnings,
    };
  });

export const createProgramAssignmentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createAssignmentSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    // HARD RULE: Only Gym Manager & Head Trainer (assignments.create) can assign programs!
    await requireAnyTrainingPermission(
      session,
      orgId,
      TRAINING_PERM_GROUPS.assignmentsCreate,
      data.branchId,
    );

    const prisma = getPrisma();
    const meta = getRequestMeta();

    // Idempotency replay protection
    if (data.idempotencyKey) {
      const existing = await prisma.member_training_programs.findFirst({
        where: { organization_id: orgId, idempotency_key: data.idempotencyKey },
        select: { id: true, assignment_number: true, status: true },
      });
      if (existing) {
        return {
          id: existing.id,
          assignmentNumber: existing.assignment_number,
          status: existing.status,
          replayed: true,
        };
      }
    }

    const settings = await resolveTrainingSettings(orgId, data.branchId);
    const assignmentNumber = await nextAssignmentCode(orgId);

    const supportingUnique = Array.from(new Set(data.supportingTrainerIds));
    if (supportingUnique.includes(data.primaryTrainerId)) {
      throw new AppError(
        ErrorCodes.VALIDATION,
        "Primary trainer cannot also be added as a supporting trainer.",
      );
    }

    return prisma.$transaction(async (tx) => {
      // 1. Validate branch
      const branch = await tx.branches.findFirst({
        where: { organization_id: orgId, id: data.branchId, status: "active", archived_at: null },
      });
      if (!branch) throw new AppError(ErrorCodes.VALIDATION, "Selected branch is not active.");

      // 2. Validate member
      const member = await tx.members.findFirst({
        where: { organization_id: orgId, id: data.memberId, deleted_at: null },
      });
      if (!member) {
        await logSecurityEvent(
          {
            organizationId: orgId,
            branchId: data.branchId,
            actorUserId: session.userId,
            eventType: "training_cross_org_denied",
            severity: "high",
            metadata: { memberId: data.memberId },
            ...meta,
          },
          { db: tx },
        );
        throw new AppError(ErrorCodes.VALIDATION, "Member not found in this organization.");
      }
      if (settings.requireActiveMemberStatus && member.status !== "active") {
        throw new AppError(
          ErrorCodes.VALIDATION,
          `Member must be active for program assignment (current: ${member.status}).`,
        );
      }

      // 3. Validate multiple active programs policy
      if (!settings.allowMultipleActivePrograms) {
        const activeCount = await tx.member_training_programs.count({
          where: {
            organization_id: orgId,
            member_id: data.memberId,
            status: { in: ["scheduled", "active"] },
          },
        });
        if (activeCount > 0) {
          throw new AppError(
            ErrorCodes.CONFLICT,
            "Organization settings allow only one active program per member.",
          );
        }
      }

      // 4. Validate assessment (required, approved, same member, same org, non-expired)
      const asm = await tx.member_training_assessments.findFirst({
        where: { organization_id: orgId, id: data.assessmentId },
      });
      if (!asm) {
        throw new AppError(ErrorCodes.VALIDATION, "Approved member assessment is required.");
      }
      if (asm.member_id !== data.memberId) {
        throw new AppError(
          ErrorCodes.VALIDATION,
          "Selected assessment does not belong to the chosen member.",
        );
      }
      if (!isAssessmentValid(asm.status, asm.expires_at)) {
        throw new AppError(
          ErrorCodes.VALIDATION,
          asm.status !== "approved"
            ? `Assessment must be approved before assignment (current: ${asm.status}).`
            : "Selected assessment has expired. Create and approve a reassessment first.",
        );
      }

      // 5. Validate program & published version
      const version = await tx.training_program_versions.findFirst({
        where: {
          organization_id: orgId,
          id: data.sourceVersionId,
          program_id: data.sourceProgramId,
        },
        include: {
          training_programs_training_program_versions_organization_id_program_idTotraining_programs:
            true,
          training_program_goals: { include: { training_goals: { select: { code: true, name: true } } } },
        },
      });
      if (!version) {
        throw new AppError(ErrorCodes.VALIDATION, "Program version not found.");
      }
      const parentProgram =
        version.training_programs_training_program_versions_organization_id_program_idTotraining_programs;
      if (parentProgram.status === "archived") {
        throw new AppError(
          ErrorCodes.VALIDATION,
          "Archived training programs cannot receive new assignments.",
        );
      }
      if (version.status !== "published") {
        throw new AppError(
          ErrorCodes.VALIDATION,
          "Only published training program versions can be assigned.",
        );
      }

      // 6. Validate primary & supporting trainers (same org, active, branch eligibility)
      const allTrainerIds = [data.primaryTrainerId, ...supportingUnique];
      const trainers = await tx.trainers.findMany({
        where: { organization_id: orgId, id: { in: allTrainerIds } },
        include: {
          employees: { select: { primary_branch_id: true } },
          trainer_branch_assignments: { where: { status: "active" }, select: { branch_id: true } },
        },
      });
      if (trainers.length !== allTrainerIds.length) {
        throw new AppError(
          ErrorCodes.VALIDATION,
          "One or more selected trainers do not belong to this organization.",
        );
      }
      for (const tr of trainers) {
        if (tr.status !== "active") {
          throw new AppError(ErrorCodes.VALIDATION, "Inactive trainers cannot be assigned.");
        }
        const branchIds = new Set([
          ...(tr.employees.primary_branch_id ? [tr.employees.primary_branch_id] : []),
          ...tr.trainer_branch_assignments.map((b) => b.branch_id),
        ]);
        if (
          !settings.allowCrossBranchAssignments &&
          branchIds.size > 0 &&
          !branchIds.has(data.branchId)
        ) {
          throw new AppError(
            ErrorCodes.VALIDATION,
            "One or more trainers are not eligible for the selected branch.",
          );
        }
      }

      const plannedEndDate = computePlannedEndDate(data.startDate, version.duration_weeks);
      const initialStatus = computeInitialAssignmentStatus(data.startDate);

      // 7. Create member_training_programs snapshot header
      const created = await tx.member_training_programs.create({
        data: {
          organization_id: orgId,
          branch_id: data.branchId,
          member_id: data.memberId,
          assessment_id: asm.id,
          source_program_id: version.program_id,
          source_version_id: version.id,
          source_version_number: version.version_number,
          assignment_number: assignmentNumber,
          program_code: parentProgram.code,
          program_name: parentProgram.name,
          description: version.description ?? parentProgram.description,
          goals_snapshot: version.training_program_goals.map((g) => ({
            code: g.training_goals.code,
            name: g.training_goals.name,
            isPrimary: g.is_primary,
          })),
          duration_weeks: version.duration_weeks,
          days_per_week: version.days_per_week,
          estimated_session_minutes: version.estimated_session_minutes,
          assigned_at: new Date(),
          assigned_by: session.userId,
          start_date: parseIsoDate(data.startDate),
          planned_end_date: parseIsoDate(plannedEndDate),
          status: initialStatus,
          is_customized: false,
          idempotency_key: data.idempotencyKey ?? null,
          notes: data.notes ?? null,
          created_by: session.userId,
          updated_by: session.userId,
        },
      });

      // 8. Deep-clone phases / weeks / sessions / exercises independently
      const clonedCounts = await cloneTemplateVersionToMemberSnapshot(tx, {
        organizationId: orgId,
        memberProgramId: created.id,
        sourceVersionId: version.id,
      });

      // 9. Assign Primary + Supporting Trainers
      await tx.member_program_trainers.createMany({
        data: [
          {
            organization_id: orgId,
            member_program_id: created.id,
            trainer_id: data.primaryTrainerId,
            trainer_role: "primary",
            is_active: true,
            assigned_by: session.userId,
          },
          ...supportingUnique.map((trainerId) => ({
            organization_id: orgId,
            member_program_id: created.id,
            trainer_id: trainerId,
            trainer_role: "supporting",
            is_active: true,
            assigned_by: session.userId,
          })),
        ],
      });

      // 10. Status history + audit logs + security event
      await tx.member_program_status_history.create({
        data: {
          organization_id: orgId,
          member_program_id: created.id,
          from_status: null,
          to_status: initialStatus,
          reason: "Initial program assignment",
          changed_by: session.userId,
        },
      });

      await tx.training_program_audit_logs.create({
        data: {
          organization_id: orgId,
          branch_id: data.branchId,
          member_program_id: created.id,
          program_id: version.program_id,
          entity_type: "member_training_program",
          entity_id: created.id,
          action: "program_assigned",
          new_values: {
            assignmentNumber,
            sourceVersionNumber: version.version_number,
            startDate: data.startDate,
            plannedEndDate,
            initialStatus,
            primaryTrainerId: data.primaryTrainerId,
            supportingTrainerIds: supportingUnique,
            clonedCounts,
          },
          changed_by: session.userId,
        },
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: data.branchId,
          actorUserId: session.userId,
          action: "training_program.assigned",
          entityType: "member_training_program",
          entityId: created.id,
          ...meta,
        },
        tx,
      );

      await logSecurityEvent(
        {
          organizationId: orgId,
          branchId: data.branchId,
          actorUserId: session.userId,
          eventType: "training_program_assigned",
          severity: "info",
          metadata: {
            memberProgramId: created.id,
            memberId: data.memberId,
            assessmentId: asm.id,
            sourceVersionId: version.id,
          },
          ...meta,
        },
        { db: tx },
      );

      return {
        id: created.id,
        assignmentNumber: created.assignment_number,
        status: initialStatus,
        plannedEndDate,
        replayed: false,
      };
    });
  });

export const listProgramAssignmentsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        branchId: z.string().uuid().optional(),
        memberId: z.string().uuid().optional(),
        status: z
          .enum(["all", "scheduled", "active", "paused", "completed", "cancelled"])
          .default("all"),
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
      TRAINING_PERM_GROUPS.assignmentsView,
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
            member_program_trainers: {
              some: { trainer_id: scope.trainerIdOnly, is_active: true },
            },
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.member_training_programs.count({ where }),
      prisma.member_training_programs.findMany({
        where,
        include: {
          members: {
            select: { id: true, first_name: true, last_name: true, member_number: true },
          },
          branches: { select: { name: true } },
          member_program_trainers: {
            where: { is_active: true, trainer_role: "primary" },
            include: {
              trainers: {
                include: {
                  employees: {
                    select: { employee_number: true, app_users: { select: { full_name: true } } },
                  },
                },
              },
            },
          },
        },
        orderBy: [{ assigned_at: "desc" }],
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    return {
      items: rows.map((p) => ({
        id: p.id,
        assignmentNumber: p.assignment_number,
        programName: p.program_name,
        sourceVersionNumber: p.source_version_number,
        memberId: p.member_id,
        memberName: formatMemberName(p.members),
        branchName: p.branches.name,
        primaryTrainerName: p.member_program_trainers[0]
          ? formatTrainerName(p.member_program_trainers[0].trainers)
          : "—",
        startDate: p.start_date.toISOString().slice(0, 10),
        plannedEndDate: p.planned_end_date.toISOString().slice(0, 10),
        status: p.status,
        isCustomized: p.is_customized,
      })),
      total,
      page: data.page,
      pageSize: data.pageSize,
      totalPages: Math.max(1, Math.ceil(total / data.pageSize)),
    };
  });

export const getProgramAssignmentFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({ organizationId: z.string().uuid().optional(), assignmentId: z.string().uuid() })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const scope = await resolveTrainingReadScope(
      session,
      orgId,
      TRAINING_PERM_GROUPS.assignmentsView,
    );
    const prisma = getPrisma();

    const p = await prisma.member_training_programs.findFirst({
      where: { organization_id: orgId, id: data.assignmentId },
      include: {
        members: { select: { id: true, first_name: true, last_name: true, member_number: true } },
        branches: { select: { id: true, name: true } },
        member_training_assessments: {
          select: { id: true, assessment_number: true, approved_at: true, expires_at: true },
        },
        member_program_trainers: {
          orderBy: [{ is_active: "desc" }, { assigned_at: "desc" }],
          include: {
            trainers: {
              include: {
                employees: {
                  select: { employee_number: true, app_users: { select: { full_name: true } } },
                },
              },
            },
          },
        },
        member_program_phases: { orderBy: [{ sort_order: "asc" }, { phase_number: "asc" }] },
        member_program_weeks: {
          orderBy: { week_number: "asc" },
          include: {
            member_program_sessions: {
              orderBy: [{ day_number: "asc" }, { position_in_week: "asc" }],
              include: {
                member_program_exercises: { orderBy: { sequence_order: "asc" } },
              },
            },
          },
        },
        member_program_status_history: { orderBy: { created_at: "desc" } },
        member_program_pause_periods: { orderBy: { paused_at: "desc" } },
        member_program_extensions: { orderBy: { created_at: "desc" } },
        training_program_audit_logs: { orderBy: { created_at: "desc" }, take: 50 },
      },
    });

    if (!p) throw AppError.notFound("Program assignment");
    if (scope.memberIdOnly && p.member_id !== scope.memberIdOnly) {
      throw AppError.forbidden("You can only view your own assigned programs.");
    }
    if (scope.trainerIdOnly) {
      const assigned = await isTrainerAssignedToProgram(orgId, p.id, scope.trainerIdOnly);
      if (!assigned) {
        throw AppError.forbidden("You can only view programs assigned to you.");
      }
    }
    if (scope.branchIds && !scope.branchIds.includes(p.branch_id)) {
      throw AppError.forbidden("You do not have access to this branch's program assignment.");
    }

    return {
      id: p.id,
      assignmentNumber: p.assignment_number,
      programCode: p.program_code,
      programName: p.program_name,
      description: p.description,
      sourceVersionId: p.source_version_id,
      sourceVersionNumber: p.source_version_number,
      memberId: p.member_id,
      memberName: formatMemberName(p.members),
      memberNumber: p.members.member_number,
      branchId: p.branch_id,
      branchName: p.branches.name,
      assessmentNumber: p.member_training_assessments.assessment_number,
      assessmentId: p.member_training_assessments.id,
      durationWeeks: p.duration_weeks,
      assignedAt: p.assigned_at.toISOString(),
      startDate: p.start_date.toISOString().slice(0, 10),
      plannedEndDate: p.planned_end_date.toISOString().slice(0, 10),
      actualEndDate: p.actual_end_date?.toISOString().slice(0, 10) ?? null,
      status: p.status,
      isCustomized: p.is_customized,
      notes: p.notes,
      trainers: p.member_program_trainers.map((mt) => ({
        id: mt.id,
        trainerId: mt.trainer_id,
        trainerName: formatTrainerName(mt.trainers),
        role: mt.trainer_role,
        isActive: mt.is_active,
        assignedAt: mt.assigned_at.toISOString(),
        removedAt: mt.removed_at?.toISOString() ?? null,
        removalReason: mt.removal_reason,
      })),
      weeks: p.member_program_weeks.map((w) => ({
        id: w.id,
        weekNumber: w.week_number,
        title: w.title,
        isDeload: w.is_deload,
        sessions: w.member_program_sessions.map((s) => ({
          id: s.id,
          dayNumber: s.day_number,
          name: s.name,
          sessionType: s.session_type,
          isRestDay: s.is_rest_day,
          exercises: s.member_program_exercises.map((e) => ({
            id: e.id,
            exerciseId: e.exercise_id,
            exerciseName: e.exercise_name_snapshot,
            sequenceOrder: e.sequence_order,
            measurementType: e.measurement_type as MeasurementType,
            sets: e.sets,
            minReps: e.min_reps,
            maxReps: e.max_reps,
            targetWeight: e.target_weight !== null ? Number(e.target_weight) : null,
            weightUnit: e.weight_unit,
            targetDurationSeconds: e.target_duration_seconds,
            targetDistanceMeters:
              e.target_distance_meters !== null ? Number(e.target_distance_meters) : null,
            targetRounds: e.target_rounds,
            restSeconds: e.rest_seconds,
            tempo: e.tempo,
            targetRpe: e.target_rpe !== null ? Number(e.target_rpe) : null,
            instructions: e.instructions,
            notes: e.notes,
            originalPrescription: e.original_prescription,
            isCustomized: e.is_customized,
          })),
        })),
      })),
      statusHistory: p.member_program_status_history.map((h) => ({
        id: h.id,
        fromStatus: h.from_status,
        toStatus: h.to_status,
        reason: h.reason,
        createdAt: h.created_at.toISOString(),
      })),
      pausePeriods: p.member_program_pause_periods.map((pp) => ({
        id: pp.id,
        pausedAt: pp.paused_at.toISOString(),
        pauseReason: pp.pause_reason,
        resumedAt: pp.resumed_at?.toISOString() ?? null,
        resumeReason: pp.resume_reason,
      })),
      extensions: p.member_program_extensions.map((ext) => ({
        id: ext.id,
        previousEndDate: ext.previous_planned_end_date.toISOString().slice(0, 10),
        newEndDate: ext.new_planned_end_date.toISOString().slice(0, 10),
        extensionDays: ext.extension_days,
        reason: ext.reason,
        createdAt: ext.created_at.toISOString(),
      })),
      auditLogs: p.training_program_audit_logs.map((al) => ({
        id: al.id,
        entityType: al.entity_type,
        action: al.action,
        oldValues: al.old_values,
        newValues: al.new_values,
        reason: al.reason,
        createdAt: al.created_at.toISOString(),
      })),
    };
  });

export const changePrimaryTrainerFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        assignmentId: z.string().uuid(),
        newPrimaryTrainerId: z.string().uuid(),
        reason: z.string().trim().max(500).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const p = await prisma.member_training_programs.findFirst({
      where: { organization_id: orgId, id: data.assignmentId },
    });
    if (!p) throw AppError.notFound("Program assignment");
    await requireAnyTrainingPermission(
      session,
      orgId,
      TRAINING_PERM_GROUPS.assignmentsChangePrimaryTrainer,
      p.branch_id,
    );

    const newTr = await prisma.trainers.findFirst({
      where: { organization_id: orgId, id: data.newPrimaryTrainerId, status: "active" },
    });
    if (!newTr) throw new AppError(ErrorCodes.VALIDATION, "Selected primary trainer is invalid or inactive.");

    return prisma.$transaction(async (tx) => {
      const oldPrimary = await tx.member_program_trainers.findFirst({
        where: {
          organization_id: orgId,
          member_program_id: p.id,
          trainer_role: "primary",
          is_active: true,
        },
      });
      if (oldPrimary?.trainer_id === data.newPrimaryTrainerId) return { ok: true };

      if (oldPrimary) {
        await tx.member_program_trainers.update({
          where: { id: oldPrimary.id },
          data: {
            is_active: false,
            removed_at: new Date(),
            removed_by: session.userId,
            removal_reason: data.reason ?? "Primary trainer changed",
          },
        });
      }

      // If new primary was currently supporting, deactivate supporting row first to avoid unique conflict
      await tx.member_program_trainers.updateMany({
        where: {
          organization_id: orgId,
          member_program_id: p.id,
          trainer_id: data.newPrimaryTrainerId,
          is_active: true,
        },
        data: {
          is_active: false,
          removed_at: new Date(),
          removed_by: session.userId,
          removal_reason: "Promoted to primary trainer",
        },
      });

      await tx.member_program_trainers.create({
        data: {
          organization_id: orgId,
          member_program_id: p.id,
          trainer_id: data.newPrimaryTrainerId,
          trainer_role: "primary",
          is_active: true,
          assigned_by: session.userId,
        },
      });

      await tx.training_program_audit_logs.create({
        data: {
          organization_id: orgId,
          branch_id: p.branch_id,
          member_program_id: p.id,
          entity_type: "member_program_trainer",
          action: "primary_trainer_changed",
          old_values: { trainerId: oldPrimary?.trainer_id ?? null },
          new_values: { trainerId: data.newPrimaryTrainerId },
          reason: data.reason ?? null,
          changed_by: session.userId,
        },
      });

      await logSecurityEvent(
        {
          organizationId: orgId,
          branchId: p.branch_id,
          actorUserId: session.userId,
          eventType: "training_program_primary_trainer_changed",
          severity: "info",
          metadata: { memberProgramId: p.id, newPrimaryTrainerId: data.newPrimaryTrainerId },
          ...meta,
        },
        { db: tx },
      );
      return { ok: true };
    });
  });

export const manageSupportingTrainerFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        assignmentId: z.string().uuid(),
        trainerId: z.string().uuid(),
        operation: z.enum(["add", "remove"]),
        reason: z.string().trim().max(500).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const p = await prisma.member_training_programs.findFirst({
      where: { organization_id: orgId, id: data.assignmentId },
    });
    if (!p) throw AppError.notFound("Program assignment");
    await requireAnyTrainingPermission(
      session,
      orgId,
      TRAINING_PERM_GROUPS.assignmentsManageSupportingTrainers,
      p.branch_id,
    );

    return prisma.$transaction(async (tx) => {
      if (data.operation === "add") {
        const tr = await tx.trainers.findFirst({
          where: { organization_id: orgId, id: data.trainerId, status: "active" },
        });
        if (!tr) throw new AppError(ErrorCodes.VALIDATION, "Trainer is inactive or not found.");

        const dup = await tx.member_program_trainers.findFirst({
          where: {
            organization_id: orgId,
            member_program_id: p.id,
            trainer_id: data.trainerId,
            is_active: true,
          },
        });
        if (dup) {
          throw new AppError(
            ErrorCodes.CONFLICT,
            dup.trainer_role === "primary"
              ? "Primary trainer cannot also be added as a supporting trainer."
              : "Trainer is already assigned to this program.",
          );
        }

        await tx.member_program_trainers.create({
          data: {
            organization_id: orgId,
            member_program_id: p.id,
            trainer_id: data.trainerId,
            trainer_role: "supporting",
            is_active: true,
            assigned_by: session.userId,
          },
        });
      } else {
        await tx.member_program_trainers.updateMany({
          where: {
            organization_id: orgId,
            member_program_id: p.id,
            trainer_id: data.trainerId,
            trainer_role: "supporting",
            is_active: true,
          },
          data: {
            is_active: false,
            removed_at: new Date(),
            removed_by: session.userId,
            removal_reason: data.reason ?? "Supporting trainer removed",
          },
        });
      }

      await tx.training_program_audit_logs.create({
        data: {
          organization_id: orgId,
          branch_id: p.branch_id,
          member_program_id: p.id,
          entity_type: "member_program_trainer",
          action:
            data.operation === "add" ? "supporting_trainer_added" : "supporting_trainer_removed",
          new_values: { trainerId: data.trainerId },
          reason: data.reason ?? null,
          changed_by: session.userId,
        },
      });
      return { ok: true };
    });
  });

// --- Phase 5: Snapshot Customization Server Functions ------------------------

export const updateSnapshotExerciseFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    prescriptionSchema
      .extend({
        organizationId: z.string().uuid().optional(),
        assignmentId: z.string().uuid(),
        snapshotExerciseId: z.string().uuid(),
        changeReason: z.string().trim().max(500).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const p = await prisma.member_training_programs.findFirst({
      where: { organization_id: orgId, id: data.assignmentId },
    });
    if (!p) throw AppError.notFound("Program assignment");
    await requireAnyTrainingPermission(
      session,
      orgId,
      TRAINING_PERM_GROUPS.assignmentsCustomize,
      p.branch_id,
    );

    if (p.status === "cancelled" || p.status === "completed") {
      throw new AppError(
        ErrorCodes.CONFLICT,
        `Cannot customize a ${p.status} member program.`,
      );
    }

    const settings = await resolveTrainingSettings(orgId, p.branch_id);
    if (!settings.enableSnapshotCustomization) {
      throw AppError.forbidden("Snapshot customization is disabled in settings.");
    }
    if (settings.requireChangeReason && (!data.changeReason || data.changeReason.length < 3)) {
      throw new AppError(ErrorCodes.VALIDATION, "A change reason is required by gym settings.");
    }

    const errs = validateExercisePrescription(data);
    if (errs.length > 0) throw new AppError(ErrorCodes.VALIDATION, errs.join(" "));

    return prisma.$transaction(async (tx) => {
      const existing = await tx.member_program_exercises.findFirst({
        where: {
          organization_id: orgId,
          member_program_id: p.id,
          id: data.snapshotExerciseId,
        },
      });
      if (!existing) throw AppError.notFound("Snapshot exercise");

      const oldSnapshot = {
        measurementType: existing.measurement_type,
        sets: existing.sets,
        minReps: existing.min_reps,
        maxReps: existing.max_reps,
        targetWeight: existing.target_weight !== null ? Number(existing.target_weight) : null,
        weightUnit: existing.weight_unit,
        targetDurationSeconds: existing.target_duration_seconds,
        targetDistanceMeters:
          existing.target_distance_meters !== null ? Number(existing.target_distance_meters) : null,
        targetRounds: existing.target_rounds,
        restSeconds: existing.rest_seconds,
        tempo: existing.tempo,
        targetRpe: existing.target_rpe !== null ? Number(existing.target_rpe) : null,
        instructions: existing.instructions,
        notes: existing.notes,
      };

      const newSnapshot = {
        measurementType: data.measurementType,
        sets: data.sets ?? null,
        minReps: data.minReps ?? null,
        maxReps: data.maxReps ?? null,
        targetWeight: data.targetWeight ?? null,
        weightUnit: data.weightUnit,
        targetDurationSeconds: data.targetDurationSeconds ?? null,
        targetDistanceMeters: data.targetDistanceMeters ?? null,
        targetRounds: data.targetRounds ?? null,
        restSeconds: data.restSeconds ?? null,
        tempo: data.tempo ?? null,
        targetRpe: data.targetRpe ?? null,
        instructions: data.instructions ?? null,
        notes: data.notes ?? null,
      };

      await tx.member_program_exercises.update({
        where: { id: existing.id },
        data: {
          measurement_type: newSnapshot.measurementType,
          sets: newSnapshot.sets,
          min_reps: newSnapshot.minReps,
          max_reps: newSnapshot.maxReps,
          target_weight: newSnapshot.targetWeight,
          weight_unit: newSnapshot.weightUnit,
          target_duration_seconds: newSnapshot.targetDurationSeconds,
          target_distance_meters: newSnapshot.targetDistanceMeters,
          target_rounds: newSnapshot.targetRounds,
          rest_seconds: newSnapshot.restSeconds,
          tempo: newSnapshot.tempo,
          target_rpe: newSnapshot.targetRpe,
          instructions: newSnapshot.instructions,
          notes: newSnapshot.notes,
          is_customized: true,
          customization_source: "manual_edit",
        },
      });

      await tx.member_training_programs.update({
        where: { id: p.id },
        data: { is_customized: true, updated_by: session.userId },
      });

      await tx.training_program_audit_logs.create({
        data: {
          organization_id: orgId,
          branch_id: p.branch_id,
          member_program_id: p.id,
          program_id: p.source_program_id,
          entity_type: "member_program_exercise",
          entity_id: existing.id,
          action: "snapshot_exercise_updated",
          old_values: oldSnapshot,
          new_values: newSnapshot,
          reason: data.changeReason ?? null,
          changed_by: session.userId,
        },
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: p.branch_id,
          actorUserId: session.userId,
          action: "member_program.snapshot_exercise_updated",
          entityType: "member_program_exercise",
          entityId: existing.id,
          changes: buildFieldDiff(oldSnapshot, newSnapshot),
          ...meta,
        },
        tx,
      );

      return { ok: true };
    });
  });

export const addSnapshotExerciseFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    prescriptionSchema
      .extend({
        organizationId: z.string().uuid().optional(),
        assignmentId: z.string().uuid(),
        snapshotSessionId: z.string().uuid(),
        exerciseId: z.string().uuid(),
        changeReason: z.string().trim().max(500).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const p = await prisma.member_training_programs.findFirst({
      where: { organization_id: orgId, id: data.assignmentId },
    });
    if (!p) throw AppError.notFound("Program assignment");
    await requireAnyTrainingPermission(
      session,
      orgId,
      TRAINING_PERM_GROUPS.assignmentsCustomize,
      p.branch_id,
    );
    if (p.status === "cancelled" || p.status === "completed") {
      throw new AppError(ErrorCodes.CONFLICT, `Cannot customize a ${p.status} member program.`);
    }

    const errs = validateExercisePrescription(data);
    if (errs.length > 0) throw new AppError(ErrorCodes.VALIDATION, errs.join(" "));

    const ex = await prisma.exercises.findFirst({
      where: {
        id: data.exerciseId,
        status: "active",
        OR: [{ organization_id: null }, { organization_id: orgId }],
      },
    });
    if (!ex) throw new AppError(ErrorCodes.VALIDATION, "Exercise not found or archived.");

    return prisma.$transaction(async (tx) => {
      const max = await tx.member_program_exercises.aggregate({
        where: { organization_id: orgId, member_program_session_id: data.snapshotSessionId },
        _max: { sequence_order: true },
      });
      const seq = (max._max.sequence_order ?? 0) + 1;

      const created = await tx.member_program_exercises.create({
        data: {
          organization_id: orgId,
          member_program_id: p.id,
          member_program_session_id: data.snapshotSessionId,
          exercise_id: ex.id,
          sequence_order: seq,
          exercise_name_snapshot: ex.name,
          exercise_description_snapshot: ex.description,
          exercise_instructions_snapshot: data.instructions ?? ex.instructions,
          safety_instructions_snapshot: ex.safety_instructions,
          measurement_type: data.measurementType,
          sets: data.sets ?? null,
          min_reps: data.minReps ?? null,
          max_reps: data.maxReps ?? null,
          target_weight: data.targetWeight ?? null,
          weight_unit: data.weightUnit,
          target_duration_seconds: data.targetDurationSeconds ?? null,
          target_distance_meters: data.targetDistanceMeters ?? null,
          target_rounds: data.targetRounds ?? null,
          rest_seconds: data.restSeconds ?? null,
          tempo: data.tempo ?? null,
          target_rpe: data.targetRpe ?? null,
          instructions: data.instructions ?? null,
          notes: data.notes ?? null,
          original_prescription: {},
          is_customized: true,
          customization_source: "added_to_snapshot",
        },
      });

      await tx.member_training_programs.update({
        where: { id: p.id },
        data: { is_customized: true, updated_by: session.userId },
      });

      await tx.training_program_audit_logs.create({
        data: {
          organization_id: orgId,
          branch_id: p.branch_id,
          member_program_id: p.id,
          entity_type: "member_program_exercise",
          entity_id: created.id,
          action: "snapshot_exercise_added",
          new_values: { exerciseName: ex.name, measurementType: data.measurementType },
          reason: data.changeReason ?? null,
          changed_by: session.userId,
        },
      });
      return { id: created.id };
    });
  });

export const removeSnapshotExerciseFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        assignmentId: z.string().uuid(),
        snapshotExerciseId: z.string().uuid(),
        changeReason: z.string().trim().max(500).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const p = await prisma.member_training_programs.findFirst({
      where: { organization_id: orgId, id: data.assignmentId },
    });
    if (!p) throw AppError.notFound("Program assignment");
    await requireAnyTrainingPermission(
      session,
      orgId,
      TRAINING_PERM_GROUPS.assignmentsCustomize,
      p.branch_id,
    );

    return prisma.$transaction(async (tx) => {
      const existing = await tx.member_program_exercises.findFirst({
        where: {
          organization_id: orgId,
          member_program_id: p.id,
          id: data.snapshotExerciseId,
        },
      });
      if (!existing) throw AppError.notFound("Snapshot exercise");

      await tx.member_program_exercises.delete({ where: { id: existing.id } });
      await tx.member_training_programs.update({
        where: { id: p.id },
        data: { is_customized: true, updated_by: session.userId },
      });
      await tx.training_program_audit_logs.create({
        data: {
          organization_id: orgId,
          branch_id: p.branch_id,
          member_program_id: p.id,
          entity_type: "member_program_exercise",
          entity_id: existing.id,
          action: "snapshot_exercise_removed",
          old_values: { exerciseName: existing.exercise_name_snapshot },
          reason: data.changeReason ?? null,
          changed_by: session.userId,
        },
      });
      return { ok: true };
    });
  });

export const reorderSnapshotExercisesFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        assignmentId: z.string().uuid(),
        snapshotSessionId: z.string().uuid(),
        orderedIds: z.array(z.string().uuid()).min(1),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const p = await prisma.member_training_programs.findFirst({
      where: { organization_id: orgId, id: data.assignmentId },
    });
    if (!p) throw AppError.notFound("Program assignment");
    await requireAnyTrainingPermission(
      session,
      orgId,
      TRAINING_PERM_GROUPS.assignmentsCustomize,
      p.branch_id,
    );

    await prisma.$transaction(async (tx) => {
      for (let i = 0; i < data.orderedIds.length; i++) {
        await tx.member_program_exercises.updateMany({
          where: {
            organization_id: orgId,
            member_program_id: p.id,
            member_program_session_id: data.snapshotSessionId,
            id: data.orderedIds[i],
          },
          data: { sequence_order: 10000 + i + 1 },
        });
      }
      for (let i = 0; i < data.orderedIds.length; i++) {
        await tx.member_program_exercises.updateMany({
          where: {
            organization_id: orgId,
            member_program_id: p.id,
            member_program_session_id: data.snapshotSessionId,
            id: data.orderedIds[i],
          },
          data: { sequence_order: i + 1, is_customized: true },
        });
      }
      await tx.member_training_programs.update({
        where: { id: p.id },
        data: { is_customized: true, updated_by: session.userId },
      });
      await tx.training_program_audit_logs.create({
        data: {
          organization_id: orgId,
          branch_id: p.branch_id,
          member_program_id: p.id,
          entity_type: "member_program_session",
          entity_id: data.snapshotSessionId,
          action: "snapshot_exercises_reordered",
          new_values: { orderedIds: data.orderedIds },
          changed_by: session.userId,
        },
      });
    });
    return { ok: true };
  });

// --- Phase 6: Program Lifecycle (Pause / Resume / Extend / Complete / Cancel) ---

export const pauseProgramAssignmentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        assignmentId: z.string().uuid(),
        reason: z.string().trim().max(500).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    return prisma.$transaction(async (tx) => {
      const p = await tx.member_training_programs.findFirst({
        where: { organization_id: orgId, id: data.assignmentId },
      });
      if (!p) throw AppError.notFound("Program assignment");
      await requireAnyTrainingPermission(
        session,
        orgId,
        TRAINING_PERM_GROUPS.assignmentsPause,
        p.branch_id,
      );

      const settings = await resolveTrainingSettings(orgId, p.branch_id, tx);
      if (!settings.enableManualPause) {
        throw AppError.forbidden("Manual program pause is disabled in settings.");
      }
      if (settings.requirePauseReason && (!data.reason || data.reason.length < 3)) {
        throw new AppError(ErrorCodes.VALIDATION, "A reason is required to pause a program.");
      }

      const err = validatePauseTransition(p.status as MemberProgramStatus);
      if (err) throw new AppError(ErrorCodes.CONFLICT, err);

      // Note: Pause NEVER automatically changes planned_end_date!
      await tx.member_training_programs.update({
        where: { id: p.id },
        data: { status: "paused", updated_by: session.userId },
      });

      await tx.member_program_pause_periods.create({
        data: {
          organization_id: orgId,
          member_program_id: p.id,
          paused_at: new Date(),
          paused_by: session.userId,
          pause_reason: data.reason ?? null,
        },
      });

      await tx.member_program_status_history.create({
        data: {
          organization_id: orgId,
          member_program_id: p.id,
          from_status: p.status,
          to_status: "paused",
          reason: data.reason ?? null,
          changed_by: session.userId,
        },
      });

      await tx.training_program_audit_logs.create({
        data: {
          organization_id: orgId,
          branch_id: p.branch_id,
          member_program_id: p.id,
          entity_type: "member_training_program",
          entity_id: p.id,
          action: "program_paused",
          old_values: { status: p.status, plannedEndDate: p.planned_end_date.toISOString().slice(0, 10) },
          new_values: { status: "paused", plannedEndDate: p.planned_end_date.toISOString().slice(0, 10) },
          reason: data.reason ?? null,
          changed_by: session.userId,
        },
      });

      await queueTrainingNotification(tx, {
        organizationId: orgId,
        branchId: p.branch_id,
        definitionCode: "training.program_paused",
        entityType: "member_training_program",
        entityId: p.id,
        memberId: p.member_id,
        dedupeKey: `prog-paused:${p.id}:${Date.now()}`,
        payload: { program_name: p.program_name, reason: data.reason ?? "" },
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: p.branch_id,
          actorUserId: session.userId,
          action: "member_program.paused",
          entityType: "member_training_program",
          entityId: p.id,
          ...meta,
        },
        tx,
      );

      return { id: p.id, status: "paused" };
    });
  });

export const resumeProgramAssignmentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        assignmentId: z.string().uuid(),
        reason: z.string().trim().max(500).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    return prisma.$transaction(async (tx) => {
      const p = await tx.member_training_programs.findFirst({
        where: { organization_id: orgId, id: data.assignmentId },
      });
      if (!p) throw AppError.notFound("Program assignment");
      await requireAnyTrainingPermission(
        session,
        orgId,
        TRAINING_PERM_GROUPS.assignmentsResume,
        p.branch_id,
      );

      const settings = await resolveTrainingSettings(orgId, p.branch_id, tx);
      if (!settings.enableManualResume) {
        throw AppError.forbidden("Manual program resume is disabled in settings.");
      }

      const err = validateResumeTransition(p.status as MemberProgramStatus);
      if (err) throw new AppError(ErrorCodes.CONFLICT, err);

      await tx.member_training_programs.update({
        where: { id: p.id },
        data: { status: "active", updated_by: session.userId },
      });

      await tx.member_program_pause_periods.updateMany({
        where: {
          organization_id: orgId,
          member_program_id: p.id,
          resumed_at: null,
        },
        data: {
          resumed_at: new Date(),
          resumed_by: session.userId,
          resume_reason: data.reason ?? null,
        },
      });

      await tx.member_program_status_history.create({
        data: {
          organization_id: orgId,
          member_program_id: p.id,
          from_status: "paused",
          to_status: "active",
          reason: data.reason ?? null,
          changed_by: session.userId,
        },
      });

      await tx.training_program_audit_logs.create({
        data: {
          organization_id: orgId,
          branch_id: p.branch_id,
          member_program_id: p.id,
          entity_type: "member_training_program",
          entity_id: p.id,
          action: "program_resumed",
          old_values: { status: "paused" },
          new_values: { status: "active" },
          reason: data.reason ?? null,
          changed_by: session.userId,
        },
      });

      await queueTrainingNotification(tx, {
        organizationId: orgId,
        branchId: p.branch_id,
        definitionCode: "training.program_resumed",
        entityType: "member_training_program",
        entityId: p.id,
        memberId: p.member_id,
        dedupeKey: `prog-resumed:${p.id}:${Date.now()}`,
        payload: { program_name: p.program_name },
      });

      return { id: p.id, status: "active" };
    });
  });

export const extendProgramAssignmentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        assignmentId: z.string().uuid(),
        newPlannedEndDate: isoDateSchema,
        reason: z.string().trim().max(500).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    return prisma.$transaction(async (tx) => {
      const p = await tx.member_training_programs.findFirst({
        where: { organization_id: orgId, id: data.assignmentId },
      });
      if (!p) throw AppError.notFound("Program assignment");
      await requireAnyTrainingPermission(
        session,
        orgId,
        TRAINING_PERM_GROUPS.assignmentsExtend,
        p.branch_id,
      );

      const settings = await resolveTrainingSettings(orgId, p.branch_id, tx);
      if (!settings.enableExtension) {
        throw AppError.forbidden("Program extension is disabled in settings.");
      }
      if (settings.requireExtensionReason && (!data.reason || data.reason.length < 3)) {
        throw new AppError(ErrorCodes.VALIDATION, "A reason is required to extend a program.");
      }

      const prevEnd = p.planned_end_date.toISOString().slice(0, 10);
      const { error, extensionDays } = validateExtension({
        currentStatus: p.status as MemberProgramStatus,
        currentPlannedEndDate: prevEnd,
        newPlannedEndDate: data.newPlannedEndDate,
        maxExtensionDays: settings.maxExtensionDays,
      });
      if (error) throw new AppError(ErrorCodes.VALIDATION, error);

      await tx.member_training_programs.update({
        where: { id: p.id },
        data: {
          planned_end_date: parseIsoDate(data.newPlannedEndDate),
          updated_by: session.userId,
        },
      });

      await tx.member_program_extensions.create({
        data: {
          organization_id: orgId,
          member_program_id: p.id,
          previous_planned_end_date: parseIsoDate(prevEnd),
          new_planned_end_date: parseIsoDate(data.newPlannedEndDate),
          extension_days: extensionDays,
          reason: data.reason ?? null,
          extended_by: session.userId,
        },
      });

      await tx.training_program_audit_logs.create({
        data: {
          organization_id: orgId,
          branch_id: p.branch_id,
          member_program_id: p.id,
          entity_type: "member_training_program",
          entity_id: p.id,
          action: "program_extended",
          old_values: { plannedEndDate: prevEnd },
          new_values: { plannedEndDate: data.newPlannedEndDate, extensionDays },
          reason: data.reason ?? null,
          changed_by: session.userId,
        },
      });

      await queueTrainingNotification(tx, {
        organizationId: orgId,
        branchId: p.branch_id,
        definitionCode: "training.program_extended",
        entityType: "member_training_program",
        entityId: p.id,
        memberId: p.member_id,
        dedupeKey: `prog-ext:${p.id}:${data.newPlannedEndDate}`,
        payload: { program_name: p.program_name, new_end_date: data.newPlannedEndDate },
      });

      return { id: p.id, plannedEndDate: data.newPlannedEndDate, extensionDays };
    });
  });

export const completeProgramAssignmentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        assignmentId: z.string().uuid(),
        reason: z.string().trim().max(500).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    return prisma.$transaction(async (tx) => {
      const p = await tx.member_training_programs.findFirst({
        where: { organization_id: orgId, id: data.assignmentId },
      });
      if (!p) throw AppError.notFound("Program assignment");
      await requireAnyTrainingPermission(
        session,
        orgId,
        TRAINING_PERM_GROUPS.assignmentsComplete,
        p.branch_id,
      );

      const err = validateCompleteTransition(p.status as MemberProgramStatus);
      if (err) throw new AppError(ErrorCodes.CONFLICT, err);

      const today = new Date();
      await tx.member_training_programs.update({
        where: { id: p.id },
        data: { status: "completed", actual_end_date: today, updated_by: session.userId },
      });
      await tx.member_program_status_history.create({
        data: {
          organization_id: orgId,
          member_program_id: p.id,
          from_status: p.status,
          to_status: "completed",
          reason: data.reason ?? "Program completed",
          changed_by: session.userId,
        },
      });
      await tx.training_program_audit_logs.create({
        data: {
          organization_id: orgId,
          branch_id: p.branch_id,
          member_program_id: p.id,
          entity_type: "member_training_program",
          entity_id: p.id,
          action: "program_completed",
          old_values: { status: p.status },
          new_values: { status: "completed" },
          reason: data.reason ?? null,
          changed_by: session.userId,
        },
      });
      return { id: p.id, status: "completed" };
    });
  });

export const cancelProgramAssignmentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        assignmentId: z.string().uuid(),
        reason: z.string().trim().min(3).max(500),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    return prisma.$transaction(async (tx) => {
      const p = await tx.member_training_programs.findFirst({
        where: { organization_id: orgId, id: data.assignmentId },
      });
      if (!p) throw AppError.notFound("Program assignment");
      await requireAnyTrainingPermission(
        session,
        orgId,
        TRAINING_PERM_GROUPS.assignmentsCancel,
        p.branch_id,
      );

      const err = validateCancelTransition(p.status as MemberProgramStatus);
      if (err) throw new AppError(ErrorCodes.CONFLICT, err);

      await tx.member_training_programs.update({
        where: { id: p.id },
        data: {
          status: "cancelled",
          actual_end_date: new Date(),
          cancelled_reason: data.reason,
          updated_by: session.userId,
        },
      });
      await tx.member_program_status_history.create({
        data: {
          organization_id: orgId,
          member_program_id: p.id,
          from_status: p.status,
          to_status: "cancelled",
          reason: data.reason,
          changed_by: session.userId,
        },
      });
      await tx.training_program_audit_logs.create({
        data: {
          organization_id: orgId,
          branch_id: p.branch_id,
          member_program_id: p.id,
          entity_type: "member_training_program",
          entity_id: p.id,
          action: "program_cancelled",
          old_values: { status: p.status },
          new_values: { status: "cancelled" },
          reason: data.reason,
          changed_by: session.userId,
        },
      });
      return { id: p.id, status: "cancelled" };
    });
  });
