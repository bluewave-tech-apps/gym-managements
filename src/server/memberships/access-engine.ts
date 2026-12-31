/**
 * Pure centralized Membership Access Eligibility Evaluator.
 * Zero DB/UI dependencies; shared by QR scan (static & dynamic), manual search,
 * and manual check-in entry paths.
 *
 * Backward compatible with existing tests (`allowed`, `denialReasonCode`, `denialReasonMessage`)
 * while also emitting structured `decision`, `canonicalCode`, and localized EN/AR messages.
 */
import {
  type AccessDecision,
  type CanonicalDenialCode,
  DENIAL_REASON_CATALOG,
  type LegacyDenialCode,
} from "@/features/attendance/denial-reasons";

export type DenialReasonCode = LegacyDenialCode;

export interface AccessPolicyFlags {
  attendanceEnabled: boolean;
  qrCheckinEnabled: boolean;
  allowStaticQr: boolean;
  allowDynamicQr: boolean;
  requireActiveSubscription: boolean;
  blockFrozenSubscriptions: boolean;
  blockExpiredSubscriptions: boolean;
  duplicateEntryPolicy: "block_open_session" | "warn" | "allow";
  duplicateWindowMinutes: number;
  allowMultipleOpenSessions: boolean;
}

export interface AccessEvaluationInput {
  branchActive: boolean;
  branchId: string;
  branchToday: string; // YYYY-MM-DD in branch timezone
  entryMethod: "qr" | "manual_search";
  credentialMode?: "static" | "dynamic" | "unknown";
  credentialFound?: boolean;
  credentialStatus?: "active" | "revoked" | null;
  credentialExpired?: boolean;
  credentialReplayed?: boolean;
  credentialBadFormat?: boolean;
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
    allowedHoursStart?: string | null; // "HH:MM" in branch local time
    allowedHoursEnd?: string | null;   // "HH:MM" in branch local time
    materializedBranchAccess?: {
      accessType: "allowed" | "denied";
      validFrom: string;
      validUntilExclusive: string;
    } | null;
  } | null;
  orgMultiBranchMode: "all_branches" | "home_branch_only" | "selected_branches";
  todayVisitsCount: number;
  branchLocalTimeHHMM?: string | null; // e.g. "14:30"
  hasOpenSession?: boolean;
  lastCheckInAt?: Date | null;
  now?: Date;
  policy?: Partial<AccessPolicyFlags>;
}

export interface AccessEvaluationResult {
  allowed: boolean;
  decision: AccessDecision;
  canonicalCode: CanonicalDenialCode | null;
  denialReasonCode: DenialReasonCode | null;
  denialReasonMessage: string | null;
  denialReasonMessageAr: string | null;
}

function deny(
  canonicalCode: CanonicalDenialCode,
  overrideMessageEn?: string,
  overrideDecision: AccessDecision = "DENIED",
): AccessEvaluationResult {
  const meta = DENIAL_REASON_CATALOG[canonicalCode];
  return {
    allowed: false,
    decision: overrideDecision,
    canonicalCode,
    denialReasonCode: meta.legacyCode,
    denialReasonMessage: overrideMessageEn ?? meta.messageEn,
    denialReasonMessageAr: meta.messageAr,
  };
}

function isOutsideAllowedHours(
  currentHHMM: string,
  startHHMM: string,
  endHHMM: string,
): boolean {
  if (startHHMM <= endHHMM) {
    return currentHHMM < startHHMM || currentHHMM > endHHMM;
  }
  // Overnight window (e.g., 20:00 -> 04:00)
  return currentHHMM < startHHMM && currentHHMM > endHHMM;
}

export function evaluateMembershipAccess(input: AccessEvaluationInput): AccessEvaluationResult {
  const policy: AccessPolicyFlags = {
    attendanceEnabled: input.policy?.attendanceEnabled ?? true,
    qrCheckinEnabled: input.policy?.qrCheckinEnabled ?? true,
    allowStaticQr: input.policy?.allowStaticQr ?? true,
    allowDynamicQr: input.policy?.allowDynamicQr ?? true,
    requireActiveSubscription: input.policy?.requireActiveSubscription ?? true,
    blockFrozenSubscriptions: input.policy?.blockFrozenSubscriptions ?? true,
    blockExpiredSubscriptions: input.policy?.blockExpiredSubscriptions ?? true,
    duplicateEntryPolicy: input.policy?.duplicateEntryPolicy ?? "block_open_session",
    duplicateWindowMinutes: input.policy?.duplicateWindowMinutes ?? 5,
    allowMultipleOpenSessions: input.policy?.allowMultipleOpenSessions ?? false,
  };

  // 0. Global attendance & QR policy gates
  if (!policy.attendanceEnabled) {
    return deny("ATTENDANCE_DISABLED");
  }
  if (input.entryMethod === "qr" && !policy.qrCheckinEnabled) {
    return deny("QR_CHECKIN_DISABLED");
  }

  // 1. Valid active branch
  if (!input.branchActive) {
    return deny("BRANCH_INACTIVE");
  }

  // 2. Credential verification for QR scans
  if (input.entryMethod === "qr") {
    if (input.credentialBadFormat) {
      return deny("INVALID_QR");
    }
    if (input.credentialMode === "static" && !policy.allowStaticQr) {
      return deny("STATIC_QR_DISABLED");
    }
    if (input.credentialMode === "dynamic" && !policy.allowDynamicQr) {
      return deny("DYNAMIC_QR_DISABLED");
    }
    if (!input.credentialFound) {
      return deny("INVALID_QR");
    }
    if (input.credentialStatus !== "active") {
      return deny("REVOKED_CREDENTIAL");
    }
    if (input.credentialExpired) {
      return deny("EXPIRED_CREDENTIAL");
    }
    if (input.credentialReplayed) {
      return deny("REPLAYED_CREDENTIAL");
    }
  }

  // 3. Member status check
  if (!input.member) {
    return deny("MEMBER_NOT_FOUND");
  }
  if (input.member.status !== "active") {
    switch (input.member.status) {
      case "blocked":
        return deny("BLOCKED_MEMBER");
      case "suspended":
        return deny("SUSPENDED_MEMBER");
      case "archived":
        return deny("ARCHIVED_MEMBER");
      case "inactive":
        return deny("INACTIVE_MEMBER");
      default:
        return deny("PENDING_MEMBER");
    }
  }

  // 4. Subscription existence
  const sub = input.subscription;
  if (!sub) {
    if (policy.requireActiveSubscription) {
      return deny("NO_ACTIVE_SUBSCRIPTION", "No subscription found for this member.");
    }
  } else {
    // 5. Payment completion gate
    if (sub.paymentStatus !== "completed") {
      return deny("PAYMENT_REQUIREMENT_NOT_MET", "Subscription payment is not completed.");
    }

    // 6. Status-specific checks
    if (sub.status === "cancelled") {
      return deny("CANCELLED_SUBSCRIPTION");
    }
    if (sub.status === "suspended") {
      return deny("SUSPENDED_SUBSCRIPTION");
    }
    if (sub.status === "frozen" && policy.blockFrozenSubscriptions) {
      return deny("FROZEN_SUBSCRIPTION");
    }

    // 7. Start date check
    if (input.branchToday < sub.startDate || sub.status === "scheduled") {
      return deny("SUBSCRIPTION_NOT_STARTED", `Subscription does not start until ${sub.startDate}.`);
    }

    // 8. Expiration check
    if ((input.branchToday > sub.endDate || sub.status === "expired") && policy.blockExpiredSubscriptions) {
      return deny("EXPIRED_SUBSCRIPTION", `Subscription expired on ${sub.endDate}.`);
    }

    // 9. Branch access policy (prefer materialized subscription_branch_access when present)
    if (sub.materializedBranchAccess) {
      if (
        sub.materializedBranchAccess.accessType !== "allowed" ||
        input.branchToday < sub.materializedBranchAccess.validFrom ||
        input.branchToday >= sub.materializedBranchAccess.validUntilExclusive
      ) {
        return deny(
          "BRANCH_NOT_ALLOWED",
          "Subscription branch access policy denies entry at this branch.",
        );
      }
    } else {
      const homeBranchId = input.member.registrationBranchId ?? sub.branchId;
      if (input.orgMultiBranchMode === "home_branch_only" && input.branchId !== homeBranchId) {
        return deny(
          "BRANCH_NOT_ALLOWED",
          "Organization policy restricts access to the member's home branch.",
        );
      }
      if (sub.branchAvailabilityMode === "home_branch_only" && input.branchId !== homeBranchId) {
        return deny("BRANCH_NOT_ALLOWED", "This plan permits access only at the home branch.");
      }
      if (
        sub.branchAvailabilityMode === "selected_branches" &&
        !sub.allowedAccessBranchIds.includes(input.branchId)
      ) {
        return deny("BRANCH_NOT_ALLOWED", "This plan does not grant access to this branch.");
      }
    }

    // 10. Allowed access hours check (if plan configures a daily time window)
    if (
      input.branchLocalTimeHHMM &&
      sub.allowedHoursStart &&
      sub.allowedHoursEnd &&
      isOutsideAllowedHours(input.branchLocalTimeHHMM, sub.allowedHoursStart, sub.allowedHoursEnd)
    ) {
      return deny(
        "OUTSIDE_ALLOWED_HOURS",
        `Entry permitted only between ${sub.allowedHoursStart} and ${sub.allowedHoursEnd}.`,
      );
    }

    // 10b. Open session check (always enforced to match DB unique index uq_attendance_open_session)
    if (input.hasOpenSession) {
      return deny(
        "ALREADY_CHECKED_IN",
        DENIAL_REASON_CATALOG.ALREADY_CHECKED_IN.messageEn,
        "ALREADY_CHECKED_IN",
      );
    }

    // 11. Daily visit limit entitlement check
    if (sub.dailyVisitLimit > 0 && input.todayVisitsCount >= sub.dailyVisitLimit) {
      return deny(
        "ENTITLEMENT_EXHAUSTED",
        `Daily visit limit (${sub.dailyVisitLimit}) has already been reached today.`,
      );
    }
  }

  // 11b. Open session check when member has no subscription (requireActiveSubscription: false)
  if (input.hasOpenSession) {
    return deny(
      "ALREADY_CHECKED_IN",
      DENIAL_REASON_CATALOG.ALREADY_CHECKED_IN.messageEn,
      "ALREADY_CHECKED_IN",
    );
  }

  // 12. Duplicate check-in interval check (for closed sessions only; default 5 min)
  if (input.lastCheckInAt && policy.duplicateWindowMinutes > 0 && policy.duplicateEntryPolicy !== "allow") {
    const nowMs = (input.now ?? new Date()).getTime();
    const elapsedMs = nowMs - input.lastCheckInAt.getTime();
    if (elapsedMs >= 0 && elapsedMs < policy.duplicateWindowMinutes * 60_000) {
      return deny(
        "DUPLICATE_CHECKIN",
        `Member already checked in within the last ${policy.duplicateWindowMinutes} minutes.`,
        policy.duplicateEntryPolicy === "warn" ? "MANUAL_REVIEW_REQUIRED" : "DENIED",
      );
    }
  }

  return {
    allowed: true,
    decision: "ALLOWED",
    canonicalCode: null,
    denialReasonCode: null,
    denialReasonMessage: null,
    denialReasonMessageAr: null,
  };
}

export interface AutoCheckoutGuardInput {
  checkInAt: Date;
  now?: Date;
  duplicateWindowMinutes: number;
  duplicateEntryPolicy: AccessPolicyFlags["duplicateEntryPolicy"];
}

/**
 * Prevents accidental immediate check-out on bidirectional auto-mode scans
 * within `duplicateWindowMinutes` of check-in. Explicit check-out mode and
 * dedicated exit gates bypass this guard.
 */
export function evaluateAutoCheckoutGuard(input: AutoCheckoutGuardInput): AccessEvaluationResult {
  if (input.duplicateWindowMinutes > 0 && input.duplicateEntryPolicy !== "allow") {
    const nowMs = (input.now ?? new Date()).getTime();
    const elapsedMs = nowMs - input.checkInAt.getTime();
    const windowMs = input.duplicateWindowMinutes * 60_000;
    if (elapsedMs >= 0 && elapsedMs < windowMs) {
      const minutes = input.duplicateWindowMinutes;
      const remainingSeconds = Math.max(1, Math.ceil((windowMs - elapsedMs) / 1000));
      return {
        allowed: false,
        decision: input.duplicateEntryPolicy === "warn" ? "MANUAL_REVIEW_REQUIRED" : "DENIED",
        canonicalCode: "DUPLICATE_CHECKIN",
        denialReasonCode: DENIAL_REASON_CATALOG.DUPLICATE_CHECKIN.legacyCode,
        denialReasonMessage: `Member checked in less than ${minutes} min ago (wait ${remainingSeconds}s or switch to Check-Out mode to exit immediately).`,
        denialReasonMessageAr: `تم تسجيل دخول العضو منذ أقل من ${minutes} دقيقة (انتظر ${remainingSeconds} ثانية أو بدّل إلى وضع تسجيل الخروج للخروج فورًا).`,
      };
    }
  }
  return {
    allowed: true,
    decision: "ALLOWED",
    canonicalCode: null,
    denialReasonCode: null,
    denialReasonMessage: null,
    denialReasonMessageAr: null,
  };
}
