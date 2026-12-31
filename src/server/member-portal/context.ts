import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { checkUserPermission, requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import type { SessionContext } from "@/server/auth/types";

export interface ActiveMemberContext {
  session: SessionContext;
  organizationId: string;
  member: {
    id: string;
    memberNumber: string;
    firstName: string;
    lastName: string;
    fullName: string;
    email: string | null;
    primaryPhone: string | null;
    status: string;
    profileImagePath: string | null;
    registrationBranchId: string | null;
    preferredBranchId: string | null;
    joinedAt: Date;
  };
}

/**
 * Resolves the authenticated user's own member record strictly server-side
 * via `members.user_id = session.userId`. Never accepts client-supplied memberId.
 */
export async function requireActiveMemberSession(
  preferredOrgId?: string | null,
  requiredPermission: string = "member_portal.view",
): Promise<ActiveMemberContext> {
  const session = await requireActiveSession();
  const orgId = resolveActiveOrgId(session, preferredOrgId ?? undefined);

  if (!session.isPlatformAdmin) {
    const decision = await checkUserPermission(session.userId, orgId, requiredPermission, null);
    if (!decision.allowed) {
      throw AppError.forbidden("You do not have permission to access the Member Portal.");
    }
  }

  const row = await getPrisma().members.findFirst({
    where: {
      organization_id: orgId,
      user_id: session.userId,
      deleted_at: null,
    },
    select: {
      id: true,
      member_number: true,
      first_name: true,
      last_name: true,
      email: true,
      primary_phone: true,
      status: true,
      profile_image_path: true,
      registration_branch_id: true,
      preferred_branch_id: true,
      joined_at: true,
    },
  });

  if (!row) {
    throw AppError.forbidden(
      "No active gym member profile is linked to this account. Please contact reception.",
    );
  }

  return {
    session,
    organizationId: orgId,
    member: {
      id: row.id,
      memberNumber: row.member_number,
      firstName: row.first_name,
      lastName: row.last_name,
      fullName: `${row.first_name} ${row.last_name}`.trim(),
      email: row.email,
      primaryPhone: row.primary_phone,
      status: row.status,
      profileImagePath: row.profile_image_path,
      registrationBranchId: row.registration_branch_id,
      preferredBranchId: row.preferred_branch_id,
      joinedAt: row.joined_at ?? new Date(),
    },
  };
}
