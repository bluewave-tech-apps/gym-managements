import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { updateSchedulingSettingsSchema } from "@/features/scheduling/schemas";
import { loadEffectiveSchedulingSettings } from "@/server/scheduling/settings-repo";
import { assertNoOrgLockedOverridesOnBranch } from "@/server/scheduling/settings";
import {
  requireAnySchedulingPermission,
  SCHEDULING_PERM_GROUPS,
} from "@/server/scheduling/permissions";
import { recordScheduleChange } from "@/server/scheduling/audit";

export const getEffectiveSchedulingSettingsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        branchId: z.string().uuid().nullable().optional(),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnySchedulingPermission(
      session,
      orgId,
      [...SCHEDULING_PERM_GROUPS.manageSettings, ...SCHEDULING_PERM_GROUPS.view],
      data.branchId ?? null,
    );

    const prisma = getPrisma();
    return loadEffectiveSchedulingSettings(prisma, orgId, data.branchId ?? null);
  });

export const updateSchedulingSettingsFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => updateSchedulingSettingsSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnySchedulingPermission(
      session,
      orgId,
      SCHEDULING_PERM_GROUPS.manageSettings,
      data.branchId ?? null,
    );

    if (data.branchId) {
      try {
        assertNoOrgLockedOverridesOnBranch(data as unknown as Record<string, unknown>);
      } catch (err) {
        throw AppError.validation(err instanceof Error ? err.message : "Invalid branch override.");
      }
    }

    const prisma = getPrisma();
    const meta = getRequestMeta();

    const dbPayload = {
      ...(data.isEnabled !== undefined ? { is_enabled: data.isEnabled } : {}),
      ...(data.defaultDurationMinutes !== undefined ? { default_duration_minutes: data.defaultDurationMinutes } : {}),
      ...(data.defaultCapacity !== undefined ? { default_capacity: data.defaultCapacity } : {}),
      ...(data.defaultGenerationHorizonDays !== undefined ? { default_generation_horizon_days: data.defaultGenerationHorizonDays } : {}),
      ...(data.timezoneSource !== undefined ? { timezone_source: data.timezoneSource } : {}),
      ...(data.allowOneTimeSessions !== undefined ? { allow_one_time_sessions: data.allowOneTimeSessions } : {}),
      ...(data.allowRecurringSchedules !== undefined ? { allow_recurring_schedules: data.allowRecurringSchedules } : {}),
      ...(data.allowManualSessions !== undefined ? { allow_manual_sessions: data.allowManualSessions } : {}),
      ...(data.allowReplacementSessions !== undefined ? { allow_replacement_sessions: data.allowReplacementSessions } : {}),
      ...(data.defaultPublishAsDraft !== undefined ? { default_publish_as_draft: data.defaultPublishAsDraft } : {}),

      ...(data.defaultRecurrenceWindowDays !== undefined ? { default_recurrence_window_days: data.defaultRecurrenceWindowDays } : {}),
      ...(data.maxRecurrenceHorizonDays !== undefined ? { max_recurrence_horizon_days: data.maxRecurrenceHorizonDays } : {}),
      ...(data.allowedRecurrenceTypes !== undefined ? { allowed_recurrence_types: data.allowedRecurrenceTypes ?? undefined } : {}),
      ...(data.maxOccurrencesPerRequest !== undefined ? { max_occurrences_per_request: data.maxOccurrencesPerRequest } : {}),
      ...(data.autoGenerationEnabled !== undefined ? { auto_generation_enabled: data.autoGenerationEnabled } : {}),
      ...(data.autoGenerationIntervalMinutes !== undefined ? { auto_generation_interval_minutes: data.autoGenerationIntervalMinutes } : {}),

      ...(data.requirePrimaryTrainer !== undefined ? { require_primary_trainer: data.requirePrimaryTrainer } : {}),
      ...(data.allowMultipleTrainers !== undefined ? { allow_multiple_trainers: data.allowMultipleTrainers } : {}),
      ...(data.allowAssistantTrainers !== undefined ? { allow_assistant_trainers: data.allowAssistantTrainers } : {}),
      ...(data.enforceTrainerAvailability !== undefined ? { enforce_trainer_availability: data.enforceTrainerAvailability } : {}),
      ...(data.enforceTrainerBranchAssignment !== undefined ? { enforce_trainer_branch_assignment: data.enforceTrainerBranchAssignment } : {}),
      ...(data.trainerBufferMinutes !== undefined ? { trainer_buffer_minutes: data.trainerBufferMinutes } : {}),
      ...(data.trainerConflictWarningPolicy !== undefined ? { trainer_conflict_warning_policy: data.trainerConflictWarningPolicy } : {}),

      ...(data.requireFacilityAssignment !== undefined ? { require_facility_assignment: data.requireFacilityAssignment } : {}),
      ...(data.enforceFacilityCapacity !== undefined ? { enforce_facility_capacity: data.enforceFacilityCapacity } : {}),
      ...(data.enforceFacilityCompatibility !== undefined ? { enforce_facility_compatibility: data.enforceFacilityCompatibility } : {}),
      ...(data.setupBufferMinutes !== undefined ? { setup_buffer_minutes: data.setupBufferMinutes } : {}),
      ...(data.cleanupBufferMinutes !== undefined ? { cleanup_buffer_minutes: data.cleanupBufferMinutes } : {}),
      ...(data.enforceFacilityMaintenance !== undefined ? { enforce_facility_maintenance: data.enforceFacilityMaintenance } : {}),

      ...(data.defaultCapacitySource !== undefined ? { default_capacity_source: data.defaultCapacitySource } : {}),
      ...(data.allowSessionSpecificCapacity !== undefined ? { allow_session_specific_capacity: data.allowSessionSpecificCapacity } : {}),
      ...(data.maxCapacityOverridePolicy !== undefined ? { max_capacity_override_policy: data.maxCapacityOverridePolicy } : {}),
      ...(data.requireCapacityOverrideApproval !== undefined ? { require_capacity_override_approval: data.requireCapacityOverrideApproval } : {}),
      ...(data.preventCapacityBelowBookings !== undefined ? { prevent_capacity_below_bookings: data.preventCapacityBelowBookings } : {}),

      ...(data.defaultBookingOpenMinutesBefore !== undefined ? { default_booking_open_minutes_before: data.defaultBookingOpenMinutesBefore } : {}),
      ...(data.defaultBookingCloseMinutesBefore !== undefined ? { default_booking_close_minutes_before: data.defaultBookingCloseMinutesBefore } : {}),
      ...(data.defaultBookingImpactPolicy !== undefined ? { default_booking_impact_policy: data.defaultBookingImpactPolicy } : {}),
      ...(data.notifyMembersOnChange !== undefined ? { notify_members_on_change: data.notifyMembersOnChange } : {}),
      ...(data.requireConfirmationForMaterialChanges !== undefined ? { require_confirmation_for_material_changes: data.requireConfirmationForMaterialChanges } : {}),
      ...(data.notifyWaitlistOnCancelOrCapacity !== undefined ? { notify_waitlist_on_cancel_or_capacity: data.notifyWaitlistOnCancelOrCapacity } : {}),

      ...(data.cancellationReasonRequired !== undefined ? { cancellation_reason_required: data.cancellationReasonRequired } : {}),
      ...(data.minCancellationNoticeMinutes !== undefined ? { min_cancellation_notice_minutes: data.minCancellationNoticeMinutes } : {}),
      ...(data.requireLateCancellationApproval !== undefined ? { require_late_cancellation_approval: data.requireLateCancellationApproval } : {}),
      ...(data.notifyStaffOnCancel !== undefined ? { notify_staff_on_cancel: data.notifyStaffOnCancel } : {}),

      ...(data.branchId === null
        ? {
            ...(data.allowOrgWideScheduling !== undefined ? { allow_org_wide_scheduling: data.allowOrgWideScheduling } : {}),
            ...(data.allowCrossBranchTrainers !== undefined ? { allow_cross_branch_trainers: data.allowCrossBranchTrainers } : {}),
            ...(data.allowCrossBranchClasses !== undefined ? { allow_cross_branch_classes: data.allowCrossBranchClasses } : {}),
            ...(data.allowSharedFacilities !== undefined ? { allow_shared_facilities: data.allowSharedFacilities } : {}),
            ...(data.enableAuditLog !== undefined ? { enable_audit_log: data.enableAuditLog } : {}),
            ...(data.restrictCrossBranchVisibility !== undefined ? { restrict_cross_branch_visibility: data.restrictCrossBranchVisibility } : {}),
          }
        : {}),

      ...(data.requireApprovalForCriticalChanges !== undefined ? { require_approval_for_critical_changes: data.requireApprovalForCriticalChanges } : {}),
      ...(data.allowWarningOverrides !== undefined ? { allow_warning_overrides: data.allowWarningOverrides } : {}),
      updated_by: session.userId,
    };

    return prisma.$transaction(async (tx) => {
      const existing = await tx.class_scheduling_settings.findFirst({
        where: { organization_id: orgId, branch_id: data.branchId ?? null },
      });

      if (existing) {
        await tx.class_scheduling_settings.update({
          where: { id: existing.id },
          data: dbPayload,
        });
      } else {
        await tx.class_scheduling_settings.create({
          data: {
            organization_id: orgId,
            branch_id: data.branchId ?? null,
            ...dbPayload,
          },
        });
      }

      await recordScheduleChange(tx, {
        organizationId: orgId,
        branchId: data.branchId ?? null,
        entityType: "settings",
        action: data.branchId ? "scheduling_settings.branch_override_updated" : "scheduling_settings.org_updated",
        reason: "Updated class scheduling settings",
        actorUserId: session.userId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return loadEffectiveSchedulingSettings(tx, orgId, data.branchId ?? null);
    });
  });

export const deleteBranchSchedulingOverrideFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        branchId: z.string().uuid(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requireAnySchedulingPermission(session, orgId, SCHEDULING_PERM_GROUPS.manageSettings, data.branchId);
    const meta = getRequestMeta();

    return getPrisma().$transaction(async (tx) => {
      await tx.class_scheduling_settings.deleteMany({
        where: { organization_id: orgId, branch_id: data.branchId },
      });
      await recordScheduleChange(tx, {
        organizationId: orgId,
        branchId: data.branchId,
        entityType: "settings",
        action: "scheduling_settings.branch_override_deleted",
        reason: "Reverted branch to organization default scheduling settings",
        actorUserId: session.userId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      return { ok: true };
    });
  });
