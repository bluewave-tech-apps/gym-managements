import { z } from "zod";

export const recurrenceTypeSchema = z.enum(["one_time", "daily", "weekly", "monthly"]);
export const recurrenceEndConditionSchema = z.enum(["never", "on_date", "after_occurrences"]);
export const sessionLifecycleStatusSchema = z.enum([
  "draft",
  "scheduled",
  "in_progress",
  "completed",
  "cancelled",
]);
export const sessionTypeSchema = z.enum(["one_time", "recurring", "manual", "replacement"]);
export const bookingAvailabilitySchema = z.enum(["not_open", "open", "closed"]);
export const modificationScopeSchema = z.enum([
  "this_session_only",
  "this_and_future",
  "all_future_unexecuted",
  "entire_schedule",
]);
export const bookingImpactPolicySchema = z.enum([
  "PRESERVE_AND_NOTIFY",
  "REQUIRE_CONFIRMATION",
  "CANCEL_AND_NOTIFY",
]);
export const trainerRoleSchema = z.enum(["lead", "assistant", "substitute"]);
export const exceptionTypeSchema = z.enum([
  "skip",
  "reschedule",
  "change_trainer",
  "change_facility",
  "change_capacity",
  "change_duration",
  "change_start_time",
  "replace_session",
]);
export const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD");
export const timeHmSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:mm");

export const monthlyPatternSchema = z
  .object({
    mode: z.enum(["day_of_month", "nth_weekday"]),
    dayOfMonth: z.number().int().min(1).max(31).optional(),
    weekPosition: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(-1)]).optional(),
    weekday: z
      .union([
        z.literal(0),
        z.literal(1),
        z.literal(2),
        z.literal(3),
        z.literal(4),
        z.literal(5),
        z.literal(6),
      ])
      .optional(),
  })
  .strict();

export const trainerAssignmentInputSchema = z
  .object({
    trainerId: z.string().uuid(),
    role: trainerRoleSchema.default("lead"),
  })
  .strict();

export const createScheduleSeriesSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid(),
    classId: z.string().uuid(),
    facilityId: z.string().uuid().nullable().optional(),
    areaId: z.string().uuid().nullable().optional(),
    title: z.string().trim().min(2).max(160),
    seriesCode: z.string().trim().min(2).max(32).optional(),
    startDate: isoDateSchema,
    endDate: isoDateSchema.nullable().optional(),
    localStartTime: timeHmSchema,
    durationMinutes: z.number().int().min(5).max(480),
    recurrenceType: recurrenceTypeSchema.default("weekly"),
    recurrenceInterval: z.number().int().min(1).max(52).default(1),
    weekdays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
    monthlyPattern: monthlyPatternSchema.nullable().optional(),
    endCondition: recurrenceEndConditionSchema.default("never"),
    maxOccurrences: z.number().int().min(1).max(500).nullable().optional(),
    defaultCapacity: z.number().int().min(1).max(1000),
    bookingOpenOffsetMinutes: z.number().int().min(0).nullable().optional(),
    bookingCloseOffsetMinutes: z.number().int().min(0).nullable().optional(),
    generationHorizonDays: z.number().int().min(1).max(365).nullable().optional(),
    trainers: z.array(trainerAssignmentInputSchema).default([]),
    notes: z.string().max(1000).nullable().optional(),
    publishImmediately: z.boolean().default(true),
    generateNow: z.boolean().default(true),
    acknowledgeWarnings: z.boolean().default(false),
    overrideReason: z.string().max(500).nullable().optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.endCondition === "on_date") {
      if (!val.endDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["endDate"],
          message: "End date is required when end condition is 'on_date'.",
        });
      } else if (val.endDate < val.startDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["endDate"],
          message: "End date cannot be earlier than start date.",
        });
      }
    }
    if (val.endCondition === "after_occurrences" && !val.maxOccurrences) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["maxOccurrences"],
        message: "Max occurrences is required when end condition is 'after_occurrences'.",
      });
    }
    if (val.recurrenceType === "weekly" && val.weekdays.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["weekdays"],
        message: "Select at least one weekday for weekly recurrence.",
      });
    }
  });

export const updateScheduleSeriesSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    seriesId: z.string().uuid(),
    title: z.string().trim().min(2).max(160).optional(),
    facilityId: z.string().uuid().nullable().optional(),
    areaId: z.string().uuid().nullable().optional(),
    localStartTime: timeHmSchema.optional(),
    durationMinutes: z.number().int().min(5).max(480).optional(),
    defaultCapacity: z.number().int().min(1).max(1000).optional(),
    endDate: isoDateSchema.nullable().optional(),
    endCondition: recurrenceEndConditionSchema.optional(),
    maxOccurrences: z.number().int().min(1).max(500).nullable().optional(),
    generationHorizonDays: z.number().int().min(1).max(365).nullable().optional(),
    trainers: z.array(trainerAssignmentInputSchema).optional(),
    notes: z.string().max(1000).nullable().optional(),
    applyToFutureSessions: z.boolean().default(false),
    respectExceptions: z.boolean().default(true),
    reason: z.string().trim().min(2).max(500),
  })
  .strict();

export const createSessionSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid(),
    classId: z.string().uuid(),
    facilityId: z.string().uuid().nullable().optional(),
    areaId: z.string().uuid().nullable().optional(),
    sessionDate: isoDateSchema,
    localStartTime: timeHmSchema,
    durationMinutes: z.number().int().min(5).max(480),
    capacity: z.number().int().min(1).max(1000),
    minCapacity: z.number().int().min(1).max(1000).default(1),
    sessionType: sessionTypeSchema.default("one_time"),
    replacedSessionId: z.string().uuid().nullable().optional(),
    trainers: z.array(trainerAssignmentInputSchema).default([]),
    notes: z.string().max(1000).nullable().optional(),
    publishImmediately: z.boolean().default(true),
    acknowledgeWarnings: z.boolean().default(false),
    overrideReason: z.string().max(500).nullable().optional(),
  })
  .strict();

export const updateSessionSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    sessionId: z.string().uuid(),
    changeScope: modificationScopeSchema.default("this_session_only"),
    respectExceptions: z.boolean().default(true),
    sessionDate: isoDateSchema.optional(),
    localStartTime: timeHmSchema.optional(),
    durationMinutes: z.number().int().min(5).max(480).optional(),
    facilityId: z.string().uuid().nullable().optional(),
    areaId: z.string().uuid().nullable().optional(),
    capacity: z.number().int().min(1).max(1000).optional(),
    minCapacity: z.number().int().min(1).max(1000).optional(),
    bookingAvailability: bookingAvailabilitySchema.optional(),
    trainers: z.array(trainerAssignmentInputSchema).optional(),
    notes: z.string().max(1000).nullable().optional(),
    bookingImpactPolicy: bookingImpactPolicySchema.optional(),
    reason: z.string().trim().min(2).max(500),
    acknowledgeWarnings: z.boolean().default(false),
  })
  .strict();

export const cancelSessionSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    sessionId: z.string().uuid(),
    reason: z.string().trim().min(2).max(500),
    bookingImpactPolicy: bookingImpactPolicySchema.optional(),
    requestApprovalIfLate: z.boolean().default(true),
  })
  .strict();

export const rescheduleSessionSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    sessionId: z.string().uuid(),
    newSessionDate: isoDateSchema,
    newLocalStartTime: timeHmSchema,
    newDurationMinutes: z.number().int().min(5).max(480).optional(),
    newFacilityId: z.string().uuid().nullable().optional(),
    newAreaId: z.string().uuid().nullable().optional(),
    bookingImpactPolicy: bookingImpactPolicySchema.optional(),
    reason: z.string().trim().min(2).max(500),
    acknowledgeWarnings: z.boolean().default(false),
  })
  .strict();

export const listSessionsSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().nullable().optional(),
    classId: z.string().uuid().nullable().optional(),
    trainerId: z.string().uuid().nullable().optional(),
    facilityId: z.string().uuid().nullable().optional(),
    scheduleId: z.string().uuid().nullable().optional(),
    status: sessionLifecycleStatusSchema.nullable().optional(),
    sessionType: sessionTypeSchema.nullable().optional(),
    dateFrom: isoDateSchema.optional(),
    dateTo: isoDateSchema.optional(),
    search: z.string().max(100).optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(200).default(25),
    sortBy: z.enum(["starts_at", "capacity", "status", "booked_count"]).default("starts_at"),
    sortDir: z.enum(["asc", "desc"]).default("asc"),
  })
  .strict();

export const createExceptionSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    scheduleId: z.string().uuid(),
    sessionId: z.string().uuid().nullable().optional(),
    occurrenceKey: z.string().trim().min(4).max(40),
    occurrenceDate: isoDateSchema,
    exceptionType: exceptionTypeSchema,
    overridePayload: z.record(z.unknown()).default({}),
    reason: z.string().trim().min(2).max(500),
  })
  .strict();

export const resolveConflictSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    conflictId: z.string().uuid(),
    action: z.enum(["acknowledge", "resolve", "dismiss"]),
    note: z.string().trim().min(2).max(500),
  })
  .strict();

export const updateSchedulingSettingsSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().nullable().default(null),

    // 1. General
    isEnabled: z.boolean().nullable().optional(),
    defaultDurationMinutes: z.number().int().min(5).max(480).nullable().optional(),
    defaultCapacity: z.number().int().min(1).max(1000).nullable().optional(),
    defaultGenerationHorizonDays: z.number().int().min(1).max(365).nullable().optional(),
    timezoneSource: z.enum(["branch", "organization"]).nullable().optional(),
    allowOneTimeSessions: z.boolean().nullable().optional(),
    allowRecurringSchedules: z.boolean().nullable().optional(),
    allowManualSessions: z.boolean().nullable().optional(),
    allowReplacementSessions: z.boolean().nullable().optional(),
    defaultPublishAsDraft: z.boolean().nullable().optional(),

    // 2. Recurrence
    defaultRecurrenceWindowDays: z.number().int().min(1).max(365).nullable().optional(),
    maxRecurrenceHorizonDays: z.number().int().min(1).max(730).nullable().optional(),
    allowedRecurrenceTypes: z.array(recurrenceTypeSchema).min(1).nullable().optional(),
    maxOccurrencesPerRequest: z.number().int().min(1).max(500).nullable().optional(),
    autoGenerationEnabled: z.boolean().nullable().optional(),
    autoGenerationIntervalMinutes: z.number().int().min(15).max(1440).nullable().optional(),

    // 3. Trainer
    requirePrimaryTrainer: z.boolean().nullable().optional(),
    allowMultipleTrainers: z.boolean().nullable().optional(),
    allowAssistantTrainers: z.boolean().nullable().optional(),
    enforceTrainerAvailability: z.boolean().nullable().optional(),
    enforceTrainerBranchAssignment: z.boolean().nullable().optional(),
    trainerBufferMinutes: z.number().int().min(0).max(240).nullable().optional(),
    trainerConflictWarningPolicy: z.enum(["block", "warn"]).nullable().optional(),

    // 4. Facility
    requireFacilityAssignment: z.boolean().nullable().optional(),
    enforceFacilityCapacity: z.boolean().nullable().optional(),
    enforceFacilityCompatibility: z.boolean().nullable().optional(),
    setupBufferMinutes: z.number().int().min(0).max(240).nullable().optional(),
    cleanupBufferMinutes: z.number().int().min(0).max(240).nullable().optional(),
    enforceFacilityMaintenance: z.boolean().nullable().optional(),

    // 5. Capacity
    defaultCapacitySource: z.enum(["class", "facility", "custom"]).nullable().optional(),
    allowSessionSpecificCapacity: z.boolean().nullable().optional(),
    maxCapacityOverridePolicy: z.enum(["block", "warn_with_permission", "require_approval"]).nullable().optional(),
    requireCapacityOverrideApproval: z.boolean().nullable().optional(),
    preventCapacityBelowBookings: z.boolean().nullable().optional(),

    // 6. Booking Integration
    defaultBookingOpenMinutesBefore: z.number().int().min(0).nullable().optional(),
    defaultBookingCloseMinutesBefore: z.number().int().min(0).nullable().optional(),
    defaultBookingImpactPolicy: bookingImpactPolicySchema.nullable().optional(),
    notifyMembersOnChange: z.boolean().nullable().optional(),
    requireConfirmationForMaterialChanges: z.boolean().nullable().optional(),
    notifyWaitlistOnCancelOrCapacity: z.boolean().nullable().optional(),

    // 7. Cancellation
    cancellationReasonRequired: z.boolean().nullable().optional(),
    minCancellationNoticeMinutes: z.number().int().min(0).nullable().optional(),
    requireLateCancellationApproval: z.boolean().nullable().optional(),
    notifyStaffOnCancel: z.boolean().nullable().optional(),

    // 8. Cross-Branch (org-locked)
    allowOrgWideScheduling: z.boolean().nullable().optional(),
    allowCrossBranchTrainers: z.boolean().nullable().optional(),
    allowCrossBranchClasses: z.boolean().nullable().optional(),
    allowSharedFacilities: z.boolean().nullable().optional(),

    // 9. Audit & Security
    enableAuditLog: z.boolean().nullable().optional(),
    requireApprovalForCriticalChanges: z.boolean().nullable().optional(),
    allowWarningOverrides: z.boolean().nullable().optional(),
    restrictCrossBranchVisibility: z.boolean().nullable().optional(),
  })
  .strict();

export const branchClosureSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    id: z.string().uuid().optional(),
    branchId: z.string().uuid(),
    closureType: z.enum(["holiday", "closure", "special_hours"]),
    title: z.string().trim().min(2).max(150),
    description: z.string().max(500).nullable().optional(),
    startDate: isoDateSchema,
    endDate: isoDateSchema,
    isFullDay: z.boolean().default(true),
    specialOpenTime: timeHmSchema.nullable().optional(),
    specialCloseTime: timeHmSchema.nullable().optional(),
    isRecurringYearly: z.boolean().default(false),
    status: z.enum(["active", "inactive"]).default("active"),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.endDate < val.startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endDate"],
        message: "End date cannot be earlier than start date.",
      });
    }
    if (!val.isFullDay && (!val.specialOpenTime || !val.specialCloseTime)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["specialOpenTime"],
        message: "Special open and close times are required when not full day.",
      });
    }
  });
