/**
 * Pure lifecycle transition & date validation rules for assigned member programs.
 * Approved business rules:
 * - Pause is manual and NEVER automatically extends planned_end_date.
 * - Resume is manual and allowed ONLY when status === 'paused'.
 * - Extension is a separate manual operation requiring newEndDate > currentEndDate.
 */

import { diffDaysInclusive } from "./dates";

export type MemberProgramStatus =
  | "scheduled"
  | "active"
  | "paused"
  | "completed"
  | "cancelled";

export function validatePauseTransition(currentStatus: MemberProgramStatus): string | null {
  if (currentStatus === "paused") return "Program is already paused.";
  if (currentStatus === "completed") return "Cannot pause a completed program.";
  if (currentStatus === "cancelled") return "Cannot pause a cancelled program.";
  return null;
}

export function validateResumeTransition(currentStatus: MemberProgramStatus): string | null {
  if (currentStatus === "active") return "Program is already active.";
  if (currentStatus === "scheduled") return "Scheduled program is not paused.";
  if (currentStatus === "completed") return "Cannot resume a completed program.";
  if (currentStatus === "cancelled") return "Cannot resume a cancelled program.";
  return null;
}

export function validateExtension(params: {
  currentStatus: MemberProgramStatus;
  currentPlannedEndDate: string;
  newPlannedEndDate: string;
  maxExtensionDays: number | null;
}): { error: string | null; extensionDays: number } {
  if (params.currentStatus === "cancelled") {
    return { error: "Cannot extend a cancelled program.", extensionDays: 0 };
  }
  const days = diffDaysInclusive(params.currentPlannedEndDate, params.newPlannedEndDate);
  if (days <= 0) {
    return {
      error: `New end date must be after current planned end date (${params.currentPlannedEndDate}).`,
      extensionDays: 0,
    };
  }
  if (params.maxExtensionDays !== null && days > params.maxExtensionDays) {
    return {
      error: `Extension of ${days} day(s) exceeds the configured maximum of ${params.maxExtensionDays} days.`,
      extensionDays: 0,
    };
  }
  return { error: null, extensionDays: days };
}

export function validateCompleteTransition(currentStatus: MemberProgramStatus): string | null {
  if (currentStatus === "completed") return "Program is already completed.";
  if (currentStatus === "cancelled") return "Cannot complete a cancelled program.";
  return null;
}

export function validateCancelTransition(currentStatus: MemberProgramStatus): string | null {
  if (currentStatus === "cancelled") return "Program is already cancelled.";
  if (currentStatus === "completed") return "Cannot cancel a completed program.";
  return null;
}
