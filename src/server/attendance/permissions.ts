import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { checkUserPermission } from "@/server/auth/authorization";
import type { SessionContext } from "@/server/auth/types";

/**
 * Dual-catalog permission groups bridging existing active permissions
 * and newly seeded suggested permissions (zero deprecation).
 */
export const ATTENDANCE_PERM_GROUPS = {
  view: ["attendance.view", "attendance.view_all_branches", "attendance.view_own_branch"],
  viewAllBranches: ["attendance.view_all_branches", "attendance.view"],
  scanQr: ["attendance.scan_qr", "membership_access.validate"],
  checkIn: ["attendance.checkin", "attendance.check_in"],
  checkOut: ["attendance.checkout", "attendance.check_out"],
  manualCheckIn: ["attendance.manual_checkin", "attendance.check_in"],
  manualCheckOut: ["attendance.manual_checkout", "attendance.check_out"],
  edit: ["attendance.edit", "attendance.correct"],
  cancel: ["attendance.cancel"],
  export: ["attendance.export"],
  reports: ["attendance.view_reports", "attendance.reports"],
  manageSettings: ["attendance.manage_settings", "settings.manage"],
  manageDevices: ["attendance.manage_devices", "membership_access.manage_devices"],
  viewScanAttempts: ["attendance.view_scan_attempts", "membership_access.view_logs"],
  overrideAccess: ["membership_access.override"],
  qrView: ["qr_credentials.view", "membership_access.credentials.manage"],
  qrGenerate: ["qr_credentials.generate", "membership_access.credentials.manage"],
  qrRevoke: ["qr_credentials.revoke", "membership_access.credentials.manage"],
  qrRegenerate: ["qr_credentials.regenerate", "membership_access.credentials.manage"],
  branchQrView: ["branch_qr.view"],
  branchQrGenerate: ["branch_qr.generate"],
  branchQrRegenerate: ["branch_qr.regenerate"],
  branchCheckinSettingsView: ["branch_checkin_settings.view", "attendance.manage_settings"],
  branchCheckinSettingsUpdate: ["branch_checkin_settings.update", "attendance.manage_settings"],
  selfCheckinView: ["attendance.self_check_in.view", "attendance.view_scan_attempts"],
  selfCheckinReview: ["attendance.self_check_in.review"],
  selfCheckinAudit: ["attendance.self_check_in.audit", "attendance.view_scan_attempts"],
} as const;

export async function hasAnyAttendancePermission(
  session: SessionContext,
  orgId: string,
  codes: readonly string[],
  branchId: string | null = null,
): Promise<boolean> {
  if (session.isPlatformAdmin) return true;

  // Explicit DENY check across candidate codes ensures a deny override on the canonical
  // action cannot be bypassed via another alias.
  let granted = false;
  for (const code of codes) {
    const decision = await checkUserPermission(session.userId, orgId, code, branchId);
    if (decision.source === "override_deny") return false;
    if (decision.allowed) granted = true;
  }
  return granted;
}

export async function requireAnyAttendancePermission(
  session: SessionContext,
  orgId: string,
  codes: readonly string[],
  branchId: string | null = null,
): Promise<void> {
  const ok = await hasAnyAttendancePermission(session, orgId, codes, branchId);
  if (!ok) {
    throw AppError.forbidden(`Missing required permission (${codes.join(" or ")}).`);
  }
}

/**
 * Resolves effective branch scope for viewing attendance / scan attempts.
 * Returns `null` for org-wide access, or an explicit list of allowed branch IDs.
 */
export async function resolveAttendanceBranchFilter(
  session: SessionContext,
  orgId: string,
  requestedBranchId: string | null | undefined,
  orgWideCodes: readonly string[] = ATTENDANCE_PERM_GROUPS.viewAllBranches,
  branchCodes: readonly string[] = ATTENDANCE_PERM_GROUPS.view,
): Promise<string[] | null> {
  if (session.isPlatformAdmin) {
    return requestedBranchId ? [requestedBranchId] : null;
  }

  // If user requested a specific branch, verify access to that exact branch.
  if (requestedBranchId) {
    const allowed = await hasAnyAttendancePermission(session, orgId, branchCodes, requestedBranchId);
    if (!allowed) {
      throw AppError.forbidden("You do not have permission to access this branch.");
    }
    return [requestedBranchId];
  }

  // Otherwise check org-wide access.
  const hasOrgWide = await hasAnyAttendancePermission(session, orgId, orgWideCodes, null);
  if (hasOrgWide) return null;

  // Fall back to explicit active branches in this organization where user has permission.
  const orgBranches = await getPrisma().branches.findMany({
    where: { organization_id: orgId, status: "active" },
    select: { id: true },
  });
  const branchIds: string[] = [];
  for (const b of orgBranches) {
    const allowed = await hasAnyAttendancePermission(session, orgId, branchCodes, b.id);
    if (allowed) branchIds.push(b.id);
  }
  if (branchIds.length === 0) {
    throw AppError.forbidden("You do not have permission to view attendance in any branch.");
  }
  return branchIds;
}
