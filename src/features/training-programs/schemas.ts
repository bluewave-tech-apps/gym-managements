import { z } from "zod";

export const exerciseTypeSchema = z.enum([
  "strength",
  "cardio",
  "flexibility",
  "mobility",
  "bodyweight",
  "plyometric",
  "balance",
  "other",
]);

export const difficultyLevelSchema = z.enum([
  "beginner",
  "intermediate",
  "advanced",
  "all_levels",
]);

export const measurementTypeSchema = z.enum([
  "reps_weight",
  "reps_only",
  "duration",
  "distance_duration",
  "rounds_duration",
  "rpe_duration",
  "custom",
]);

export const weightUnitSchema = z.enum(["kg", "lb"]);

export const codeSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z][a-z0-9_-]{1,63}$/, "Use lowercase letters, numbers, underscores, or hyphens.");

export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format.");

export const prescriptionSchema = z
  .object({
    measurementType: measurementTypeSchema.default("reps_weight"),
    sets: z.number().int().min(1).max(100).nullable().optional(),
    minReps: z.number().int().min(1).max(1000).nullable().optional(),
    maxReps: z.number().int().min(1).max(1000).nullable().optional(),
    targetWeight: z.number().nonnegative().max(2000).nullable().optional(),
    weightUnit: weightUnitSchema.default("kg"),
    targetDurationSeconds: z.number().int().min(1).max(86400).nullable().optional(),
    targetDistanceMeters: z.number().positive().max(100000).nullable().optional(),
    targetRounds: z.number().int().min(1).max(200).nullable().optional(),
    restSeconds: z.number().int().min(0).max(3600).nullable().optional(),
    tempo: z.string().trim().max(32).nullable().optional(),
    targetRpe: z.number().min(1).max(10).nullable().optional(),
    instructions: z.string().max(1500).nullable().optional(),
    notes: z.string().max(1000).nullable().optional(),
  })
  .strict();

export const createExerciseSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    isGlobal: z.boolean().default(false),
    categoryId: z.string().uuid(),
    equipmentId: z.string().uuid().nullable().optional(),
    code: codeSlugSchema,
    name: z.string().trim().min(2).max(140),
    nameAr: z.string().trim().max(140).nullable().optional(),
    description: z.string().max(2000).nullable().optional(),
    instructions: z.string().max(4000).nullable().optional(),
    safetyInstructions: z.string().max(2000).nullable().optional(),
    exerciseType: exerciseTypeSchema.default("strength"),
    difficultyLevel: difficultyLevelSchema.default("all_levels"),
    defaultMeasurementType: measurementTypeSchema.default("reps_weight"),
    videoUrl: z
      .string()
      .trim()
      .url()
      .refine((v) => v.toLowerCase().startsWith("https://"), "Video URL must use https://")
      .nullable()
      .optional(),
    primaryMuscleGroupIds: z.array(z.string().uuid()).min(1, "Select at least one primary muscle group."),
    secondaryMuscleGroupIds: z.array(z.string().uuid()).default([]),
  })
  .strict();

export const updateExerciseSchema = createExerciseSchema
  .omit({ code: true, isGlobal: true })
  .partial()
  .extend({
    organizationId: z.string().uuid().optional(),
    exerciseId: z.string().uuid(),
  })
  .strict();

export const createCatalogItemSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    kind: z.enum(["category", "muscle_group", "equipment", "goal"]),
    isGlobal: z.boolean().default(false),
    code: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z][a-z0-9_]{1,49}$/, "Use lowercase letters, numbers, and underscores."),
    name: z.string().trim().min(2).max(100),
    nameAr: z.string().trim().max(100).nullable().optional(),
    description: z.string().max(500).nullable().optional(),
    bodyRegion: z
      .enum(["upper_body", "lower_body", "core", "full_body", "cardio"])
      .optional(),
    equipmentCategoryId: z.string().uuid().nullable().optional(),
    sortOrder: z.number().int().min(0).max(9999).default(0),
  })
  .strict();

export const assessmentMetricInputSchema = z
  .object({
    metricCategory: z.enum([
      "physical",
      "body_composition",
      "cardio",
      "strength",
      "mobility",
      "other",
    ]),
    metricCode: z.string().trim().min(1).max(64),
    label: z.string().trim().min(1).max(120),
    numericValue: z.number().nullable().optional(),
    textValue: z.string().trim().max(500).nullable().optional(),
    unit: z.string().trim().max(32).nullable().optional(),
    notes: z.string().max(500).nullable().optional(),
  })
  .strict()
  .refine(
    (m) => (m.numericValue !== null && m.numericValue !== undefined) || Boolean(m.textValue),
    "Each metric requires a numeric or text value.",
  );

export const createAssessmentSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid(),
    memberId: z.string().uuid(),
    assessmentDate: isoDateSchema,
    fitnessLevel: difficultyLevelSchema,
    trainingExperience: z.string().max(1000).nullable().optional(),
    preferredTrainingDays: z.array(z.number().int().min(1).max(7)).max(7).default([]),
    preferredSessionDurationMinutes: z.number().int().min(10).max(300).nullable().optional(),
    trainerNotes: z.string().max(2000).nullable().optional(),
    recommendations: z.string().max(2000).nullable().optional(),
    primaryGoalId: z.string().uuid(),
    secondaryGoalIds: z.array(z.string().uuid()).default([]),
    metrics: z.array(assessmentMetricInputSchema).default([]),
  })
  .strict();

export const createAssignmentSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid(),
    memberId: z.string().uuid(),
    assessmentId: z.string().uuid(),
    sourceProgramId: z.string().uuid(),
    sourceVersionId: z.string().uuid(),
    primaryTrainerId: z.string().uuid(),
    supportingTrainerIds: z.array(z.string().uuid()).default([]),
    startDate: isoDateSchema,
    notes: z.string().max(2000).nullable().optional(),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
  })
  .strict();
