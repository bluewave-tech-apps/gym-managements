import type {
  BookingImpactPolicy,
  EffectiveSchedulingSettings,
  RecurrenceType,
} from "./types";

export const ORG_LOCKED_SETTING_KEYS = [
  "allowOrgWideScheduling",
  "allowCrossBranchTrainers",
  "allowCrossBranchClasses",
  "allowSharedFacilities",
  "enableAuditLog",
  "restrictCrossBranchVisibility",
] as const;

export const DEFAULT_SCHEDULING_SETTINGS: Omit<
  EffectiveSchedulingSettings,
  "organizationId" | "branchId" | "hasBranchOverride"
> = {
  isEnabled: true,
  defaultDurationMinutes: 60,
  defaultCapacity: 20,
  defaultGenerationHorizonDays: 60,
  timezoneSource: "branch",
  allowOneTimeSessions: true,
  allowRecurringSchedules: true,
  allowManualSessions: true,
  allowReplacementSessions: true,
  defaultPublishAsDraft: false,

  defaultRecurrenceWindowDays: 60,
  maxRecurrenceHorizonDays: 365,
  allowedRecurrenceTypes: ["one_time", "daily", "weekly", "monthly"],
  maxOccurrencesPerRequest: 200,
  autoGenerationEnabled: true,
  autoGenerationIntervalMinutes: 360,

  requirePrimaryTrainer: true,
  allowMultipleTrainers: true,
  allowAssistantTrainers: true,
  enforceTrainerAvailability: true,
  enforceTrainerBranchAssignment: true,
  trainerBufferMinutes: 0,
  trainerConflictWarningPolicy: "block",

  requireFacilityAssignment: true,
  enforceFacilityCapacity: true,
  enforceFacilityCompatibility: true,
  setupBufferMinutes: 0,
  cleanupBufferMinutes: 0,
  enforceFacilityMaintenance: true,

  defaultCapacitySource: "class",
  allowSessionSpecificCapacity: true,
  maxCapacityOverridePolicy: "require_approval",
  requireCapacityOverrideApproval: true,
  preventCapacityBelowBookings: true,

  defaultBookingOpenMinutesBefore: 10080,
  defaultBookingCloseMinutesBefore: 15,
  defaultBookingImpactPolicy: "PRESERVE_AND_NOTIFY",
  notifyMembersOnChange: true,
  requireConfirmationForMaterialChanges: false,
  notifyWaitlistOnCancelOrCapacity: true,

  cancellationReasonRequired: true,
  minCancellationNoticeMinutes: 120,
  requireLateCancellationApproval: true,
  notifyStaffOnCancel: true,

  allowOrgWideScheduling: true,
  allowCrossBranchTrainers: false,
  allowCrossBranchClasses: true,
  allowSharedFacilities: false,

  enableAuditLog: true,
  requireApprovalForCriticalChanges: true,
  allowWarningOverrides: true,
  restrictCrossBranchVisibility: true,
};

export interface RawSchedulingSettingsRow {
  branch_id: string | null;
  is_enabled: boolean | null;
  default_duration_minutes: number | null;
  default_capacity: number | null;
  default_generation_horizon_days: number | null;
  timezone_source: string | null;
  allow_one_time_sessions: boolean | null;
  allow_recurring_schedules: boolean | null;
  allow_manual_sessions: boolean | null;
  allow_replacement_sessions: boolean | null;
  default_publish_as_draft: boolean | null;
  default_recurrence_window_days: number | null;
  max_recurrence_horizon_days: number | null;
  allowed_recurrence_types: string[] | null;
  max_occurrences_per_request: number | null;
  auto_generation_enabled: boolean | null;
  auto_generation_interval_minutes: number | null;
  require_primary_trainer: boolean | null;
  allow_multiple_trainers: boolean | null;
  allow_assistant_trainers: boolean | null;
  enforce_trainer_availability: boolean | null;
  enforce_trainer_branch_assignment: boolean | null;
  trainer_buffer_minutes: number | null;
  trainer_conflict_warning_policy: string | null;
  require_facility_assignment: boolean | null;
  enforce_facility_capacity: boolean | null;
  enforce_facility_compatibility: boolean | null;
  setup_buffer_minutes: number | null;
  cleanup_buffer_minutes: number | null;
  enforce_facility_maintenance: boolean | null;
  default_capacity_source: string | null;
  allow_session_specific_capacity: boolean | null;
  max_capacity_override_policy: string | null;
  require_capacity_override_approval: boolean | null;
  prevent_capacity_below_bookings: boolean | null;
  default_booking_open_minutes_before: number | null;
  default_booking_close_minutes_before: number | null;
  default_booking_impact_policy: string | null;
  notify_members_on_change: boolean | null;
  require_confirmation_for_material_changes: boolean | null;
  notify_waitlist_on_cancel_or_capacity: boolean | null;
  cancellation_reason_required: boolean | null;
  min_cancellation_notice_minutes: number | null;
  require_late_cancellation_approval: boolean | null;
  notify_staff_on_cancel: boolean | null;
  allow_org_wide_scheduling: boolean | null;
  allow_cross_branch_trainers: boolean | null;
  allow_cross_branch_classes: boolean | null;
  allow_shared_facilities: boolean | null;
  enable_audit_log: boolean | null;
  require_approval_for_critical_changes: boolean | null;
  allow_warning_overrides: boolean | null;
  restrict_cross_branch_visibility: boolean | null;
}

function pick<T>(branchVal: T | null | undefined, orgVal: T | null | undefined, fallback: T): T {
  if (branchVal !== null && branchVal !== undefined) return branchVal;
  if (orgVal !== null && orgVal !== undefined) return orgVal;
  return fallback;
}

export function mergeSchedulingSettings(
  organizationId: string,
  orgRow: RawSchedulingSettingsRow | null,
  branchRow: RawSchedulingSettingsRow | null,
  branchId: string | null = null,
): EffectiveSchedulingSettings {
  const d = DEFAULT_SCHEDULING_SETTINGS;
  const b = branchId ? branchRow : null;
  const o = orgRow;

  return {
    organizationId,
    branchId,
    hasBranchOverride: Boolean(b),

    isEnabled: pick(b?.is_enabled, o?.is_enabled, d.isEnabled),
    defaultDurationMinutes: pick(b?.default_duration_minutes, o?.default_duration_minutes, d.defaultDurationMinutes),
    defaultCapacity: pick(b?.default_capacity, o?.default_capacity, d.defaultCapacity),
    defaultGenerationHorizonDays: pick(b?.default_generation_horizon_days, o?.default_generation_horizon_days, d.defaultGenerationHorizonDays),
    timezoneSource: pick(b?.timezone_source, o?.timezone_source, d.timezoneSource) as "branch" | "organization",
    allowOneTimeSessions: pick(b?.allow_one_time_sessions, o?.allow_one_time_sessions, d.allowOneTimeSessions),
    allowRecurringSchedules: pick(b?.allow_recurring_schedules, o?.allow_recurring_schedules, d.allowRecurringSchedules),
    allowManualSessions: pick(b?.allow_manual_sessions, o?.allow_manual_sessions, d.allowManualSessions),
    allowReplacementSessions: pick(b?.allow_replacement_sessions, o?.allow_replacement_sessions, d.allowReplacementSessions),
    defaultPublishAsDraft: pick(b?.default_publish_as_draft, o?.default_publish_as_draft, d.defaultPublishAsDraft),

    defaultRecurrenceWindowDays: pick(b?.default_recurrence_window_days, o?.default_recurrence_window_days, d.defaultRecurrenceWindowDays),
    maxRecurrenceHorizonDays: pick(b?.max_recurrence_horizon_days, o?.max_recurrence_horizon_days, d.maxRecurrenceHorizonDays),
    allowedRecurrenceTypes: (pick(b?.allowed_recurrence_types, o?.allowed_recurrence_types, d.allowedRecurrenceTypes) as RecurrenceType[]),
    maxOccurrencesPerRequest: pick(b?.max_occurrences_per_request, o?.max_occurrences_per_request, d.maxOccurrencesPerRequest),
    autoGenerationEnabled: pick(b?.auto_generation_enabled, o?.auto_generation_enabled, d.autoGenerationEnabled),
    autoGenerationIntervalMinutes: pick(b?.auto_generation_interval_minutes, o?.auto_generation_interval_minutes, d.autoGenerationIntervalMinutes),

    requirePrimaryTrainer: pick(b?.require_primary_trainer, o?.require_primary_trainer, d.requirePrimaryTrainer),
    allowMultipleTrainers: pick(b?.allow_multiple_trainers, o?.allow_multiple_trainers, d.allowMultipleTrainers),
    allowAssistantTrainers: pick(b?.allow_assistant_trainers, o?.allow_assistant_trainers, d.allowAssistantTrainers),
    enforceTrainerAvailability: pick(b?.enforce_trainer_availability, o?.enforce_trainer_availability, d.enforceTrainerAvailability),
    enforceTrainerBranchAssignment: pick(b?.enforce_trainer_branch_assignment, o?.enforce_trainer_branch_assignment, d.enforceTrainerBranchAssignment),
    trainerBufferMinutes: pick(b?.trainer_buffer_minutes, o?.trainer_buffer_minutes, d.trainerBufferMinutes),
    trainerConflictWarningPolicy: pick(b?.trainer_conflict_warning_policy, o?.trainer_conflict_warning_policy, d.trainerConflictWarningPolicy) as "block" | "warn",

    requireFacilityAssignment: pick(b?.require_facility_assignment, o?.require_facility_assignment, d.requireFacilityAssignment),
    enforceFacilityCapacity: pick(b?.enforce_facility_capacity, o?.enforce_facility_capacity, d.enforceFacilityCapacity),
    enforceFacilityCompatibility: pick(b?.enforce_facility_compatibility, o?.enforce_facility_compatibility, d.enforceFacilityCompatibility),
    setupBufferMinutes: pick(b?.setup_buffer_minutes, o?.setup_buffer_minutes, d.setupBufferMinutes),
    cleanupBufferMinutes: pick(b?.cleanup_buffer_minutes, o?.cleanup_buffer_minutes, d.cleanupBufferMinutes),
    enforceFacilityMaintenance: pick(b?.enforce_facility_maintenance, o?.enforce_facility_maintenance, d.enforceFacilityMaintenance),

    defaultCapacitySource: pick(b?.default_capacity_source, o?.default_capacity_source, d.defaultCapacitySource) as "class" | "facility" | "custom",
    allowSessionSpecificCapacity: pick(b?.allow_session_specific_capacity, o?.allow_session_specific_capacity, d.allowSessionSpecificCapacity),
    maxCapacityOverridePolicy: pick(b?.max_capacity_override_policy, o?.max_capacity_override_policy, d.maxCapacityOverridePolicy) as "block" | "warn_with_permission" | "require_approval",
    requireCapacityOverrideApproval: pick(b?.require_capacity_override_approval, o?.require_capacity_override_approval, d.requireCapacityOverrideApproval),
    preventCapacityBelowBookings: pick(b?.prevent_capacity_below_bookings, o?.prevent_capacity_below_bookings, d.preventCapacityBelowBookings),

    defaultBookingOpenMinutesBefore: pick(b?.default_booking_open_minutes_before, o?.default_booking_open_minutes_before, d.defaultBookingOpenMinutesBefore),
    defaultBookingCloseMinutesBefore: pick(b?.default_booking_close_minutes_before, o?.default_booking_close_minutes_before, d.defaultBookingCloseMinutesBefore),
    defaultBookingImpactPolicy: pick(b?.default_booking_impact_policy, o?.default_booking_impact_policy, d.defaultBookingImpactPolicy) as BookingImpactPolicy,
    notifyMembersOnChange: pick(b?.notify_members_on_change, o?.notify_members_on_change, d.notifyMembersOnChange),
    requireConfirmationForMaterialChanges: pick(b?.require_confirmation_for_material_changes, o?.require_confirmation_for_material_changes, d.requireConfirmationForMaterialChanges),
    notifyWaitlistOnCancelOrCapacity: pick(b?.notify_waitlist_on_cancel_or_capacity, o?.notify_waitlist_on_cancel_or_capacity, d.notifyWaitlistOnCancelOrCapacity),

    cancellationReasonRequired: pick(b?.cancellation_reason_required, o?.cancellation_reason_required, d.cancellationReasonRequired),
    minCancellationNoticeMinutes: pick(b?.min_cancellation_notice_minutes, o?.min_cancellation_notice_minutes, d.minCancellationNoticeMinutes),
    requireLateCancellationApproval: pick(b?.require_late_cancellation_approval, o?.require_late_cancellation_approval, d.requireLateCancellationApproval),
    notifyStaffOnCancel: pick(b?.notify_staff_on_cancel, o?.notify_staff_on_cancel, d.notifyStaffOnCancel),

    // Strictly org-locked!
    allowOrgWideScheduling: o?.allow_org_wide_scheduling ?? d.allowOrgWideScheduling,
    allowCrossBranchTrainers: o?.allow_cross_branch_trainers ?? d.allowCrossBranchTrainers,
    allowCrossBranchClasses: o?.allow_cross_branch_classes ?? d.allowCrossBranchClasses,
    allowSharedFacilities: o?.allow_shared_facilities ?? d.allowSharedFacilities,

    enableAuditLog: o?.enable_audit_log ?? d.enableAuditLog,
    requireApprovalForCriticalChanges: pick(b?.require_approval_for_critical_changes, o?.require_approval_for_critical_changes, d.requireApprovalForCriticalChanges),
    allowWarningOverrides: pick(b?.allow_warning_overrides, o?.allow_warning_overrides, d.allowWarningOverrides),
    restrictCrossBranchVisibility: o?.restrict_cross_branch_visibility ?? d.restrictCrossBranchVisibility,
  };
}

export function assertNoOrgLockedOverridesOnBranch(patch: Record<string, unknown>): void {
  const forbidden = ORG_LOCKED_SETTING_KEYS.filter(
    (k) => patch[k] !== undefined && patch[k] !== null,
  );
  if (forbidden.length > 0) {
    throw new Error(
      `Organization-locked settings cannot be overridden per branch: ${forbidden.join(", ")}`,
    );
  }
}
