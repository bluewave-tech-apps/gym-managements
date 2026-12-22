import { hashCanonicalJson } from "@/server/lib/security";

export type ApprovalStatus = "pending" | "in_review" | "approved" | "rejected" | "cancelled";

export interface ApprovalEligibilityInput {
  status: ApprovalStatus;
  requestedBy: string;
  actorUserId: string;
  priorApproverIds: string[];
}

export interface ApprovalEligibilityResult {
  allowed: boolean;
  code?: "INVALID_STATUS" | "SELF_APPROVAL" | "DUPLICATE_APPROVER";
  message?: string;
}

/**
 * Pure maker-checker validation:
 * - Request must be `pending` or `in_review`.
 * - Requester can never approve or reject their own request.
 * - Same user cannot approve multiple levels of the same request.
 */
export function checkApprovalEligibility(
  input: ApprovalEligibilityInput,
): ApprovalEligibilityResult {
  if (input.status !== "pending" && input.status !== "in_review") {
    return {
      allowed: false,
      code: "INVALID_STATUS",
      message: `Cannot act on an approval request with status '${input.status}'.`,
    };
  }
  if (input.actorUserId === input.requestedBy) {
    return {
      allowed: false,
      code: "SELF_APPROVAL",
      message: "Self-approval or self-rejection is strictly forbidden.",
    };
  }
  if (input.priorApproverIds.includes(input.actorUserId)) {
    return {
      allowed: false,
      code: "DUPLICATE_APPROVER",
      message: "You have already recorded an approval decision for this request.",
    };
  }
  return { allowed: true };
}

/**
 * Compute next approval state for single- or multi-level workflows.
 */
export function computeNextApprovalState(
  decision: "approve" | "reject",
  currentLevel: number,
  requiredLevels: number,
): { status: ApprovalStatus; nextLevel: number; completed: boolean } {
  if (decision === "reject") {
    return { status: "rejected", nextLevel: currentLevel, completed: true };
  }
  const nextLevel = Math.min(requiredLevels, currentLevel + 1);
  if (nextLevel >= requiredLevels) {
    return { status: "approved", nextLevel, completed: true };
  }
  return { status: "in_review", nextLevel, completed: false };
}

/**
 * Detect stale/conflicting target records before executing an approved change.
 */
export function isSnapshotStale(
  originalSnapshotHash: string | null | undefined,
  currentEntitySnapshot: unknown,
): boolean {
  if (!originalSnapshotHash) return false;
  if (currentEntitySnapshot === null || currentEntitySnapshot === undefined) return false;
  return hashCanonicalJson(currentEntitySnapshot) !== originalSnapshotHash;
}
