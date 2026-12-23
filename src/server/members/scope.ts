import { AppError, ErrorCodes } from "@/lib/errors";
import { checkUserPermission, requireActiveSession } from "@/server/auth/authorization";
import { getPrisma } from "@/server/db/client";
import type { Prisma } from "@/server/db/generated/prisma/client";

type SessionContext = Awaited<ReturnType<typeof requireActiveSession>>;

export interface MemberBranchScope {
  mode: "all" | "branches";
  branchIds: string[];
}

export async function resolveMemberBranchScope(
  session: SessionContext,
  orgId: string,
  requestedBranchId?: string | null,
): Promise<MemberBranchScope> {
  if (session.isPlatformSuperAdmin || session.isPlatformAdmin) {
    return requestedBranchId
      ? { mode: "branches", branchIds: [requestedBranchId] }
      : { mode: "all", branchIds: [] };
  }

  const [hasViewAll, hasOrgView] = await Promise.all([
    checkUserPermission(session.userId, orgId, "members.view_all", null).then((r) => r.allowed),
    checkUserPermission(session.userId, orgId, "members.view", null).then((r) => r.allowed),
  ]);

  if (hasViewAll || hasOrgView) {
    return requestedBranchId
      ? { mode: "branches", branchIds: [requestedBranchId] }
      : { mode: "all", branchIds: [] };
  }

  const db = getPrisma();
  const employee = await db.employees.findFirst({
    where: { organization_id: orgId, user_id: session.userId, status: "active" },
    select: {
      id: true,
      primary_branch_id: true,
      employee_branch_assignments: {
        where: { status: "active" },
        select: { branch_id: true },
      },
    },
  });

  const assignedSet = new Set<string>();
  if (employee?.primary_branch_id) assignedSet.add(employee.primary_branch_id);
  for (const a of employee?.employee_branch_assignments ?? []) {
    assignedSet.add(a.branch_id);
  }

  const allowedBranches: string[] = [];
  for (const branchId of assignedSet) {
    const canView = (
      await checkUserPermission(session.userId, orgId, "members.view", branchId)
    ).allowed;
    if (canView) allowedBranches.push(branchId);
  }

  if (allowedBranches.length === 0) {
    throw new AppError(
      ErrorCodes.FORBIDDEN,
      "You do not have permission to view members in any branch.",
    );
  }

  if (requestedBranchId) {
    if (!allowedBranches.includes(requestedBranchId)) {
      throw new AppError(
        ErrorCodes.FORBIDDEN,
        "You do not have permission to access members in the requested branch.",
      );
    }
    return { mode: "branches", branchIds: [requestedBranchId] };
  }

  return { mode: "branches", branchIds: allowedBranches };
}

export function buildMemberScopeWhere(
  orgId: string,
  scope: MemberBranchScope,
): Prisma.membersWhereInput {
  if (scope.mode === "all") {
    return { organization_id: orgId };
  }
  return {
    organization_id: orgId,
    OR: [
      { registration_branch_id: { in: scope.branchIds } },
      { preferred_branch_id: { in: scope.branchIds } },
      {
        membership_subscriptions: {
          some: { organization_id: orgId, branch_id: { in: scope.branchIds } },
        },
      },
      {
        attendance_records: {
          some: { organization_id: orgId, branch_id: { in: scope.branchIds } },
        },
      },
    ],
  };
}

export async function assertCanAccessMember(
  session: SessionContext,
  orgId: string,
  memberId: string,
): Promise<MemberBranchScope> {
  const scope = await resolveMemberBranchScope(session, orgId, null);
  const db = getPrisma();
  const exists = await db.members.findFirst({
    where: { id: memberId, ...buildMemberScopeWhere(orgId, scope) },
    select: { id: true },
  });
  if (!exists) {
    throw new AppError(ErrorCodes.NOT_FOUND, "Member not found.");
  }
  return scope;
}

export async function hasAnyOrgPermission(
  session: SessionContext,
  orgId: string,
  permissionCode: string,
): Promise<boolean> {
  if (session.isPlatformSuperAdmin || session.isPlatformAdmin) return true;
  if (
    (await checkUserPermission(session.userId, orgId, permissionCode, null))
      .allowed
  ) {
    return true;
  }
  const db = getPrisma();
  const emp = await db.employees.findFirst({
    where: { organization_id: orgId, user_id: session.userId, status: "active" },
    select: {
      primary_branch_id: true,
      employee_branch_assignments: {
        where: { status: "active" },
        select: { branch_id: true },
      },
    },
  });
  const branches = new Set<string>();
  if (emp?.primary_branch_id) branches.add(emp.primary_branch_id);
  for (const a of emp?.employee_branch_assignments ?? []) {
    branches.add(a.branch_id);
  }
  for (const bid of branches) {
    if (
      (await checkUserPermission(session.userId, orgId, permissionCode, bid))
        .allowed
    ) {
      return true;
    }
  }
  return false;
}
