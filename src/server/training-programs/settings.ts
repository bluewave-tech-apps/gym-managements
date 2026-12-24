import type { Prisma, PrismaClient } from "@/server/db/generated/prisma/client";
import { getPrisma } from "@/server/db/client";

export interface EffectiveTrainingSettings {
  assessmentValidityMode: "no_expiry" | "days_from_approval";
  assessmentValidityDays: number | null;
  requireAssessmentApproval: boolean;
  requireAssessmentMakerChecker: boolean;
  allowReassessment: boolean;

  allowMultipleActivePrograms: boolean;
  requirePrimaryTrainer: boolean;
  allowSupportingTrainers: boolean;
  allowCrossBranchAssignments: boolean;
  requireActiveMemberStatus: boolean;
  requireActiveSubscription: boolean;
  allowAssessmentReuseIfValid: boolean;
  blockOnScheduleConflicts: boolean;

  enableSnapshotCustomization: boolean;
  enableCustomizationAfterFirstWorkout: boolean;
  requireChangeReason: boolean;
  allowTrainerCustomization: boolean;
  requireHeadTrainerApprovalForChanges: boolean;

  allowMemberWorkoutLogging: boolean;
  allowTrainerWorkoutLogging: boolean;
  enableTrainerReview: boolean;
  allowWorkoutCorrectionWithAudit: boolean;
  reviewReminderHours: number | null;

  enableManualPause: boolean;
  enableManualResume: boolean;
  enableExtension: boolean;
  maxExtensionDays: number | null;
  requirePauseReason: boolean;
  requireExtensionReason: boolean;

  notificationPreferences: Record<string, boolean>;
}

export const DEFAULT_TRAINING_SETTINGS: EffectiveTrainingSettings = {
  assessmentValidityMode: "no_expiry",
  assessmentValidityDays: null,
  requireAssessmentApproval: true,
  requireAssessmentMakerChecker: false,
  allowReassessment: true,

  allowMultipleActivePrograms: true,
  requirePrimaryTrainer: true,
  allowSupportingTrainers: true,
  allowCrossBranchAssignments: false,
  requireActiveMemberStatus: true,
  requireActiveSubscription: true,
  allowAssessmentReuseIfValid: true,
  blockOnScheduleConflicts: false,

  enableSnapshotCustomization: true,
  enableCustomizationAfterFirstWorkout: true,
  requireChangeReason: false,
  allowTrainerCustomization: true,
  requireHeadTrainerApprovalForChanges: false,

  allowMemberWorkoutLogging: true,
  allowTrainerWorkoutLogging: true,
  enableTrainerReview: true,
  allowWorkoutCorrectionWithAudit: true,
  reviewReminderHours: 48,

  enableManualPause: true,
  enableManualResume: true,
  enableExtension: true,
  maxExtensionDays: 180,
  requirePauseReason: true,
  requireExtensionReason: true,

  notificationPreferences: {},
};

/**
 * Resolves effective training program settings by layering branch overrides
 * on top of the organization default row and hardcoded approved defaults.
 */
export async function resolveTrainingSettings(
  orgId: string,
  branchId?: string | null,
  db: PrismaClient | Prisma.TransactionClient = getPrisma(),
): Promise<EffectiveTrainingSettings> {
  const rows = await db.training_program_settings.findMany({
    where: {
      organization_id: orgId,
      OR: branchId ? [{ branch_id: null }, { branch_id: branchId }] : [{ branch_id: null }],
    },
  });

  const orgRow = rows.find((r) => r.branch_id === null);
  const brRow = branchId ? rows.find((r) => r.branch_id === branchId) : undefined;
  const pick = <T>(bVal: T | null | undefined, oVal: T | null | undefined, fallback: T): T =>
    bVal !== null && bVal !== undefined
      ? bVal
      : oVal !== null && oVal !== undefined
        ? oVal
        : fallback;

  const orgNotif =
    orgRow?.notification_preferences && typeof orgRow.notification_preferences === "object"
      ? (orgRow.notification_preferences as Record<string, boolean>)
      : {};
  const brNotif =
    brRow?.notification_preferences && typeof brRow.notification_preferences === "object"
      ? (brRow.notification_preferences as Record<string, boolean>)
      : {};

  return {
    assessmentValidityMode:
      (orgRow?.assessment_validity_mode as "no_expiry" | "days_from_approval" | null) ??
      DEFAULT_TRAINING_SETTINGS.assessmentValidityMode,
    assessmentValidityDays:
      orgRow?.assessment_validity_days ?? DEFAULT_TRAINING_SETTINGS.assessmentValidityDays,
    requireAssessmentApproval: pick(
      brRow?.require_assessment_approval,
      orgRow?.require_assessment_approval,
      DEFAULT_TRAINING_SETTINGS.requireAssessmentApproval,
    ),
    requireAssessmentMakerChecker:
      orgRow?.require_assessment_maker_checker ??
      DEFAULT_TRAINING_SETTINGS.requireAssessmentMakerChecker,
    allowReassessment: pick(
      brRow?.allow_reassessment,
      orgRow?.allow_reassessment,
      DEFAULT_TRAINING_SETTINGS.allowReassessment,
    ),

    allowMultipleActivePrograms: pick(
      brRow?.allow_multiple_active_programs,
      orgRow?.allow_multiple_active_programs,
      DEFAULT_TRAINING_SETTINGS.allowMultipleActivePrograms,
    ),
    requirePrimaryTrainer: pick(
      brRow?.require_primary_trainer,
      orgRow?.require_primary_trainer,
      DEFAULT_TRAINING_SETTINGS.requirePrimaryTrainer,
    ),
    allowSupportingTrainers: pick(
      brRow?.allow_supporting_trainers,
      orgRow?.allow_supporting_trainers,
      DEFAULT_TRAINING_SETTINGS.allowSupportingTrainers,
    ),
    allowCrossBranchAssignments:
      orgRow?.allow_cross_branch_assignments ??
      DEFAULT_TRAINING_SETTINGS.allowCrossBranchAssignments,
    requireActiveMemberStatus: pick(
      brRow?.require_active_member_status,
      orgRow?.require_active_member_status,
      DEFAULT_TRAINING_SETTINGS.requireActiveMemberStatus,
    ),
    requireActiveSubscription: pick(
      brRow?.require_active_subscription,
      orgRow?.require_active_subscription,
      DEFAULT_TRAINING_SETTINGS.requireActiveSubscription,
    ),
    allowAssessmentReuseIfValid: pick(
      brRow?.allow_assessment_reuse_if_valid,
      orgRow?.allow_assessment_reuse_if_valid,
      DEFAULT_TRAINING_SETTINGS.allowAssessmentReuseIfValid,
    ),
    blockOnScheduleConflicts: pick(
      brRow?.block_on_schedule_conflicts,
      orgRow?.block_on_schedule_conflicts,
      DEFAULT_TRAINING_SETTINGS.blockOnScheduleConflicts,
    ),

    enableSnapshotCustomization: pick(
      brRow?.enable_snapshot_customization,
      orgRow?.enable_snapshot_customization,
      DEFAULT_TRAINING_SETTINGS.enableSnapshotCustomization,
    ),
    enableCustomizationAfterFirstWorkout: pick(
      brRow?.enable_customization_after_first_workout,
      orgRow?.enable_customization_after_first_workout,
      DEFAULT_TRAINING_SETTINGS.enableCustomizationAfterFirstWorkout,
    ),
    requireChangeReason: pick(
      brRow?.require_change_reason,
      orgRow?.require_change_reason,
      DEFAULT_TRAINING_SETTINGS.requireChangeReason,
    ),
    allowTrainerCustomization: pick(
      brRow?.allow_trainer_customization,
      orgRow?.allow_trainer_customization,
      DEFAULT_TRAINING_SETTINGS.allowTrainerCustomization,
    ),
    requireHeadTrainerApprovalForChanges: pick(
      brRow?.require_head_trainer_approval_for_changes,
      orgRow?.require_head_trainer_approval_for_changes,
      DEFAULT_TRAINING_SETTINGS.requireHeadTrainerApprovalForChanges,
    ),

    allowMemberWorkoutLogging: pick(
      brRow?.allow_member_workout_logging,
      orgRow?.allow_member_workout_logging,
      DEFAULT_TRAINING_SETTINGS.allowMemberWorkoutLogging,
    ),
    allowTrainerWorkoutLogging: pick(
      brRow?.allow_trainer_workout_logging,
      orgRow?.allow_trainer_workout_logging,
      DEFAULT_TRAINING_SETTINGS.allowTrainerWorkoutLogging,
    ),
    enableTrainerReview: pick(
      brRow?.enable_trainer_review,
      orgRow?.enable_trainer_review,
      DEFAULT_TRAINING_SETTINGS.enableTrainerReview,
    ),
    allowWorkoutCorrectionWithAudit: pick(
      brRow?.allow_workout_correction_with_audit,
      orgRow?.allow_workout_correction_with_audit,
      DEFAULT_TRAINING_SETTINGS.allowWorkoutCorrectionWithAudit,
    ),
    reviewReminderHours: pick(
      brRow?.review_reminder_hours,
      orgRow?.review_reminder_hours,
      DEFAULT_TRAINING_SETTINGS.reviewReminderHours,
    ),

    enableManualPause: pick(
      brRow?.enable_manual_pause,
      orgRow?.enable_manual_pause,
      DEFAULT_TRAINING_SETTINGS.enableManualPause,
    ),
    enableManualResume: pick(
      brRow?.enable_manual_resume,
      orgRow?.enable_manual_resume,
      DEFAULT_TRAINING_SETTINGS.enableManualResume,
    ),
    enableExtension: pick(
      brRow?.enable_extension,
      orgRow?.enable_extension,
      DEFAULT_TRAINING_SETTINGS.enableExtension,
    ),
    maxExtensionDays: pick(
      brRow?.max_extension_days,
      orgRow?.max_extension_days,
      DEFAULT_TRAINING_SETTINGS.maxExtensionDays,
    ),
    requirePauseReason: pick(
      brRow?.require_pause_reason,
      orgRow?.require_pause_reason,
      DEFAULT_TRAINING_SETTINGS.requirePauseReason,
    ),
    requireExtensionReason: pick(
      brRow?.require_extension_reason,
      orgRow?.require_extension_reason,
      DEFAULT_TRAINING_SETTINGS.requireExtensionReason,
    ),

    notificationPreferences: { ...orgNotif, ...brNotif },
  };
}
