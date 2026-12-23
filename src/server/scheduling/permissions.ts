import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { checkUserPermission } from "@/server/auth/authorization";
import type { SessionContext } from "@/server/auth/types";

/**
 * Dual-catalog permission groups bridging the 6 existing seeded `class_scheduling.*`
 * permissions and the 28 new fine-grained permissions (zero deprecation, explicit deny
 * on ANY alias blocks access).
 */
export const SCHEDULING_PERM_GROUPS = {
  view: ["class_scheduling.view"],
  viewDetails: ["class_scheduling.view_details", "class_scheduling.view"],
  viewAllBranches: ["class_scheduling.view_all_branches"],
  export: ["class_scheduling.export"],

  createSeries: ["class_scheduling.create_series", "class_scheduling.create"],
  viewSeries: ["class_scheduling.view_series", "class_scheduling.view"],
  updateSeries: ["class_scheduling.update_series", "class_scheduling.update"],
  deactivateSeries: ["class_scheduling.deactivate_series", "class_scheduling.update"],
  resumeSeries: ["class_scheduling.resume_series", "class_scheduling.update"],
  cancelSeries: ["class_scheduling.cancel_series", "class_scheduling.cancel"],

  createSession: ["class_scheduling.create_session", "class_scheduling.create"],
  updateSession: ["class_scheduling.update_session", "class_scheduling.update"],
  deleteSession: ["class_scheduling.delete_session"],
  cancelSession: ["class_scheduling.cancel_session", "class_scheduling.cancel"],
  rescheduleSession: ["class_scheduling.reschedule_session", "class_scheduling.manage_sessions"],
  completeSession: ["class_scheduling.complete_session", "class_scheduling.manage_sessions"],
  publish: ["class_scheduling.publish"],

  createRecurring: ["class_scheduling.create_recurring", "class_scheduling.create"],
  updateRecurrence: ["class_scheduling.update_recurrence", "class_scheduling.update"],
  generateSessions: ["class_scheduling.generate_sessions", "class_scheduling.create"],
  manageExceptions: ["class_scheduling.manage_exceptions", "class_scheduling.manage_sessions"],

  assignTrainer: ["class_scheduling.assign_trainer", "class_scheduling.manage_sessions"],
  assignFacility: ["class_scheduling.assign_facility", "class_scheduling.manage_sessions"],
  manageCapacity: ["class_scheduling.manage_capacity", "class_scheduling.update"],

  viewConflicts: ["class_scheduling.view_conflicts"],
  resolveConflicts: ["class_scheduling.resolve_conflicts"],
  overrideWarnings: ["class_scheduling.override_warnings"],

  viewAudit: ["class_scheduling.view_audit"],
  manageSettings: ["class_scheduling.manage_settings"],
  approveChanges: ["class_scheduling.approve_changes"],
} as const;

export async function hasAnySchedulingPermission(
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

export async function requireAnySchedulingPermission(
  session: SessionContext,
  orgId: string,
  codes: readonly string[],
  branchId: string | null = null,
): Promise<void> {
  const ok = await hasAnySchedulingPermission(session, orgId, codes, branchId);
  if (!ok) {
    throw AppError.forbidden(`Missing required scheduling permission (${codes.join(" or ")}).`);
  }
}

export interface SchedulingScope {
  /** `null` = unrestricted org-wide; otherwise list of allowed branch IDs. */
  branchIds: string[] | null;
  /** Non-null when user only has trainer own-data visibility. */
  trainerIdOnly: string | null;
}

export async function findTrainerIdForUser(orgId: string, userId: string): Promise<string | null> {
  const prisma = getPrisma();
  const trainer = await prisma.trainers.findFirst({
    where: {
      organization_id: orgId,
      employees: { user_id: userId, organization_id: orgId },
    },
    select: { id: true },
  });
  return trainer?.id ?? null;
}

/**
 * Resolves organization / branch / trainer-own-data scope for schedule read operations.
 */
export async function resolveSchedulingReadScope(
  session: SessionContext,
  orgId: string,
  requestedBranchId?: string | null,
): Promise<SchedulingScope> {
  if (session.isPlatformAdmin) {
    return {
      branchIds: requestedBranchId ? [requestedBranchId] : null,
      trainerIdOnly: null,
    };
  }

  const hasOrgView =
    (await hasAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.viewAllBranches, null)) ||
    (await hasAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.view, null));

  if (requestedBranchId) {
    if (hasOrgView) {
      return { branchIds: [requestedBranchId], trainerIdOnly: null };
    }
    const allowedOnBranch = await hasAnySchedulingPermission(
      session,
      orgId,
      SCHEDULING_PERM_GROUPS.view,
      requestedBranchId,
    );
    if (allowedOnBranch) {
      return { branchIds: [requestedBranchId], trainerIdOnly: null };
    }
    throw AppError.forbidden("You do not have permission to view schedules for this branch.");
  }

  if (hasOrgView) {
    return { branchIds: null, trainerIdOnly: null };
  }

  const orgBranches = await getPrisma().branches.findMany({
    where: { organization_id: orgId, status: "active" },
    select: { id: true },
  });
  const allowedBranchIds: string[] = [];
  for (const b of orgBranches) {
    if (await hasAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.view, b.id)) {
      allowedBranchIds.push(b.id);
    }
  }

  if (allowedBranchIds.length > 0) {
    return { branchIds: allowedBranchIds, trainerIdOnly: null };
  }

  const trainerId = await findTrainerIdForUser(orgId, session.userId);
  if (trainerId) {
    return { branchIds: null, trainerIdOnly: trainerId };
  }

  throw AppError.forbidden("You do not have permission to view class schedules.");
}
