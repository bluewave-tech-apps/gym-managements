import type { JsonObject } from "@/types/api";

export type RecurrenceType = "one_time" | "daily" | "weekly" | "monthly";
export type RecurrenceEndCondition = "never" | "on_date" | "after_occurrences";
export type SessionType = "one_time" | "recurring" | "manual" | "replacement";
export type SessionLifecycleStatus = "draft" | "scheduled" | "in_progress" | "completed" | "cancelled";
export type BookingAvailability = "not_open" | "open" | "closed";
export type SeriesStatus = "draft" | "active" | "paused" | "cancelled";
export type TrainerAssignmentRole = "lead" | "assistant" | "substitute";
export type ModificationScope =
  | "this_session_only"
  | "this_and_future"
  | "all_future_unexecuted"
  | "entire_schedule";
export type BookingImpactPolicy =
  | "PRESERVE_AND_NOTIFY"
  | "REQUIRE_CONFIRMATION"
  | "CANCEL_AND_NOTIFY";
export type ConflictSeverity = "blocking" | "warning" | "informational";
export type ConflictResourceType =
  | "trainer"
  | "facility"
  | "branch"
  | "capacity"
  | "equipment"
  | "timezone";
export type ConflictStatus = "open" | "acknowledged" | "resolved" | "dismissed";
export type ScheduleExceptionType =
  | "skip"
  | "reschedule"
  | "change_trainer"
  | "change_facility"
  | "change_capacity"
  | "change_duration"
  | "change_start_time"
  | "replace_session";
export type BranchClosureType = "holiday" | "closure" | "special_hours";

export interface MonthlyPattern {
  mode: "day_of_month" | "nth_weekday";
  /** 1..31 when mode === 'day_of_month' */
  dayOfMonth?: number;
  /** 1..4 or -1 (last) when mode === 'nth_weekday' */
  weekPosition?: 1 | 2 | 3 | 4 | -1;
  /** 0 = Sunday .. 6 = Saturday (JS convention) */
  weekday?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
}

export interface SchedulingConflict {
  code: string;
  resourceType: ConflictResourceType;
  resourceId: string | null;
  severity: ConflictSeverity;
  message: string;
  suggestedResolution: string;
  fingerprint: string;
  conflictStartsAt: string | null;
  conflictEndsAt: string | null;
  conflictingSessionId: string | null;
  metadata: JsonObject;
}

export interface FieldChangeEntry {
  field: string;
  oldValue: unknown;
  newValue: unknown;
}

export interface EffectiveSchedulingSettings {
  organizationId: string;
  branchId: string | null;
  hasBranchOverride: boolean;

  // 1. General
  isEnabled: boolean;
  defaultDurationMinutes: number;
  defaultCapacity: number;
  defaultGenerationHorizonDays: number;
  timezoneSource: "branch" | "organization";
  allowOneTimeSessions: boolean;
  allowRecurringSchedules: boolean;
  allowManualSessions: boolean;
  allowReplacementSessions: boolean;
  defaultPublishAsDraft: boolean;

  // 2. Recurrence
  defaultRecurrenceWindowDays: number;
  maxRecurrenceHorizonDays: number;
  allowedRecurrenceTypes: RecurrenceType[];
  maxOccurrencesPerRequest: number;
  autoGenerationEnabled: boolean;
  autoGenerationIntervalMinutes: number;

  // 3. Trainer
  requirePrimaryTrainer: boolean;
  allowMultipleTrainers: boolean;
  allowAssistantTrainers: boolean;
  enforceTrainerAvailability: boolean;
  enforceTrainerBranchAssignment: boolean;
  trainerBufferMinutes: number;
  trainerConflictWarningPolicy: "block" | "warn";

  // 4. Facility
  requireFacilityAssignment: boolean;
  enforceFacilityCapacity: boolean;
  enforceFacilityCompatibility: boolean;
  setupBufferMinutes: number;
  cleanupBufferMinutes: number;
  enforceFacilityMaintenance: boolean;

  // 5. Capacity
  defaultCapacitySource: "class" | "facility" | "custom";
  allowSessionSpecificCapacity: boolean;
  maxCapacityOverridePolicy: "block" | "warn_with_permission" | "require_approval";
  requireCapacityOverrideApproval: boolean;
  preventCapacityBelowBookings: boolean;

  // 6. Booking Integration
  defaultBookingOpenMinutesBefore: number;
  defaultBookingCloseMinutesBefore: number;
  defaultBookingImpactPolicy: BookingImpactPolicy;
  notifyMembersOnChange: boolean;
  requireConfirmationForMaterialChanges: boolean;
  notifyWaitlistOnCancelOrCapacity: boolean;

  // 7. Cancellation
  cancellationReasonRequired: boolean;
  minCancellationNoticeMinutes: number;
  requireLateCancellationApproval: boolean;
  notifyStaffOnCancel: boolean;

  // 8. Cross-Branch (org-locked)
  allowOrgWideScheduling: boolean;
  allowCrossBranchTrainers: boolean;
  allowCrossBranchClasses: boolean;
  allowSharedFacilities: boolean;

  // 9. Audit & Security (enableAuditLog & restrictCrossBranchVisibility org-locked)
  enableAuditLog: boolean;
  requireApprovalForCriticalChanges: boolean;
  allowWarningOverrides: boolean;
  restrictCrossBranchVisibility: boolean;
}

export interface GeneratedOccurrence {
  occurrenceDate: string; // YYYY-MM-DD in branch timezone
  occurrenceKey: string; // YYYY-MM-DDTHH:mm in branch timezone
  startsAt: Date;
  endsAt: Date;
  durationMinutes: number;
  timezone: string;
  dstIssue: "none" | "non_existent_local_time" | "ambiguous_local_time";
}
