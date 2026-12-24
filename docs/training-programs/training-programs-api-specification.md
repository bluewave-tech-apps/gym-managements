# Training Programs — API Specification (TanStack Start Server Functions)

All RPC endpoints use `createServerFn` with strict Zod validation, `requireActiveSession()`, server-resolved `organization_id`, dual-catalog RBAC guards, and transactional audit logging:

- `src/server/functions/training-programs.ts`: `listProgramCatalogsFn`, `ensureDefaultProgramCategoryFn`, `listTrainingProgramsFn`, `getTrainingProgramFn`, `createTrainingProgramFn`
- `src/server/functions/training-exercises.ts`: `listExerciseCatalogsFn`, `createExerciseCatalogItemFn`, `listExercisesFn`, `getExerciseFn`, `createExerciseFn`, `updateExerciseFn`, `cloneGlobalExerciseFn`, `setExerciseStatusFn`, `uploadExerciseMediaFn`
- `src/server/functions/training-program-versions.ts`: `listTrainingGoalsFn`, `listProgramVersionsFn`, `getProgramVersionDetailFn`, `createProgramVersionFn`, `setVersionGoalsFn`, `addProgramPhaseFn`, `addProgramWeekFn`, `addProgramSessionFn`, `addSessionExerciseFn`, `removeSessionExerciseFn`, `reorderSessionExercisesFn`, `publishProgramVersionFn`, `compareProgramVersionsFn`
- `src/server/functions/training-assessments.ts`: `listAssessmentFormOptionsFn`, `listAssessmentsFn`, `listValidAssessmentsForMemberFn`, `getAssessmentFn`, `createAssessmentFn`, `updateDraftAssessmentFn`, `submitAssessmentFn`, `approveAssessmentFn`, `rejectAssessmentFn`, `createReassessmentFn`
- `src/server/functions/training-assignments.ts`: `listAssignmentWizardOptionsFn`, `previewAssignmentConflictsFn`, `createProgramAssignmentFn`, `listProgramAssignmentsFn`, `getProgramAssignmentFn`, `changePrimaryTrainerFn`, `manageSupportingTrainerFn`, `updateSnapshotExerciseFn`, `addSnapshotExerciseFn`, `removeSnapshotExerciseFn`, `reorderSnapshotExercisesFn`, `pauseProgramAssignmentFn`, `resumeProgramAssignmentFn`, `extendProgramAssignmentFn`, `completeProgramAssignmentFn`, `cancelProgramAssignmentFn`
- `src/server/functions/training-workouts.ts`: `startOrMaterializeWorkoutFn`, `listWorkoutsFn`, `getWorkoutDetailFn`, `logExerciseResultFn`, `completeWorkoutFn`, `reviewWorkoutFn`, `getMyTrainingHomeFn`
- `src/server/functions/training-progress.ts`: `getTrainingDashboardKpisFn`, `getMemberProgressFn`
- `src/server/functions/training-settings.ts`: `getTrainingSettingsFn`, `updateTrainingSettingsFn`, `listTrainingAuditLogsFn`
