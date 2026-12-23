import type { Prisma, PrismaClient } from "@/server/db/generated/prisma/client";
import {
  evaluateSchedulingConflicts,
  type BranchSnapshot,
  type ClassSnapshot,
  type FacilitySnapshot,
  type TrainerSnapshot,
} from "./conflicts";
import { dateToIsoDate, dbTimeToHm } from "./timezone";
import type {
  BranchClosureType,
  EffectiveSchedulingSettings,
  SchedulingConflict,
  SessionLifecycleStatus,
  TrainerAssignmentRole,
} from "./types";

type DbLike = PrismaClient | Prisma.TransactionClient;

export async function loadBranchSnapshot(
  db: DbLike,
  organizationId: string,
  branchId: string,
  windowStartIso: string,
  windowEndIso: string,
): Promise<BranchSnapshot | null> {
  const branch = await db.branches.findFirst({
    where: { organization_id: organizationId, id: branchId },
    include: {
      branch_closures: {
        where: {
          status: "active",
          OR: [
            { is_recurring_yearly: true },
            {
              start_date: { lte: new Date(`${windowEndIso}T23:59:59Z`) },
              end_date: { gte: new Date(`${windowStartIso}T00:00:00Z`) },
            },
          ],
        },
      },
    },
  });

  if (!branch) return null;

  return {
    id: branch.id,
    name: branch.name,
    timezone: branch.timezone || "UTC",
    status: branch.status,
    operatingHours: (branch.operating_hours ?? {}) as BranchSnapshot["operatingHours"],
    closures: branch.branch_closures.map((c) => ({
      id: c.id,
      closureType: c.closure_type as BranchClosureType,
      title: c.title,
      startDate: dateToIsoDate(c.start_date),
      endDate: dateToIsoDate(c.end_date),
      isFullDay: c.is_full_day,
      specialOpenTime: c.special_open_time ? dbTimeToHm(c.special_open_time) : null,
      specialCloseTime: c.special_close_time ? dbTimeToHm(c.special_close_time) : null,
      isRecurringYearly: c.is_recurring_yearly,
    })),
  };
}

export async function loadClassSnapshot(
  db: DbLike,
  organizationId: string,
  classId: string,
): Promise<ClassSnapshot | null> {
  const cls = await db.classes.findFirst({
    where: { organization_id: organizationId, id: classId },
    include: {
      class_required_equipment: {
        include: {
          equipment_categories: { select: { name: true } },
        },
      },
    },
  });
  if (!cls) return null;

  return {
    id: cls.id,
    name: cls.name,
    trainingProgramId: cls.training_program_id,
    maxCapacity: cls.max_capacity,
    minCapacity: cls.min_capacity,
    requiresFacility: cls.requires_facility,
    requiredEquipment: cls.class_required_equipment.map((eq) => ({
      equipmentCategoryId: eq.equipment_category_id,
      equipmentCategoryName: eq.equipment_categories.name,
      minQuantity: eq.min_quantity,
      preferredFacilityTypeId: eq.preferred_facility_type_id,
    })),
  };
}

export async function loadFacilitySnapshot(
  db: DbLike,
  organizationId: string,
  facilityId: string,
  areaId: string | null | undefined,
  rangeStart: Date,
  rangeEnd: Date,
): Promise<FacilitySnapshot | null> {
  const fac = await db.facilities.findFirst({
    where: { organization_id: organizationId, id: facilityId },
    include: {
      facility_areas: areaId ? { where: { id: areaId } } : false,
      facility_availabilities: {
        where: {
          starts_at: { lt: rangeEnd },
          ends_at: { gt: rangeStart },
        },
      },
      equipment_maintenance: {
        where: {
          status: { in: ["requested", "scheduled", "in_progress"] },
          starts_at: { lt: rangeEnd },
          OR: [{ ends_at: null }, { ends_at: { gt: rangeStart } }],
        },
      },
      facility_equipment: {
        where: {
          archived_at: null,
          operational_status: "operational",
        },
        select: { category_id: true },
      },
      class_sessions: {
        where: {
          status: { in: ["scheduled", "in_progress"] },
          starts_at: { lt: new Date(rangeEnd.getTime() + 4 * 3_600_000) },
          ends_at: { gt: new Date(rangeStart.getTime() - 4 * 3_600_000) },
        },
        include: { classes: { select: { name: true } } },
      },
    },
  });

  if (!fac) return null;
  const area = areaId && Array.isArray(fac.facility_areas) ? fac.facility_areas[0] ?? null : null;

  const equipmentByCategory: Record<string, number> = {};
  for (const eq of fac.facility_equipment) {
    equipmentByCategory[eq.category_id] = (equipmentByCategory[eq.category_id] ?? 0) + 1;
  }

  return {
    id: fac.id,
    name: fac.name,
    branchId: fac.branch_id,
    facilityTypeId: fac.facility_type_id,
    capacity: fac.capacity,
    status: fac.status,
    openingHours: (fac.opening_hours ?? {}) as FacilitySnapshot["openingHours"],
    areaId: area?.id ?? null,
    areaName: area?.name ?? null,
    areaCapacity: area?.capacity ?? null,
    areaStatus: area?.status ?? null,
    availabilityBlocks: fac.facility_availabilities.map((a) => ({
      startsAt: a.starts_at,
      endsAt: a.ends_at,
      availabilityType: a.availability_type as "available" | "blocked" | "maintenance",
      reason: a.reason,
    })),
    maintenanceWindows: fac.equipment_maintenance.map((m) => ({
      id: m.id,
      title: m.title,
      startsAt: m.starts_at,
      endsAt: m.ends_at,
      status: m.status,
    })),
    equipmentByCategory,
    overlappingSessions: fac.class_sessions.map((s) => ({
      id: s.id,
      startsAt: s.starts_at,
      endsAt: s.ends_at,
      setupBufferMinutes: s.setup_buffer_minutes,
      cleanupBufferMinutes: s.cleanup_buffer_minutes,
      facilityId: s.facility_id,
      status: s.status as SessionLifecycleStatus,
      className: s.classes.name,
    })),
  };
}

export async function loadTrainerSnapshots(
  db: DbLike,
  organizationId: string,
  trainerIds: string[],
  rangeStart: Date,
  rangeEnd: Date,
): Promise<Map<string, TrainerSnapshot>> {
  const uniqueIds = Array.from(new Set(trainerIds));
  if (uniqueIds.length === 0) return new Map();

  const rows = await db.trainers.findMany({
    where: {
      organization_id: organizationId,
      id: { in: uniqueIds },
    },
    include: {
      employees: {
        include: { app_users: { select: { full_name: true } } },
      },
      trainer_branch_assignments: {
        where: { status: "active" },
        select: { branch_id: true },
      },
      trainer_program_qualifications: {
        where: { status: "active" },
        select: { program_id: true, expires_at: true },
      },
      class_trainers: {
        select: { class_id: true },
      },
      trainer_availabilities: true,
      class_session_trainers: {
        where: {
          session_status: { in: ["scheduled", "in_progress"] },
          starts_at: { lt: new Date(rangeEnd.getTime() + 4 * 3_600_000) },
          ends_at: { gt: new Date(rangeStart.getTime() - 4 * 3_600_000) },
        },
        include: {
          class_sessions: {
            include: { classes: { select: { name: true } } },
          },
        },
      },
    },
  });

  const nowMs = Date.now();
  const map = new Map<string, TrainerSnapshot>();
  for (const t of rows) {
    const name =
      t.employees.app_users?.full_name ?? t.employees.employee_number ?? t.id.slice(0, 8);
    map.set(t.id, {
      id: t.id,
      name,
      status: t.status,
      activeBranchIds: t.trainer_branch_assignments.map((ba) => ba.branch_id),
      qualifiedProgramIds: t.trainer_program_qualifications
        .filter((q) => !q.expires_at || q.expires_at.getTime() > nowMs)
        .map((q) => q.program_id),
      eligibleClassIds: t.class_trainers.map((ct) => ct.class_id),
      availabilities: t.trainer_availabilities.map((a) => ({
        branchId: a.branch_id,
        dayOfWeek: a.day_of_week,
        specificDate: a.specific_date ? dateToIsoDate(a.specific_date) : null,
        startTime: dbTimeToHm(a.start_time),
        endTime: dbTimeToHm(a.end_time),
        availabilityType: a.availability_type as "available" | "unavailable",
        effectiveFrom: a.effective_from ? dateToIsoDate(a.effective_from) : null,
        effectiveUntil: a.effective_until ? dateToIsoDate(a.effective_until) : null,
      })),
      overlappingSessions: t.class_session_trainers.map((cst) => ({
        sessionId: cst.session_id,
        trainerId: cst.trainer_id,
        startsAt: cst.starts_at,
        endsAt: cst.ends_at,
        trainerBufferMinutes: cst.trainer_buffer_minutes,
        sessionStatus: cst.session_status as SessionLifecycleStatus,
        className: cst.class_sessions.classes.name,
      })),
    });
  }
  return map;
}

export async function persistConflicts(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    branchId: string;
    scheduleId?: string | null;
    sessionId?: string | null;
    conflicts: SchedulingConflict[];
    responsibleUserId?: string | null;
  },
): Promise<number> {
  let created = 0;
  for (const c of params.conflicts) {
    const existing = await tx.class_schedule_conflicts.findFirst({
      where: {
        organization_id: params.organizationId,
        fingerprint: c.fingerprint,
        status: { in: ["open", "acknowledged"] },
      },
      select: { id: true },
    });
    if (existing) continue;

    await tx.class_schedule_conflicts.create({
      data: {
        organization_id: params.organizationId,
        branch_id: params.branchId,
        schedule_id: params.scheduleId ?? null,
        session_id: params.sessionId ?? null,
        conflicting_session_id: c.conflictingSessionId,
        resource_type: c.resourceType,
        resource_id: c.resourceId,
        conflict_code: c.code,
        severity: c.severity,
        status: "open",
        fingerprint: c.fingerprint,
        message: c.message,
        suggested_resolution: c.suggestedResolution,
        conflict_starts_at: c.conflictStartsAt ? new Date(c.conflictStartsAt) : null,
        conflict_ends_at: c.conflictEndsAt ? new Date(c.conflictEndsAt) : null,
        metadata: c.metadata as Prisma.InputJsonValue,
        responsible_user_id: params.responsibleUserId ?? null,
      },
    });
    created += 1;
  }
  return created;
}

export async function checkSingleSlotConflicts(
  db: DbLike,
  params: {
    organizationId: string;
    branchId: string;
    classId: string;
    facilityId: string | null;
    areaId?: string | null;
    trainers: Array<{ trainerId: string; role: TrainerAssignmentRole }>;
    startsAt: Date;
    endsAt: Date;
    capacity: number;
    minCapacity?: number;
    confirmedBookingsCount?: number;
    sessionIdToIgnore?: string | null;
    dstIssue?: "none" | "non_existent_local_time" | "ambiguous_local_time";
    settings: EffectiveSchedulingSettings;
  },
) {
  const startIso = dateToIsoDate(new Date(params.startsAt.getTime() - 86_400_000));
  const endIso = dateToIsoDate(new Date(params.endsAt.getTime() + 86_400_000));

  const [branch, cls, facility, trainerMap] = await Promise.all([
    loadBranchSnapshot(db, params.organizationId, params.branchId, startIso, endIso),
    loadClassSnapshot(db, params.organizationId, params.classId),
    params.facilityId
      ? loadFacilitySnapshot(db, params.organizationId, params.facilityId, params.areaId, params.startsAt, params.endsAt)
      : Promise.resolve(null),
    loadTrainerSnapshots(
      db,
      params.organizationId,
      params.trainers.map((t) => t.trainerId),
      params.startsAt,
      params.endsAt,
    ),
  ]);

  if (!branch) throw new Error("Branch not found in organization.");
  if (!cls) throw new Error("Class not found in organization.");

  const resolvedTrainers = params.trainers
    .map((t) => {
      const snap = trainerMap.get(t.trainerId);
      return snap ? { snapshot: snap, role: t.role } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  return evaluateSchedulingConflicts({
    sessionIdToIgnore: params.sessionIdToIgnore ?? null,
    startsAt: params.startsAt,
    endsAt: params.endsAt,
    capacity: params.capacity,
    minCapacity: params.minCapacity,
    confirmedBookingsCount: params.confirmedBookingsCount ?? 0,
    dstIssue: params.dstIssue ?? "none",
    branch,
    cls,
    facility,
    trainers: resolvedTrainers,
    settings: params.settings,
  });
}

/**
 * Acquires deterministic PostgreSQL advisory transaction locks to prevent lock-order
 * deadlocks during concurrent scheduling writes.
 */
export async function acquireSchedulingLocks(
  tx: Prisma.TransactionClient,
  organizationId: string,
  facilityId: string | null,
  trainerIds: string[],
  sessionId?: string | null,
): Promise<void> {
  const keys: string[] = [];
  if (facilityId) keys.push(`sched:fac:${organizationId}:${facilityId}`);
  for (const tid of Array.from(new Set(trainerIds)).sort()) {
    keys.push(`sched:trn:${organizationId}:${tid}`);
  }
  if (sessionId) keys.push(`sched:sess:${organizationId}:${sessionId}`);
  keys.sort();

  for (const key of keys) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  }
}

export function mapPgSchedulingError(err: unknown): { isOverlap: boolean; isUnique: boolean; message: string } | null {
  const e = err as { code?: string; meta?: { code?: string; message?: string }; message?: string };
  const pgCode = e?.meta?.code ?? e?.code;
  const rawMsg = `${e?.meta?.message ?? ""} ${e?.message ?? ""}`;
  if (pgCode === "23P01" || rawMsg.includes("ex_class_sessions_facility_no_overlap") || rawMsg.includes("ex_class_session_trainers_no_overlap")) {
    const isTrainer = rawMsg.includes("ex_class_session_trainers_no_overlap");
    return {
      isOverlap: true,
      isUnique: false,
      message: isTrainer
        ? "Trainer has an overlapping session (including buffer time). Concurrent double-booking prevented."
        : "Facility is already reserved during this time window (including setup/cleanup buffer). Concurrent double-booking prevented.",
    };
  }
  if (pgCode === "23505" && rawMsg.includes("uq_class_sessions_schedule_occurrence")) {
    return {
      isOverlap: false,
      isUnique: true,
      message: "Occurrence already exists for this schedule series.",
    };
  }
  return null;
}
