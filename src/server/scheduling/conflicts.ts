import type {
  BranchClosureType,
  EffectiveSchedulingSettings,
  SchedulingConflict,
  SessionLifecycleStatus,
  TrainerAssignmentRole,
} from "./types";
import { validateSessionCapacity } from "./capacity";
import {
  addDaysToIsoDate,
  getLocalPartsInTimezone,
  timeStringToMinutes,
} from "./timezone";

export interface ExistingSessionWindow {
  id: string;
  startsAt: Date;
  endsAt: Date;
  setupBufferMinutes: number;
  cleanupBufferMinutes: number;
  facilityId: string | null;
  status: SessionLifecycleStatus;
  className?: string;
}

export interface TrainerOverlapWindow {
  sessionId: string;
  trainerId: string;
  startsAt: Date;
  endsAt: Date;
  trainerBufferMinutes: number;
  sessionStatus: SessionLifecycleStatus;
  className?: string;
}

export interface TrainerSnapshot {
  id: string;
  name: string;
  status: string; // 'active' | 'inactive'
  activeBranchIds: string[];
  qualifiedProgramIds: string[];
  eligibleClassIds: string[];
  availabilities: Array<{
    branchId: string | null;
    dayOfWeek: number | null;
    specificDate: string | null; // YYYY-MM-DD
    startTime: string; // HH:mm
    endTime: string; // HH:mm
    availabilityType: "available" | "unavailable";
    effectiveFrom: string | null;
    effectiveUntil: string | null;
  }>;
  overlappingSessions: TrainerOverlapWindow[];
}

export interface FacilitySnapshot {
  id: string;
  name: string;
  branchId: string;
  facilityTypeId: string;
  capacity: number;
  status: string; // 'active' | 'maintenance' | 'unavailable' | 'archived'
  openingHours: Record<string, { open?: string; close?: string; closed?: boolean } | Array<{ open: string; close: string }>>;
  areaId?: string | null;
  areaName?: string | null;
  areaCapacity?: number | null;
  areaStatus?: string | null;
  availabilityBlocks: Array<{
    startsAt: Date;
    endsAt: Date;
    availabilityType: "available" | "blocked" | "maintenance";
    reason: string | null;
  }>;
  maintenanceWindows: Array<{
    id: string;
    title: string;
    startsAt: Date;
    endsAt: Date | null;
    status: string;
  }>;
  equipmentByCategory: Record<string, number>;
  overlappingSessions: ExistingSessionWindow[];
}

export interface BranchSnapshot {
  id: string;
  name: string;
  timezone: string;
  status: string;
  operatingHours: Record<string, { open?: string; close?: string; closed?: boolean } | Array<{ open: string; close: string }>>;
  closures: Array<{
    id: string;
    closureType: BranchClosureType;
    title: string;
    startDate: string; // YYYY-MM-DD
    endDate: string; // YYYY-MM-DD
    isFullDay: boolean;
    specialOpenTime: string | null;
    specialCloseTime: string | null;
    isRecurringYearly: boolean;
  }>;
}

export interface ClassSnapshot {
  id: string;
  name: string;
  trainingProgramId: string;
  maxCapacity: number;
  minCapacity: number;
  requiresFacility: boolean;
  requiredEquipment: Array<{
    equipmentCategoryId: string;
    equipmentCategoryName?: string;
    minQuantity: number;
    preferredFacilityTypeId: string | null;
  }>;
}

export interface ConflictCheckInput {
  sessionIdToIgnore?: string | null;
  startsAt: Date;
  endsAt: Date;
  capacity: number;
  minCapacity?: number;
  confirmedBookingsCount?: number;
  dstIssue?: "none" | "non_existent_local_time" | "ambiguous_local_time";
  setupBufferMinutes?: number;
  cleanupBufferMinutes?: number;
  trainerBufferMinutes?: number;
  branch: BranchSnapshot;
  cls: ClassSnapshot;
  facility: FacilitySnapshot | null;
  trainers: Array<{ snapshot: TrainerSnapshot; role: TrainerAssignmentRole }>;
  settings: EffectiveSchedulingSettings;
}

const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
const DAY_FULL_KEYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

function getDayOperatingWindows(
  hours: Record<string, unknown>,
  dayOfWeek: number,
): Array<{ openMin: number; closeMin: number }> | "closed" | "unspecified" {
  if (!hours || Object.keys(hours).length === 0) return "unspecified";
  const shortKey = DAY_KEYS[dayOfWeek]!;
  const fullKey = DAY_FULL_KEYS[dayOfWeek]!;
  const raw =
    hours[shortKey] ??
    hours[fullKey] ??
    hours[String(dayOfWeek)] ??
    hours[shortKey.toUpperCase()];
  if (raw === undefined) return "unspecified";
  if (raw === null || raw === false) return "closed";
  if (Array.isArray(raw)) {
    if (raw.length === 0) return "closed";
    return raw
      .filter((w): w is { open: string; close: string } => Boolean(w && typeof w === "object" && "open" in w && "close" in w))
      .map((w) => ({
        openMin: timeStringToMinutes(w.open),
        closeMin: timeStringToMinutes(w.close),
      }));
  }
  if (typeof raw === "object") {
    const obj = raw as { open?: string; close?: string; closed?: boolean };
    if (obj.closed) return "closed";
    if (obj.open && obj.close) {
      return [{ openMin: timeStringToMinutes(obj.open), closeMin: timeStringToMinutes(obj.close) }];
    }
  }
  return "unspecified";
}

function matchesClosureDate(
  dateIso: string,
  closure: BranchSnapshot["closures"][number],
): boolean {
  if (!closure.isRecurringYearly) {
    return dateIso >= closure.startDate && dateIso <= closure.endDate;
  }
  const md = dateIso.slice(5);
  const startMd = closure.startDate.slice(5);
  const endMd = closure.endDate.slice(5);
  if (startMd <= endMd) return md >= startMd && md <= endMd;
  return md >= startMd || md <= endMd;
}

/**
 * Pure conflict evaluator classifying trainer, facility, branch, equipment, capacity,
 * and timezone/DST issues into `blocking`, `warning`, or `informational` severities.
 */
export function evaluateSchedulingConflicts(input: ConflictCheckInput): {
  conflicts: SchedulingConflict[];
  hasBlocking: boolean;
  hasWarning: boolean;
} {
  const conflicts: SchedulingConflict[] = [];
  const tz = input.branch.timezone || "UTC";
  const setupMin = input.setupBufferMinutes ?? input.settings.setupBufferMinutes;
  const cleanupMin = input.cleanupBufferMinutes ?? input.settings.cleanupBufferMinutes;
  const trnBufMin = input.trainerBufferMinutes ?? input.settings.trainerBufferMinutes;

  const startMs = input.startsAt.getTime();
  const endMs = input.endsAt.getTime();
  const occStartMs = startMs - setupMin * 60_000;
  const occEndMs = endMs + cleanupMin * 60_000;
  const trnOccStartMs = startMs - trnBufMin * 60_000;
  const trnOccEndMs = endMs + trnBufMin * 60_000;

  if (endMs <= startMs) {
    conflicts.push({
      code: "TIME_RANGE_INVALID",
      resourceType: "branch",
      resourceId: input.branch.id,
      severity: "blocking",
      message: "Session end time must be strictly after start time.",
      suggestedResolution: "Adjust duration or end time.",
      fingerprint: `time:invalid:${input.startsAt.toISOString()}`,
      conflictStartsAt: input.startsAt.toISOString(),
      conflictEndsAt: input.endsAt.toISOString(),
      conflictingSessionId: null,
      metadata: {},
    });
  }

  // 1. DST Issues
  const localStart = getLocalPartsInTimezone(input.startsAt, tz);
  const localEnd = getLocalPartsInTimezone(input.endsAt, tz);

  if (input.dstIssue === "non_existent_local_time") {
    conflicts.push({
      code: "DST_NON_EXISTENT_TIME",
      resourceType: "timezone",
      resourceId: input.branch.id,
      severity: "warning",
      message: `Requested local time falls inside a daylight-saving spring-forward gap in ${tz} and was shifted to ${localStart.timeHm}.`,
      suggestedResolution: "Confirm the adjusted time or pick a time outside the DST transition.",
      fingerprint: `tz:dst_gap:${input.branch.id}:${localStart.dateIso}:${localStart.timeHm}`,
      conflictStartsAt: input.startsAt.toISOString(),
      conflictEndsAt: input.endsAt.toISOString(),
      conflictingSessionId: null,
      metadata: { timezone: tz },
    });
  } else if (input.dstIssue === "ambiguous_local_time") {
    conflicts.push({
      code: "DST_AMBIGUOUS_TIME",
      resourceType: "timezone",
      resourceId: input.branch.id,
      severity: "informational",
      message: `Requested local time occurs twice due to a daylight-saving fall-back in ${tz}. First occurrence was selected.`,
      suggestedResolution: "Verify the UTC start time matches your intended slot.",
      fingerprint: `tz:dst_fold:${input.branch.id}:${localStart.dateIso}:${localStart.timeHm}`,
      conflictStartsAt: input.startsAt.toISOString(),
      conflictEndsAt: input.endsAt.toISOString(),
      conflictingSessionId: null,
      metadata: { timezone: tz },
    });
  }

  // 2. Branch status, closures, holidays & operating hours
  if (input.branch.status !== "active") {
    conflicts.push({
      code: "BRANCH_INACTIVE",
      resourceType: "branch",
      resourceId: input.branch.id,
      severity: "blocking",
      message: `Branch "${input.branch.name}" is ${input.branch.status} and cannot host sessions.`,
      suggestedResolution: "Activate the branch or select an active branch.",
      fingerprint: `branch:inactive:${input.branch.id}`,
      conflictStartsAt: input.startsAt.toISOString(),
      conflictEndsAt: input.endsAt.toISOString(),
      conflictingSessionId: null,
      metadata: { branchStatus: input.branch.status },
    });
  }

  const endMin =
    localEnd.dateIso === localStart.dateIso ? localEnd.minuteOfDay : 1440 + localEnd.minuteOfDay;

  let specialHoursOverride: { openMin: number; closeMin: number } | null = null;
  for (const closure of input.branch.closures) {
    if (!matchesClosureDate(localStart.dateIso, closure)) continue;
    if (closure.closureType === "holiday" || closure.closureType === "closure") {
      if (closure.isFullDay) {
        conflicts.push({
          code: closure.closureType === "holiday" ? "BRANCH_HOLIDAY" : "BRANCH_CLOSURE",
          resourceType: "branch",
          resourceId: input.branch.id,
          severity: "blocking",
          message: `Branch "${input.branch.name}" is closed on ${localStart.dateIso} (${closure.title}).`,
          suggestedResolution: "Skip this occurrence or reschedule to an open date.",
          fingerprint: `branch:closure:${closure.id}:${localStart.dateIso}`,
          conflictStartsAt: input.startsAt.toISOString(),
          conflictEndsAt: input.endsAt.toISOString(),
          conflictingSessionId: null,
          metadata: { closureId: closure.id, closureType: closure.closureType, title: closure.title },
        });
      }
    } else if (
      closure.closureType === "special_hours" &&
      !closure.isFullDay &&
      closure.specialOpenTime &&
      closure.specialCloseTime
    ) {
      specialHoursOverride = {
        openMin: timeStringToMinutes(closure.specialOpenTime),
        closeMin: timeStringToMinutes(closure.specialCloseTime),
      };
    }
  }

  if (specialHoursOverride) {
    if (
      localStart.minuteOfDay < specialHoursOverride.openMin ||
      endMin > specialHoursOverride.closeMin
    ) {
      conflicts.push({
        code: "BRANCH_OUTSIDE_SPECIAL_HOURS",
        resourceType: "branch",
        resourceId: input.branch.id,
        severity: "blocking",
        message: `Session time (${localStart.timeHm}–${localEnd.timeHm}) falls outside special operating hours on ${localStart.dateIso}.`,
        suggestedResolution: "Move the session within the special operating hours.",
        fingerprint: `branch:special_hours:${input.branch.id}:${localStart.dateIso}:${localStart.timeHm}`,
        conflictStartsAt: input.startsAt.toISOString(),
        conflictEndsAt: input.endsAt.toISOString(),
        conflictingSessionId: null,
        metadata: specialHoursOverride,
      });
    }
  } else {
    const branchHours = getDayOperatingWindows(input.branch.operatingHours, localStart.dayOfWeek);
    if (branchHours === "closed") {
      conflicts.push({
        code: "BRANCH_CLOSED_DAY",
        resourceType: "branch",
        resourceId: input.branch.id,
        severity: "blocking",
        message: `Branch "${input.branch.name}" is normally closed on ${DAY_FULL_KEYS[localStart.dayOfWeek]}.`,
        suggestedResolution: "Choose a day when the branch is open or configure special operating hours.",
        fingerprint: `branch:closed_day:${input.branch.id}:${localStart.dateIso}`,
        conflictStartsAt: input.startsAt.toISOString(),
        conflictEndsAt: input.endsAt.toISOString(),
        conflictingSessionId: null,
        metadata: { dayOfWeek: localStart.dayOfWeek },
      });
    } else if (Array.isArray(branchHours)) {
      const fits = branchHours.some((w) => localStart.minuteOfDay >= w.openMin && endMin <= w.closeMin);
      if (!fits) {
        conflicts.push({
          code: "BRANCH_OUTSIDE_HOURS",
          resourceType: "branch",
          resourceId: input.branch.id,
          severity: "warning",
          message: `Session (${localStart.timeHm}–${localEnd.timeHm}) is outside configured branch operating hours.`,
          suggestedResolution: "Adjust session time or update branch operating hours.",
          fingerprint: `branch:outside_hours:${input.branch.id}:${localStart.dateIso}:${localStart.timeHm}`,
          conflictStartsAt: input.startsAt.toISOString(),
          conflictEndsAt: input.endsAt.toISOString(),
          conflictingSessionId: null,
          metadata: { windows: branchHours },
        });
      }
    }
  }

  // 3. Trainers validation & conflicts
  const primaryTrainers = input.trainers.filter((t) => t.role === "lead" || t.role === "substitute");
  if (input.settings.requirePrimaryTrainer && primaryTrainers.length === 0) {
    conflicts.push({
      code: "TRAINER_PRIMARY_REQUIRED",
      resourceType: "trainer",
      resourceId: null,
      severity: "blocking",
      message: "At least one primary trainer is required for this session.",
      suggestedResolution: "Assign an active primary trainer.",
      fingerprint: `trainer:primary_required:${localStart.dateIso}:${localStart.timeHm}`,
      conflictStartsAt: input.startsAt.toISOString(),
      conflictEndsAt: input.endsAt.toISOString(),
      conflictingSessionId: null,
      metadata: {},
    });
  }

  if (!input.settings.allowMultipleTrainers && input.trainers.length > 1) {
    conflicts.push({
      code: "TRAINER_MULTIPLE_NOT_ALLOWED",
      resourceType: "trainer",
      resourceId: null,
      severity: "blocking",
      message: "Organization policy allows only one trainer per session.",
      suggestedResolution: "Remove extra trainers or enable multiple trainers in Scheduling Settings.",
      fingerprint: `trainer:multiple_disallowed:${localStart.dateIso}:${localStart.timeHm}`,
      conflictStartsAt: input.startsAt.toISOString(),
      conflictEndsAt: input.endsAt.toISOString(),
      conflictingSessionId: null,
      metadata: {},
    });
  }

  const assistantCount = input.trainers.filter((t) => t.role === "assistant").length;
  if (!input.settings.allowAssistantTrainers && assistantCount > 0) {
    conflicts.push({
      code: "TRAINER_ASSISTANT_NOT_ALLOWED",
      resourceType: "trainer",
      resourceId: null,
      severity: "blocking",
      message: "Assistant trainers are disabled by Scheduling Settings.",
      suggestedResolution: "Remove assistant trainer assignments or enable them in settings.",
      fingerprint: `trainer:assistant_disallowed:${localStart.dateIso}:${localStart.timeHm}`,
      conflictStartsAt: input.startsAt.toISOString(),
      conflictEndsAt: input.endsAt.toISOString(),
      conflictingSessionId: null,
      metadata: {},
    });
  }

  for (const { snapshot: trainer } of input.trainers) {
    if (trainer.status !== "active") {
      conflicts.push({
        code: "TRAINER_INACTIVE",
        resourceType: "trainer",
        resourceId: trainer.id,
        severity: "blocking",
        message: `Trainer "${trainer.name}" is ${trainer.status} and cannot be assigned.`,
        suggestedResolution: "Select an active trainer.",
        fingerprint: `trainer:inactive:${trainer.id}:${localStart.dateIso}`,
        conflictStartsAt: input.startsAt.toISOString(),
        conflictEndsAt: input.endsAt.toISOString(),
        conflictingSessionId: null,
        metadata: { trainerStatus: trainer.status },
      });
    }

    // Branch authorization
    if (input.settings.enforceTrainerBranchAssignment) {
      const assignedHere = trainer.activeBranchIds.includes(input.branch.id);
      if (!assignedHere && !input.settings.allowCrossBranchTrainers) {
        conflicts.push({
          code: "TRAINER_BRANCH_UNAUTHORIZED",
          resourceType: "trainer",
          resourceId: trainer.id,
          severity: "blocking",
          message: `Trainer "${trainer.name}" is not assigned to branch "${input.branch.name}".`,
          suggestedResolution: "Assign the trainer to this branch or choose a branch-assigned trainer.",
          fingerprint: `trainer:branch:${trainer.id}:${input.branch.id}`,
          conflictStartsAt: input.startsAt.toISOString(),
          conflictEndsAt: input.endsAt.toISOString(),
          conflictingSessionId: null,
          metadata: { branchId: input.branch.id },
        });
      }
    }

    // Qualification & class compatibility
    const isProgramQualified = trainer.qualifiedProgramIds.includes(input.cls.trainingProgramId);
    const isClassEligible = trainer.eligibleClassIds.includes(input.cls.id);
    if (
      (trainer.qualifiedProgramIds.length > 0 || trainer.eligibleClassIds.length > 0) &&
      !isProgramQualified &&
      !isClassEligible
    ) {
      conflicts.push({
        code: "TRAINER_NOT_QUALIFIED",
        resourceType: "trainer",
        resourceId: trainer.id,
        severity: input.settings.trainerConflictWarningPolicy === "warn" ? "warning" : "blocking",
        message: `Trainer "${trainer.name}" does not hold an active qualification for "${input.cls.name}".`,
        suggestedResolution: "Add a program qualification or pick a qualified trainer.",
        fingerprint: `trainer:qualification:${trainer.id}:${input.cls.id}`,
        conflictStartsAt: input.startsAt.toISOString(),
        conflictEndsAt: input.endsAt.toISOString(),
        conflictingSessionId: null,
        metadata: { classId: input.cls.id, programId: input.cls.trainingProgramId },
      });
    }

    // Overlap check (with buffer!) — ALWAYS BLOCKING for data integrity
    for (const ov of trainer.overlappingSessions) {
      if (input.sessionIdToIgnore && ov.sessionId === input.sessionIdToIgnore) continue;
      if (ov.sessionStatus !== "scheduled" && ov.sessionStatus !== "in_progress") continue;
      const ovStart = ov.startsAt.getTime() - ov.trainerBufferMinutes * 60_000;
      const ovEnd = ov.endsAt.getTime() + ov.trainerBufferMinutes * 60_000;
      if (rangesOverlap(trnOccStartMs, trnOccEndMs, ovStart, ovEnd)) {
        const isBufferOnly = !rangesOverlap(startMs, endMs, ov.startsAt.getTime(), ov.endsAt.getTime());
        conflicts.push({
          code: isBufferOnly ? "TRAINER_BUFFER_OVERLAP" : "TRAINER_OVERLAP",
          resourceType: "trainer",
          resourceId: trainer.id,
          severity: "blocking",
          message: isBufferOnly
            ? `Trainer "${trainer.name}" violates buffer time with session "${ov.className ?? ov.sessionId}".`
            : `Trainer "${trainer.name}" is already assigned to overlapping session "${ov.className ?? ov.sessionId}".`,
          suggestedResolution: "Select a different trainer or adjust the session time.",
          fingerprint: `trainer:overlap:${trainer.id}:${ov.sessionId}:${localStart.dateIso}:${localStart.timeHm}`,
          conflictStartsAt: input.startsAt.toISOString(),
          conflictEndsAt: input.endsAt.toISOString(),
          conflictingSessionId: ov.sessionId,
          metadata: { isBufferOnly, trainerBufferMinutes: trnBufMin },
        });
      }
    }

    // Availability & leave check
    if (input.settings.enforceTrainerAvailability && trainer.availabilities.length > 0) {
      const relevant = trainer.availabilities.filter((a) => {
        if (a.branchId && a.branchId !== input.branch.id) return false;
        if (a.effectiveFrom && localStart.dateIso < a.effectiveFrom) return false;
        if (a.effectiveUntil && localStart.dateIso > a.effectiveUntil) return false;
        if (a.specificDate) return a.specificDate === localStart.dateIso;
        return a.dayOfWeek === localStart.dayOfWeek;
      });

      const unavail = relevant.filter((a) => a.availabilityType === "unavailable");
      for (const block of unavail) {
        const bStart = timeStringToMinutes(block.startTime);
        const bEnd = timeStringToMinutes(block.endTime);
        if (rangesOverlap(localStart.minuteOfDay, endMin, bStart, bEnd)) {
          conflicts.push({
            code: "TRAINER_UNAVAILABLE",
            resourceType: "trainer",
            resourceId: trainer.id,
            severity: "blocking",
            message: `Trainer "${trainer.name}" is marked unavailable (${block.startTime}–${block.endTime}) on ${localStart.dateIso}.`,
            suggestedResolution: "Assign another trainer or reschedule around their unavailability.",
            fingerprint: `trainer:unavail:${trainer.id}:${localStart.dateIso}:${block.startTime}`,
            conflictStartsAt: input.startsAt.toISOString(),
            conflictEndsAt: input.endsAt.toISOString(),
            conflictingSessionId: null,
            metadata: { block },
          });
        }
      }

      const availWindows = relevant.filter((a) => a.availabilityType === "available");
      if (availWindows.length > 0) {
        const covered = availWindows.some((w) => {
          const wStart = timeStringToMinutes(w.startTime);
          const wEnd = timeStringToMinutes(w.endTime);
          return localStart.minuteOfDay >= wStart && endMin <= wEnd;
        });
        if (!covered) {
          conflicts.push({
            code: "TRAINER_OUTSIDE_HOURS",
            resourceType: "trainer",
            resourceId: trainer.id,
            severity: input.settings.trainerConflictWarningPolicy === "warn" ? "warning" : "blocking",
            message: `Session (${localStart.timeHm}–${localEnd.timeHm}) falls outside trainer "${trainer.name}" working hours.`,
            suggestedResolution: "Choose a slot within trainer working hours or assign another trainer.",
            fingerprint: `trainer:hours:${trainer.id}:${localStart.dateIso}:${localStart.timeHm}`,
            conflictStartsAt: input.startsAt.toISOString(),
            conflictEndsAt: input.endsAt.toISOString(),
            conflictingSessionId: null,
            metadata: { availableWindows: availWindows },
          });
        }
      }
    }
  }

  // 4. Facility validation & conflicts
  const facilityRequired = input.cls.requiresFacility || input.settings.requireFacilityAssignment;
  if (!input.facility) {
    if (facilityRequired) {
      conflicts.push({
        code: "FACILITY_REQUIRED",
        resourceType: "facility",
        resourceId: null,
        severity: "blocking",
        message: `A facility/room is required for "${input.cls.name}".`,
        suggestedResolution: "Select an active compatible facility at this branch.",
        fingerprint: `facility:required:${localStart.dateIso}:${localStart.timeHm}`,
        conflictStartsAt: input.startsAt.toISOString(),
        conflictEndsAt: input.endsAt.toISOString(),
        conflictingSessionId: null,
        metadata: {},
      });
    }
  } else {
    const fac = input.facility;
    if (fac.branchId !== input.branch.id && !input.settings.allowSharedFacilities) {
      conflicts.push({
        code: "FACILITY_WRONG_BRANCH",
        resourceType: "facility",
        resourceId: fac.id,
        severity: "blocking",
        message: `Facility "${fac.name}" does not belong to branch "${input.branch.name}".`,
        suggestedResolution: "Select a facility located in the selected branch.",
        fingerprint: `facility:branch:${fac.id}:${input.branch.id}`,
        conflictStartsAt: input.startsAt.toISOString(),
        conflictEndsAt: input.endsAt.toISOString(),
        conflictingSessionId: null,
        metadata: {},
      });
    }

    if (fac.status !== "active") {
      conflicts.push({
        code: fac.status === "maintenance" ? "FACILITY_UNDER_MAINTENANCE" : "FACILITY_INACTIVE",
        resourceType: "facility",
        resourceId: fac.id,
        severity: "blocking",
        message: `Facility "${fac.name}" is currently ${fac.status}.`,
        suggestedResolution: "Select an active facility or complete maintenance first.",
        fingerprint: `facility:status:${fac.id}:${fac.status}`,
        conflictStartsAt: input.startsAt.toISOString(),
        conflictEndsAt: input.endsAt.toISOString(),
        conflictingSessionId: null,
        metadata: { status: fac.status },
      });
    }

    if (fac.areaId && fac.areaStatus && fac.areaStatus !== "active") {
      conflicts.push({
        code: "FACILITY_AREA_INACTIVE",
        resourceType: "facility",
        resourceId: fac.areaId,
        severity: "blocking",
        message: `Selected area "${fac.areaName ?? fac.areaId}" is currently ${fac.areaStatus}.`,
        suggestedResolution: "Pick an active area or clear the area selection.",
        fingerprint: `facility:area_status:${fac.areaId}`,
        conflictStartsAt: input.startsAt.toISOString(),
        conflictEndsAt: input.endsAt.toISOString(),
        conflictingSessionId: null,
        metadata: { status: fac.areaStatus },
      });
    }

    // Compatibility: preferred facility type & required equipment
    if (input.settings.enforceFacilityCompatibility) {
      for (const req of input.cls.requiredEquipment) {
        if (req.preferredFacilityTypeId && req.preferredFacilityTypeId !== fac.facilityTypeId) {
          conflicts.push({
            code: "FACILITY_TYPE_MISMATCH",
            resourceType: "facility",
            resourceId: fac.id,
            severity: "warning",
            message: `Facility "${fac.name}" does not match the preferred facility type for "${input.cls.name}".`,
            suggestedResolution: "Choose a matching facility type or verify room suitability.",
            fingerprint: `facility:type:${fac.id}:${req.preferredFacilityTypeId}`,
            conflictStartsAt: input.startsAt.toISOString(),
            conflictEndsAt: input.endsAt.toISOString(),
            conflictingSessionId: null,
            metadata: { preferredFacilityTypeId: req.preferredFacilityTypeId },
          });
        }
        const availQty = fac.equipmentByCategory[req.equipmentCategoryId] ?? 0;
        if (availQty < req.minQuantity) {
          conflicts.push({
            code: "EQUIPMENT_SHORTAGE",
            resourceType: "equipment",
            resourceId: fac.id,
            severity: "warning",
            message: `Facility "${fac.name}" has ${availQty} of required ${req.minQuantity} ${req.equipmentCategoryName ?? "equipment item(s)"}.`,
            suggestedResolution: "Move to a better-equipped facility or confirm equipment availability.",
            fingerprint: `equipment:shortage:${fac.id}:${req.equipmentCategoryId}:${localStart.dateIso}`,
            conflictStartsAt: input.startsAt.toISOString(),
            conflictEndsAt: input.endsAt.toISOString(),
            conflictingSessionId: null,
            metadata: { available: availQty, required: req.minQuantity },
          });
        }
      }
    }

    // Facility availability blocks
    for (const block of fac.availabilityBlocks) {
      if (block.availabilityType === "available") continue;
      if (rangesOverlap(occStartMs, occEndMs, block.startsAt.getTime(), block.endsAt.getTime())) {
        conflicts.push({
          code: block.availabilityType === "maintenance" ? "FACILITY_MAINTENANCE_BLOCK" : "FACILITY_BLOCKED",
          resourceType: "facility",
          resourceId: fac.id,
          severity: "blocking",
          message: `Facility "${fac.name}" is ${block.availabilityType} during this time${block.reason ? ` (${block.reason})` : ""}.`,
          suggestedResolution: "Choose another facility or reschedule outside the blocked window.",
          fingerprint: `facility:block:${fac.id}:${block.startsAt.toISOString()}`,
          conflictStartsAt: input.startsAt.toISOString(),
          conflictEndsAt: input.endsAt.toISOString(),
          conflictingSessionId: null,
          metadata: { availabilityType: block.availabilityType, reason: block.reason },
        });
      }
    }

    // Facility maintenance windows
    if (input.settings.enforceFacilityMaintenance) {
      for (const m of fac.maintenanceWindows) {
        if (m.status === "completed" || m.status === "cancelled") continue;
        const mEnd = m.endsAt ? m.endsAt.getTime() : m.startsAt.getTime() + 86_400_000;
        if (rangesOverlap(occStartMs, occEndMs, m.startsAt.getTime(), mEnd)) {
          conflicts.push({
            code: "FACILITY_MAINTENANCE_WINDOW",
            resourceType: "facility",
            resourceId: fac.id,
            severity: "blocking",
            message: `Facility "${fac.name}" has scheduled maintenance "${m.title}" overlapping this session.`,
            suggestedResolution: "Select another room or reschedule after maintenance.",
            fingerprint: `facility:maint:${m.id}:${localStart.dateIso}`,
            conflictStartsAt: input.startsAt.toISOString(),
            conflictEndsAt: input.endsAt.toISOString(),
            conflictingSessionId: null,
            metadata: { maintenanceId: m.id, title: m.title },
          });
        }
      }
    }

    // Overlapping sessions (including setup + cleanup buffers!) — ALWAYS BLOCKING
    for (const ov of fac.overlappingSessions) {
      if (input.sessionIdToIgnore && ov.id === input.sessionIdToIgnore) continue;
      if (ov.status !== "scheduled" && ov.status !== "in_progress") continue;
      const ovStart = ov.startsAt.getTime() - ov.setupBufferMinutes * 60_000;
      const ovEnd = ov.endsAt.getTime() + ov.cleanupBufferMinutes * 60_000;
      if (rangesOverlap(occStartMs, occEndMs, ovStart, ovEnd)) {
        const isBufferOnly = !rangesOverlap(startMs, endMs, ov.startsAt.getTime(), ov.endsAt.getTime());
        conflicts.push({
          code: isBufferOnly ? "FACILITY_BUFFER_OVERLAP" : "FACILITY_OVERLAP",
          resourceType: "facility",
          resourceId: fac.id,
          severity: "blocking",
          message: isBufferOnly
            ? `Facility "${fac.name}" setup/cleanup buffer overlaps session "${ov.className ?? ov.id}".`
            : `Facility "${fac.name}" is already reserved by session "${ov.className ?? ov.id}".`,
          suggestedResolution: "Choose another facility or adjust session time.",
          fingerprint: `facility:overlap:${fac.id}:${ov.id}:${localStart.dateIso}:${localStart.timeHm}`,
          conflictStartsAt: input.startsAt.toISOString(),
          conflictEndsAt: input.endsAt.toISOString(),
          conflictingSessionId: ov.id,
          metadata: { isBufferOnly, setupBufferMinutes: setupMin, cleanupBufferMinutes: cleanupMin },
        });
      }
    }
  }

  // 5. Capacity validation
  const capRes = validateSessionCapacity({
    requestedCapacity: input.capacity,
    minCapacity: input.minCapacity ?? input.cls.minCapacity,
    classMaxCapacity: input.cls.maxCapacity,
    facilityCapacity: input.facility?.capacity ?? null,
    areaCapacity: input.facility?.areaCapacity ?? null,
    confirmedBookingsCount: input.confirmedBookingsCount ?? 0,
    settings: input.settings,
  });
  conflicts.push(...capRes.conflicts);

  return {
    conflicts,
    hasBlocking: conflicts.some((c) => c.severity === "blocking"),
    hasWarning: conflicts.some((c) => c.severity === "warning"),
  };
}

export function buildHorizonWindow(
  branchToday: string,
  seriesStartDate: string,
  seriesEndDate: string | null,
  horizonDays: number,
): { windowStart: string; windowEnd: string } {
  const windowStart = seriesStartDate > branchToday ? seriesStartDate : branchToday;
  let windowEnd = addDaysToIsoDate(branchToday, Math.max(1, horizonDays));
  if (seriesEndDate && seriesEndDate < windowEnd) windowEnd = seriesEndDate;
  if (windowEnd < windowStart) windowEnd = windowStart;
  return { windowStart, windowEnd };
}
