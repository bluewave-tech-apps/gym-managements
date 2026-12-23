import type { Prisma } from "@/server/db/generated/prisma/client";
import type {
  BookingAvailability,
  SessionLifecycleStatus,
  SessionType,
  TrainerAssignmentRole,
} from "./types";

export interface InsertClassSessionParams {
  organizationId: string;
  branchId: string;
  classId: string;
  scheduleId: string | null;
  occurrenceDate: string; // YYYY-MM-DD
  originalOccurrenceKey: string | null;
  facilityId: string | null;
  areaId: string | null;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  durationMinutes: number;
  capacity: number;
  minCapacity: number;
  sessionType: SessionType;
  replacedSessionId?: string | null;
  status: SessionLifecycleStatus;
  bookingAvailability: BookingAvailability;
  setupBufferMinutes: number;
  cleanupBufferMinutes: number;
  notes?: string | null;
  createdBy: string | null;
  updatedBy: string | null;
}

/**
 * Inserts into `public.class_sessions` via parameterized SQL so `occupied_range`
 * (`Unsupported("tstzrange") NOT NULL`) is computed by the DB trigger cleanly
 * while keeping the strict `NOT NULL` constraint intact.
 */
export async function insertClassSession(
  tx: Prisma.TransactionClient,
  p: InsertClassSessionParams,
): Promise<{ id: string; status: SessionLifecycleStatus }> {
  const rows = await tx.$queryRaw<Array<{ id: string; status: SessionLifecycleStatus }>>`
    INSERT INTO public.class_sessions (
      organization_id,
      branch_id,
      class_id,
      schedule_id,
      occurrence_date,
      original_occurrence_key,
      facility_id,
      area_id,
      starts_at,
      ends_at,
      timezone,
      duration_minutes,
      capacity,
      min_capacity,
      session_type,
      replaced_session_id,
      status,
      booking_availability,
      setup_buffer_minutes,
      cleanup_buffer_minutes,
      notes,
      created_by,
      updated_by
    ) VALUES (
      ${p.organizationId}::uuid,
      ${p.branchId}::uuid,
      ${p.classId}::uuid,
      ${p.scheduleId}::uuid,
      ${p.occurrenceDate}::date,
      ${p.originalOccurrenceKey}::text,
      ${p.facilityId}::uuid,
      ${p.areaId}::uuid,
      ${p.startsAt.toISOString()}::timestamptz,
      ${p.endsAt.toISOString()}::timestamptz,
      ${p.timezone}::text,
      ${p.durationMinutes}::integer,
      ${p.capacity}::integer,
      ${p.minCapacity}::integer,
      ${p.sessionType}::text,
      ${p.replacedSessionId ?? null}::uuid,
      ${p.status}::text,
      ${p.bookingAvailability}::text,
      ${p.setupBufferMinutes}::integer,
      ${p.cleanupBufferMinutes}::integer,
      ${p.notes ?? null}::text,
      ${p.createdBy}::uuid,
      ${p.updatedBy}::uuid
    )
    RETURNING id, status
  `;
  const row = rows[0];
  if (!row) throw new Error("Failed to insert class session.");
  return row;
}

export interface InsertClassSessionTrainerParams {
  organizationId: string;
  sessionId: string;
  trainerId: string;
  role: TrainerAssignmentRole;
  startsAt: Date;
  endsAt: Date;
  sessionStatus: SessionLifecycleStatus;
  trainerBufferMinutes: number;
  assignedBy: string | null;
}

/**
 * Inserts into `public.class_session_trainers` via parameterized SQL so `occupied_range`
 * (`Unsupported("tstzrange") NOT NULL`) is computed by the DB trigger cleanly.
 */
export async function insertClassSessionTrainer(
  tx: Prisma.TransactionClient,
  p: InsertClassSessionTrainerParams,
): Promise<{ id: string }> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    INSERT INTO public.class_session_trainers (
      organization_id,
      session_id,
      trainer_id,
      role,
      starts_at,
      ends_at,
      session_status,
      trainer_buffer_minutes,
      assigned_by
    ) VALUES (
      ${p.organizationId}::uuid,
      ${p.sessionId}::uuid,
      ${p.trainerId}::uuid,
      ${p.role}::text,
      ${p.startsAt.toISOString()}::timestamptz,
      ${p.endsAt.toISOString()}::timestamptz,
      ${p.sessionStatus}::text,
      ${p.trainerBufferMinutes}::integer,
      ${p.assignedBy}::uuid
    )
    RETURNING id
  `;
  const row = rows[0];
  if (!row) throw new Error("Failed to assign trainer to session.");
  return row;
}
