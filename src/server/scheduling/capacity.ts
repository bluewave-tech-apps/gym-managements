import type { EffectiveSchedulingSettings, SchedulingConflict } from "./types";

export interface CapacityValidationInput {
  requestedCapacity: number;
  minCapacity?: number;
  classMaxCapacity: number;
  facilityCapacity?: number | null;
  areaCapacity?: number | null;
  confirmedBookingsCount?: number;
  settings: EffectiveSchedulingSettings;
}

export interface CapacityValidationResult {
  valid: boolean;
  requiresApproval: boolean;
  requiresOverridePermission: boolean;
  effectiveLimit: number;
  conflicts: SchedulingConflict[];
}

export function validateSessionCapacity(input: CapacityValidationInput): CapacityValidationResult {
  const conflicts: SchedulingConflict[] = [];
  const minCap = input.minCapacity ?? 1;
  const confirmed = input.confirmedBookingsCount ?? 0;

  if (!Number.isInteger(input.requestedCapacity) || input.requestedCapacity <= 0) {
    conflicts.push({
      code: "CAPACITY_INVALID",
      resourceType: "capacity",
      resourceId: null,
      severity: "blocking",
      message: "Session capacity must be a positive whole number.",
      suggestedResolution: "Set a capacity of at least 1.",
      fingerprint: "capacity:invalid",
      conflictStartsAt: null,
      conflictEndsAt: null,
      conflictingSessionId: null,
      metadata: { requestedCapacity: input.requestedCapacity },
    });
  }

  if (input.requestedCapacity < minCap) {
    conflicts.push({
      code: "CAPACITY_BELOW_MIN",
      resourceType: "capacity",
      resourceId: null,
      severity: "blocking",
      message: `Session capacity (${input.requestedCapacity}) cannot be below minimum capacity (${minCap}).`,
      suggestedResolution: `Increase capacity to at least ${minCap} or adjust minimum capacity.`,
      fingerprint: `capacity:below_min:${minCap}`,
      conflictStartsAt: null,
      conflictEndsAt: null,
      conflictingSessionId: null,
      metadata: { requestedCapacity: input.requestedCapacity, minCapacity: minCap },
    });
  }

  if (input.settings.preventCapacityBelowBookings && input.requestedCapacity < confirmed) {
    conflicts.push({
      code: "CAPACITY_BELOW_BOOKINGS",
      resourceType: "capacity",
      resourceId: null,
      severity: "blocking",
      message: `Cannot reduce capacity to ${input.requestedCapacity} because ${confirmed} confirmed booking(s) already exist.`,
      suggestedResolution: `Keep capacity at or above ${confirmed}, or coordinate cancellations via the Class Booking Module.`,
      fingerprint: `capacity:below_bookings:${confirmed}`,
      conflictStartsAt: null,
      conflictEndsAt: null,
      conflictingSessionId: null,
      metadata: { requestedCapacity: input.requestedCapacity, confirmedBookingsCount: confirmed },
    });
  }

  const limits: Array<{ label: string; value: number }> = [
    { label: "class maximum", value: input.classMaxCapacity },
  ];
  if (input.settings.enforceFacilityCapacity && input.facilityCapacity != null) {
    limits.push({ label: "facility", value: input.facilityCapacity });
  }
  if (input.settings.enforceFacilityCapacity && input.areaCapacity != null) {
    limits.push({ label: "facility area", value: input.areaCapacity });
  }
  const effectiveLimit = Math.min(...limits.map((l) => l.value));

  let requiresApproval = false;
  let requiresOverridePermission = false;

  if (input.requestedCapacity > effectiveLimit) {
    const exceeded = limits
      .filter((l) => input.requestedCapacity > l.value)
      .map((l) => `${l.label} (${l.value})`)
      .join(", ");

    if (input.settings.maxCapacityOverridePolicy === "block") {
      conflicts.push({
        code: "CAPACITY_EXCEEDS_LIMIT",
        resourceType: "capacity",
        resourceId: null,
        severity: "blocking",
        message: `Session capacity (${input.requestedCapacity}) exceeds ${exceeded}.`,
        suggestedResolution: `Reduce capacity to ${effectiveLimit} or lower, or choose a larger facility.`,
        fingerprint: `capacity:exceeds:${effectiveLimit}`,
        conflictStartsAt: null,
        conflictEndsAt: null,
        conflictingSessionId: null,
        metadata: { requestedCapacity: input.requestedCapacity, effectiveLimit, exceeded },
      });
    } else if (input.settings.maxCapacityOverridePolicy === "require_approval") {
      requiresApproval = true;
      conflicts.push({
        code: "CAPACITY_OVERRIDE_REQUIRES_APPROVAL",
        resourceType: "capacity",
        resourceId: null,
        severity: "warning",
        message: `Session capacity (${input.requestedCapacity}) exceeds ${exceeded} and requires approval.`,
        suggestedResolution: `Reduce capacity to ${effectiveLimit} or submit for capacity override approval.`,
        fingerprint: `capacity:override_approval:${effectiveLimit}`,
        conflictStartsAt: null,
        conflictEndsAt: null,
        conflictingSessionId: null,
        metadata: { requestedCapacity: input.requestedCapacity, effectiveLimit, exceeded },
      });
    } else {
      requiresOverridePermission = true;
      if (input.settings.requireCapacityOverrideApproval) requiresApproval = true;
      conflicts.push({
        code: "CAPACITY_OVERRIDE_WARNING",
        resourceType: "capacity",
        resourceId: null,
        severity: "warning",
        message: `Session capacity (${input.requestedCapacity}) exceeds ${exceeded}. Override permission required.`,
        suggestedResolution: `Reduce capacity to ${effectiveLimit} or confirm override with permission.`,
        fingerprint: `capacity:override_warn:${effectiveLimit}`,
        conflictStartsAt: null,
        conflictEndsAt: null,
        conflictingSessionId: null,
        metadata: { requestedCapacity: input.requestedCapacity, effectiveLimit, exceeded },
      });
    }
  }

  return {
    valid: !conflicts.some((c) => c.severity === "blocking"),
    requiresApproval,
    requiresOverridePermission,
    effectiveLimit,
    conflicts,
  };
}
