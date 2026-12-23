import { AppError, ErrorCodes } from "@/lib/errors";

export const MEMBER_STATUSES = [
  "pending",
  "active",
  "inactive",
  "blocked",
  "suspended",
  "archived",
] as const;

export type MemberStatus = (typeof MEMBER_STATUSES)[number];

export interface StatusTransitionRule {
  from: MemberStatus;
  to: MemberStatus;
  permission:
    | "members.activate"
    | "members.deactivate"
    | "members.suspend"
    | "members.reactivate"
    | "members.block"
    | "members.archive";
  fallbackPermission?: "members.suspend" | "members.update" | "members.block";
  requiresReason: boolean;
  label: string;
}

export const MEMBER_STATUS_TRANSITIONS: readonly StatusTransitionRule[] = [
  // From pending
  { from: "pending", to: "active", permission: "members.activate", fallbackPermission: "members.update", requiresReason: false, label: "Activate" },
  { from: "pending", to: "inactive", permission: "members.deactivate", fallbackPermission: "members.suspend", requiresReason: false, label: "Deactivate" },
  { from: "pending", to: "archived", permission: "members.archive", requiresReason: true, label: "Archive" },
  // From active
  { from: "active", to: "inactive", permission: "members.deactivate", fallbackPermission: "members.suspend", requiresReason: false, label: "Deactivate" },
  { from: "active", to: "suspended", permission: "members.suspend", requiresReason: true, label: "Suspend" },
  { from: "active", to: "blocked", permission: "members.block", requiresReason: true, label: "Block" },
  { from: "active", to: "archived", permission: "members.archive", requiresReason: true, label: "Archive" },
  // From inactive
  { from: "inactive", to: "active", permission: "members.reactivate", fallbackPermission: "members.suspend", requiresReason: false, label: "Reactivate" },
  { from: "inactive", to: "suspended", permission: "members.suspend", requiresReason: true, label: "Suspend" },
  { from: "inactive", to: "archived", permission: "members.archive", requiresReason: true, label: "Archive" },
  // From suspended
  { from: "suspended", to: "active", permission: "members.reactivate", fallbackPermission: "members.suspend", requiresReason: true, label: "Reactivate" },
  { from: "suspended", to: "inactive", permission: "members.deactivate", fallbackPermission: "members.suspend", requiresReason: false, label: "Deactivate" },
  { from: "suspended", to: "blocked", permission: "members.block", requiresReason: true, label: "Block" },
  { from: "suspended", to: "archived", permission: "members.archive", requiresReason: true, label: "Archive" },
  // From blocked
  { from: "blocked", to: "active", permission: "members.reactivate", fallbackPermission: "members.block", requiresReason: true, label: "Unblock & Reactivate" },
  { from: "blocked", to: "suspended", permission: "members.suspend", requiresReason: true, label: "Suspend" },
  { from: "blocked", to: "archived", permission: "members.archive", requiresReason: true, label: "Archive" },
  // From archived (restoration)
  { from: "archived", to: "active", permission: "members.archive", requiresReason: true, label: "Restore" },
];

export function getTransitionRule(
  from: MemberStatus,
  to: MemberStatus,
): StatusTransitionRule | null {
  return (
    MEMBER_STATUS_TRANSITIONS.find((r) => r.from === from && r.to === to) ??
    null
  );
}

export function getAllowedTransitions(
  from: MemberStatus,
): StatusTransitionRule[] {
  return MEMBER_STATUS_TRANSITIONS.filter((r) => r.from === from);
}

export function assertValidStatusTransition(
  from: MemberStatus,
  to: MemberStatus,
  reason: string | null | undefined,
): StatusTransitionRule {
  if (from === to) {
    throw new AppError(
      ErrorCodes.VALIDATION,
      `Member is already in "${to}" status.`,
    );
  }
  const rule = getTransitionRule(from, to);
  if (!rule) {
    throw new AppError(
      ErrorCodes.CONFLICT,
      `Cannot transition member status from "${from}" to "${to}".`,
    );
  }
  if (rule.requiresReason && (!reason || reason.trim().length < 3)) {
    throw new AppError(
      ErrorCodes.VALIDATION,
      `A reason (at least 3 characters) is required when changing status to "${to}".`,
      { fieldErrors: { reason: ["Reason must be at least 3 characters."] } },
    );
  }
  return rule;
}

export function isMemberArchived(status: string): boolean {
  return status === "archived";
}
