import type { BookingAvailability, SeriesStatus, SessionLifecycleStatus } from "./types";

const SESSION_TRANSITIONS: Record<SessionLifecycleStatus, readonly SessionLifecycleStatus[]> = {
  draft: ["scheduled", "cancelled"],
  scheduled: ["in_progress", "cancelled"],
  in_progress: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

const SERIES_TRANSITIONS: Record<SeriesStatus, readonly SeriesStatus[]> = {
  draft: ["active", "cancelled"],
  active: ["paused", "cancelled"],
  paused: ["active", "cancelled"],
  cancelled: [],
};

export function canTransitionSessionStatus(
  from: SessionLifecycleStatus,
  to: SessionLifecycleStatus,
): boolean {
  if (from === to) return true;
  return SESSION_TRANSITIONS[from].includes(to);
}

export function assertValidSessionTransition(
  from: SessionLifecycleStatus,
  to: SessionLifecycleStatus,
): void {
  if (!canTransitionSessionStatus(from, to)) {
    throw new Error(`Invalid session status transition: ${from} -> ${to}`);
  }
}

export function isSessionEditable(status: SessionLifecycleStatus): boolean {
  return status === "draft" || status === "scheduled";
}

export function isSessionHistorical(status: SessionLifecycleStatus, endsAt: Date, now: Date = new Date()): boolean {
  if (status === "completed") return true;
  return endsAt.getTime() <= now.getTime() && status !== "draft";
}

export function canTransitionSeriesStatus(from: SeriesStatus, to: SeriesStatus): boolean {
  if (from === to) return true;
  return SERIES_TRANSITIONS[from].includes(to);
}

export function assertValidSeriesTransition(from: SeriesStatus, to: SeriesStatus): void {
  if (!canTransitionSeriesTransition(from, to)) {
    throw new Error(`Invalid schedule series transition: ${from} -> ${to}`);
  }
}

/**
 * Computes the decoupled booking availability state for a session.
 * Cancelled, completed, in-progress, and draft sessions never accept new bookings.
 */
export function resolveBookingAvailability(params: {
  sessionStatus: SessionLifecycleStatus;
  startsAt: Date;
  capacity: number;
  bookedCount: number;
  bookingOpenMinutesBefore: number;
  bookingCloseMinutesBefore: number;
  now?: Date;
}): BookingAvailability {
  const now = params.now ?? new Date();
  if (
    params.sessionStatus === "cancelled" ||
    params.sessionStatus === "completed" ||
    params.sessionStatus === "in_progress"
  ) {
    return "closed";
  }
  if (params.sessionStatus === "draft") {
    return "not_open";
  }
  const openAtMs = params.startsAt.getTime() - params.bookingOpenMinutesBefore * 60_000;
  const closeAtMs = params.startsAt.getTime() - params.bookingCloseMinutesBefore * 60_000;
  const nowMs = now.getTime();
  if (nowMs < openAtMs) return "not_open";
  if (nowMs >= closeAtMs) return "closed";
  if (params.bookedCount >= params.capacity) return "closed";
  return "open";
}

export function computeEndTimeFromStartAndDuration(startsAt: Date, durationMinutes: number): Date {
  if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) {
    throw new Error("Duration must be greater than zero minutes.");
  }
  return new Date(startsAt.getTime() + Math.trunc(durationMinutes) * 60_000);
}
