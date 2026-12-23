/**
 * Pure 10-step centralized Membership Access Eligibility Evaluator.
 * Zero DB/UI dependencies; shared by QR scan and manual search entry paths.
 */

export type DenialReasonCode =
  | "branch_inactive"
  | "invalid_credential"
  | "credential_revoked"
  | "member_not_found"
  | "member_blocked"
  | "member_suspended"
  | "member_archived"
  | "member_inactive"
  | "member_pending"
  | "no_subscription"
  | "payment_incomplete"
  | "subscription_not_started"
  | "subscription_expired"
  | "subscription_frozen"
  | "subscription_suspended"
  | "subscription_cancelled"
  | "branch_not_allowed"
  | "daily_visit_limit_reached";

export interface AccessEvaluationInput {
  branchActive: boolean;
  branchId: string;
  branchToday: string; // YYYY-MM-DD in branch timezone
  entryMethod: "qr" | "manual_search";
  credentialFound?: boolean;
  credentialStatus?: "active" | "revoked" | null;
  member: {
    status: string;
    registrationBranchId: string | null;
  } | null;
  subscription: {
    status: string;
    paymentStatus: string;
    startDate: string;
    endDate: string;
    branchId: string;
    branchAvailabilityMode: "all_branches" | "selected_branches" | "home_branch_only";
    allowedAccessBranchIds: string[];
    dailyVisitLimit: number; // 0 = unlimited
    materializedBranchAccess?: {
      accessType: "allowed" | "denied";
      validFrom: string;
      validUntilExclusive: string;
    } | null;
  } | null;
  orgMultiBranchMode: "all_branches" | "home_branch_only" | "selected_branches";
  todayVisitsCount: number;
}

export interface AccessEvaluationResult {
  allowed: boolean;
  denialReasonCode: DenialReasonCode | null;
  denialReasonMessage: string | null;
}

function deny(code: DenialReasonCode, message: string): AccessEvaluationResult {
  return { allowed: false, denialReasonCode: code, denialReasonMessage: message };
}

export function evaluateMembershipAccess(input: AccessEvaluationInput): AccessEvaluationResult {
  // 1. Valid active branch
  if (!input.branchActive) {
    return deny("branch_inactive", "This branch is currently inactive.");
  }

  // 2. Credential verification for QR scans
  if (input.entryMethod === "qr") {
    if (!input.credentialFound) {
      return deny("invalid_credential", "Invalid or unrecognized QR credential.");
    }
    if (input.credentialStatus !== "active") {
      return deny("credential_revoked", "This QR credential has been revoked.");
    }
  }

  // 3. Member status check
  if (!input.member) {
    return deny("member_not_found", "Member record not found.");
  }
  if (input.member.status !== "active") {
    switch (input.member.status) {
      case "blocked":
        return deny("member_blocked", "Member account is blocked.");
      case "suspended":
        return deny("member_suspended", "Member account is suspended.");
      case "archived":
        return deny("member_archived", "Member account is archived.");
      case "inactive":
        return deny("member_inactive", "Member account is inactive.");
      default:
        return deny("member_pending", "Member account is pending verification.");
    }
  }

  // 4. Subscription existence
  const sub = input.subscription;
  if (!sub) {
    return deny("no_subscription", "No subscription found for this member.");
  }

  // 5. Payment completion gate
  if (sub.paymentStatus !== "completed") {
    return deny("payment_incomplete", "Subscription payment is not completed.");
  }

  // 6. Status-specific checks
  if (sub.status === "cancelled") {
    return deny("subscription_cancelled", "Subscription has been cancelled.");
  }
  if (sub.status === "suspended") {
    return deny("subscription_suspended", "Subscription is currently suspended.");
  }
  if (sub.status === "frozen") {
    return deny("subscription_frozen", "Subscription is currently frozen.");
  }

  // 7. Start date check
  if (input.branchToday < sub.startDate || sub.status === "scheduled") {
    return deny("subscription_not_started", `Subscription does not start until ${sub.startDate}.`);
  }

  // 8. Expiration check
  if (input.branchToday > sub.endDate || sub.status === "expired") {
    return deny("subscription_expired", `Subscription expired on ${sub.endDate}.`);
  }

  // 9. Branch access policy (prefer materialized subscription_branch_access when present)
  if (sub.materializedBranchAccess) {
    if (
      sub.materializedBranchAccess.accessType !== "allowed" ||
      input.branchToday < sub.materializedBranchAccess.validFrom ||
      input.branchToday >= sub.materializedBranchAccess.validUntilExclusive
    ) {
      return deny("branch_not_allowed", "Subscription branch access policy denies entry at this branch.");
    }
  } else {
    const homeBranchId = input.member.registrationBranchId ?? sub.branchId;
    if (input.orgMultiBranchMode === "home_branch_only" && input.branchId !== homeBranchId) {
      return deny("branch_not_allowed", "Organization policy restricts access to the member's home branch.");
    }
    if (sub.branchAvailabilityMode === "home_branch_only" && input.branchId !== homeBranchId) {
      return deny("branch_not_allowed", "This plan permits access only at the home branch.");
    }
    if (
      sub.branchAvailabilityMode === "selected_branches" &&
      !sub.allowedAccessBranchIds.includes(input.branchId)
    ) {
      return deny("branch_not_allowed", "This plan does not grant access to this branch.");
    }
  }

  // 10. Daily visit limit entitlement check
  if (sub.dailyVisitLimit > 0 && input.todayVisitsCount >= sub.dailyVisitLimit) {
    return deny(
      "daily_visit_limit_reached",
      `Daily visit limit (${sub.dailyVisitLimit}) has already been reached today.`,
    );
  }

  return { allowed: true, denialReasonCode: null, denialReasonMessage: null };
}
