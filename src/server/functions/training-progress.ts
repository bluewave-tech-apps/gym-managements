import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import {
  TRAINING_PERM_GROUPS,
  findMemberIdForUser,
  requireAnyTrainingPermission,
  resolveTrainingReadScope,
} from "@/server/training-programs/permissions";

export const getTrainingDashboardKpisFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        branchId: z.string().uuid().optional(),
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
      TRAINING_PERM_GROUPS.programsView,
      data.branchId ?? null,
    );
    const prisma = getPrisma();
    const branchFilter = scope.branchIds ? { branch_id: { in: scope.branchIds } } : {};

    const [
      totalPrograms,
      publishedPrograms,
      draftPrograms,
      assignmentsByStatus,
      pendingAssessments,
      pendingReviews,
      activeTrainers,
      completedWorkouts30d,
    ] = await Promise.all([
      prisma.training_programs.count({ where: { organization_id: orgId } }),
      prisma.training_programs.count({ where: { organization_id: orgId, status: "published" } }),
      prisma.training_programs.count({ where: { organization_id: orgId, status: "draft" } }),
      prisma.member_training_programs.groupBy({
        by: ["status"],
        where: { organization_id: orgId, ...branchFilter },
        _count: { id: true },
      }),
      prisma.member_training_assessments.count({
        where: { organization_id: orgId, status: "submitted", ...branchFilter },
      }),
      prisma.member_workout_sessions.count({
        where: {
          organization_id: orgId,
          status: "completed",
          review_status: { in: ["pending", "needs_attention"] },
          ...branchFilter,
        },
      }),
      prisma.trainers.count({ where: { organization_id: orgId, status: "active" } }),
      prisma.member_workout_sessions.count({
        where: {
          organization_id: orgId,
          status: "completed",
          completed_at: { gte: new Date(Date.now() - 30 * 86_400_000) },
          ...branchFilter,
        },
      }),
    ]);

    const statusCounts: Record<string, number> = {};
    for (const row of assignmentsByStatus) {
      statusCounts[row.status] = row._count.id;
    }

    return {
      totalPrograms,
      publishedPrograms,
      draftPrograms,
      activeMemberPrograms: statusCounts.active ?? 0,
      scheduledPrograms: statusCounts.scheduled ?? 0,
      pausedPrograms: statusCounts.paused ?? 0,
      completedPrograms: statusCounts.completed ?? 0,
      cancelledPrograms: statusCounts.cancelled ?? 0,
      pendingAssessments,
      pendingReviews,
      activeTrainers,
      completedWorkouts30d,
      statusBreakdown: [
        { status: "Active", count: statusCounts.active ?? 0 },
        { status: "Scheduled", count: statusCounts.scheduled ?? 0 },
        { status: "Paused", count: statusCounts.paused ?? 0 },
        { status: "Completed", count: statusCounts.completed ?? 0 },
        { status: "Cancelled", count: statusCounts.cancelled ?? 0 },
      ],
    };
  });

export const getMemberProgressFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        memberId: z.string().uuid().optional(),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    let targetMemberId = data.memberId ?? null;
    if (!targetMemberId) {
      await requireAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.progressViewOwn);
      targetMemberId = await findMemberIdForUser(orgId, session.userId);
      if (!targetMemberId) {
        return {
          completedWorkouts: 0,
          skippedWorkouts: 0,
          avgRpe: null,
          weeklyConsistency: [],
          weightProgression: [],
        };
      }
    } else {
      await requireAnyTrainingPermission(
        session,
        orgId,
        TRAINING_PERM_GROUPS.progressViewAssigned,
      );
    }

    const workouts = await prisma.member_workout_sessions.findMany({
      where: { organization_id: orgId, member_id: targetMemberId },
      include: {
        member_exercise_logs: {
          where: { completion_status: "completed" },
          select: {
            exercise_name_snapshot: true,
            actual_weight: true,
            actual_reps: true,
            actual_rpe: true,
            actual_duration_seconds: true,
            created_at: true,
          },
        },
      },
      orderBy: { scheduled_date: "asc" },
      take: 200,
    });

    const completed = workouts.filter((w) => w.status === "completed");
    const skipped = workouts.filter((w) => w.status === "skipped");

    const rpes = completed.flatMap((w) =>
      w.member_exercise_logs
        .map((e) => (e.actual_rpe !== null ? Number(e.actual_rpe) : null))
        .filter((v): v is number => v !== null),
    );
    const avgRpe =
      rpes.length > 0 ? Math.round((rpes.reduce((a, b) => a + b, 0) / rpes.length) * 10) / 10 : null;

    // Weekly completed workout counts derived purely from actual logged data
    const weekMap = new Map<string, number>();
    for (const w of completed) {
      const dt = w.scheduled_date;
      const monday = new Date(dt.getTime());
      const day = monday.getUTCDay() || 7;
      monday.setUTCDate(monday.getUTCDate() - day + 1);
      const key = monday.toISOString().slice(0, 10);
      weekMap.set(key, (weekMap.get(key) ?? 0) + 1);
    }
    const weeklyConsistency = Array.from(weekMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-12)
      .map(([week, count]) => ({ week, count }));

    // Exercise weight progression (top logged weighted exercises, real data only)
    const weightProgression = completed
      .flatMap((w) =>
        w.member_exercise_logs
          .filter((e) => e.actual_weight !== null && Number(e.actual_weight) > 0)
          .map((e) => ({
            date: w.scheduled_date.toISOString().slice(0, 10),
            exercise: e.exercise_name_snapshot,
            weight: Number(e.actual_weight),
          })),
      )
      .slice(-40);

    return {
      completedWorkouts: completed.length,
      skippedWorkouts: skipped.length,
      avgRpe,
      weeklyConsistency,
      weightProgression,
    };
  });
