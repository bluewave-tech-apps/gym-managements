import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { checkUserPermission } from "@/server/auth/authorization";
import type { SessionContext } from "@/server/auth/types";

/**
 * Dual-catalog permission groups bridging the 6 existing 2-segment
 * `training_programs.*` permissions with the 41 new 3-segment permissions.
 * Explicit `override_deny` on ANY alias immediately blocks access.
 */
export const TRAINING_PERM_GROUPS = {
  // Exercises
  exercisesView: ["training_programs.exercises.view", "training_programs.view"],
  exercisesCreate: ["training_programs.exercises.create", "training_programs.create"],
  exercisesUpdate: ["training_programs.exercises.update", "training_programs.update"],
  exercisesArchive: ["training_programs.exercises.archive", "training_programs.archive"],
  exercisesManageGlobal: ["training_programs.exercises.manage_global"],
  exercisesManageCategories: ["training_programs.exercises.manage_categories"],
  exercisesManageEquipment: ["training_programs.exercises.manage_equipment"],
  exercisesManageMuscles: ["training_programs.exercises.manage_muscles"],

  // Programs & Versions
  programsView: ["training_programs.programs.view", "training_programs.view"],
  programsCreate: ["training_programs.programs.create", "training_programs.create"],
  programsUpdate: ["training_programs.programs.update", "training_programs.update"],
  programsPublish: ["training_programs.programs.publish", "training_programs.publish"],
  programsArchive: ["training_programs.programs.archive", "training_programs.archive"],
  versionsManage: ["training_programs.versions.manage", "training_programs.update"],
  goalsManage: ["training_programs.goals.manage"],

  // Assessments
  assessmentsView: ["training_programs.assessments.view"],
  assessmentsCreate: ["training_programs.assessments.create"],
  assessmentsUpdate: ["training_programs.assessments.update"],
  assessmentsSubmit: ["training_programs.assessments.submit"],
  assessmentsApprove: ["training_programs.assessments.approve"],
  assessmentsReject: ["training_programs.assessments.reject"],

  // Assignments & Lifecycle (NO alias to customize — trainer cannot create assignments!)
  assignmentsView: ["training_programs.assignments.view"],
  assignmentsCreate: ["training_programs.assignments.create"],
  assignmentsCustomize: ["training_programs.assignments.customize"],
  assignmentsCancel: ["training_programs.assignments.cancel"],
  assignmentsChangePrimaryTrainer: [
    "training_programs.assignments.change_primary_trainer",
  ],
  assignmentsManageSupportingTrainers: [
    "training_programs.assignments.manage_supporting_trainers",
    "training_programs.assign_trainers",
  ],
  assignmentsPause: ["training_programs.assignments.pause"],
  assignmentsResume: ["training_programs.assignments.resume"],
  assignmentsExtend: ["training_programs.assignments.extend"],
  assignmentsComplete: ["training_programs.assignments.complete"],

  // Workouts & Reviews
  workoutsView: ["training_programs.workouts.view"],
  workoutsLogOwn: ["training_programs.workouts.log_own"],
  workoutsLogAssigned: ["training_programs.workouts.log_assigned_members"],
  workoutsReview: ["training_programs.workouts.review"],
  workoutsCorrect: ["training_programs.workouts.correct"],

  // Progress, Reports, Settings, Audit
  progressViewOwn: ["training_programs.progress.view_own"],
  progressViewAssigned: ["training_programs.progress.view_assigned"],
  reportsView: ["training_programs.reports.view"],
  settingsManage: ["training_programs.settings.manage"],
  auditView: ["training_programs.audit.view"],
} as const;

export async function hasAnyTrainingPermission(
  session: SessionContext,
  orgId: string,
  codes: readonly string[],
  branchId: string | null = null,
): Promise<boolean> {
  if (session.isPlatformAdmin) return true;

  let granted = false;
  for (const code of codes) {
    const decision = await checkUserPermission(session.userId, orgId, code, branchId);
    if (decision.source === "override_deny") return false;
    if (decision.allowed) granted = true;
  }
  return granted;
}

export async function requireAnyTrainingPermission(
  session: SessionContext,
  orgId: string,
  codes: readonly string[],
  branchId: string | null = null,
): Promise<void> {
  const ok = await hasAnyTrainingPermission(session, orgId, codes, branchId);
  if (!ok) {
    throw AppError.forbidden(
      `Missing required training programs permission (${codes.join(" or ")}).`,
    );
  }
}

export async function findTrainerIdForUser(
  orgId: string,
  userId: string,
): Promise<string | null> {
  const trainer = await getPrisma().trainers.findFirst({
    where: {
      organization_id: orgId,
      status: "active",
      employees: { organization_id: orgId, user_id: userId },
    },
    select: { id: true },
  });
  return trainer?.id ?? null;
}

export async function findMemberIdForUser(
  orgId: string,
  userId: string,
): Promise<string | null> {
  const member = await getPrisma().members.findFirst({
    where: {
      organization_id: orgId,
      user_id: userId,
      deleted_at: null,
    },
    select: { id: true },
  });
  return member?.id ?? null;
}

export interface TrainingDataScope {
  /** `null` = org-wide access across all branches */
  branchIds: string[] | null;
  /** When set, user is restricted to programs where they are an active assigned trainer */
  trainerIdOnly: string | null;
  /** When set, user is restricted to their own member records */
  memberIdOnly: string | null;
}

/**
 * Resolves organization / branch / assigned-trainer / own-member read scope.
 * Never trusts client-supplied scope; strictly derives from DB RBAC + relationships.
 */
export async function resolveTrainingReadScope(
  session: SessionContext,
  orgId: string,
  permCodes: readonly string[],
  requestedBranchId?: string | null,
): Promise<TrainingDataScope> {
  if (session.isPlatformAdmin) {
    return {
      branchIds: requestedBranchId ? [requestedBranchId] : null,
      trainerIdOnly: null,
      memberIdOnly: null,
    };
  }

  const hasOrgPerm = await hasAnyTrainingPermission(session, orgId, permCodes, null);
  if (hasOrgPerm) {
    // Check if caller is strictly a trainer/member (no branch/org management override)
    const isManager =
      (await hasAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.assignmentsCreate, null)) ||
      (await hasAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.reportsView, null)) ||
      (await hasAnyTrainingPermission(session, orgId, TRAINING_PERM_GROUPS.auditView, null));

    if (isManager) {
      return {
        branchIds: requestedBranchId ? [requestedBranchId] : null,
        trainerIdOnly: null,
        memberIdOnly: null,
      };
    }

    const trainerId = await findTrainerIdForUser(orgId, session.userId);
    if (trainerId) {
      return {
        branchIds: requestedBranchId ? [requestedBranchId] : null,
        trainerIdOnly: trainerId,
        memberIdOnly: null,
      };
    }

    const memberId = await findMemberIdForUser(orgId, session.userId);
    if (memberId) {
      return {
        branchIds: null,
        trainerIdOnly: null,
        memberIdOnly: memberId,
      };
    }

    return {
      branchIds: requestedBranchId ? [requestedBranchId] : null,
      trainerIdOnly: null,
      memberIdOnly: null,
    };
  }

  if (requestedBranchId) {
    const ok = await hasAnyTrainingPermission(session, orgId, permCodes, requestedBranchId);
    if (!ok) {
      throw AppError.forbidden("You do not have permission to access training records in this branch.");
    }
    return { branchIds: [requestedBranchId], trainerIdOnly: null, memberIdOnly: null };
  }

  const branches = await getPrisma().branches.findMany({
    where: { organization_id: orgId, status: "active" },
    select: { id: true },
  });
  const allowedBranches: string[] = [];
  for (const b of branches) {
    if (await hasAnyTrainingPermission(session, orgId, permCodes, b.id)) {
      allowedBranches.push(b.id);
    }
  }
  if (allowedBranches.length > 0) {
    return { branchIds: allowedBranches, trainerIdOnly: null, memberIdOnly: null };
  }

  const trainerId = await findTrainerIdForUser(orgId, session.userId);
  if (trainerId) {
    return { branchIds: null, trainerIdOnly: trainerId, memberIdOnly: null };
  }

  const memberId = await findMemberIdForUser(orgId, session.userId);
  if (memberId) {
    return { branchIds: null, trainerIdOnly: null, memberIdOnly: memberId };
  }

  throw AppError.forbidden("Missing permission to access training records.");
}

export async function isTrainerAssignedToProgram(
  orgId: string,
  memberProgramId: string,
  trainerId: string,
): Promise<boolean> {
  const row = await getPrisma().member_program_trainers.findFirst({
    where: {
      organization_id: orgId,
      member_program_id: memberProgramId,
      trainer_id: trainerId,
      is_active: true,
    },
    select: { id: true },
  });
  return Boolean(row);
}
