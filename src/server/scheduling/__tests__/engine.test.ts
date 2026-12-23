// @vitest-environment node
import { describe, expect, it } from "vitest";
import { evaluateSchedulingConflicts } from "../conflicts";
import { mergeSchedulingSettings, assertNoOrgLockedOverridesOnBranch } from "../settings";
import {
  assertValidSessionTransition,
  canTransitionSessionStatus,
  resolveBookingAvailability,
} from "../lifecycle";
import { resolveModificationScope } from "../modification-scope";

const baseSettings = mergeSchedulingSettings("org-1", null, null, null);

const baseBranch = {
  id: "br-1",
  name: "HQ",
  timezone: "UTC",
  status: "active",
  operatingHours: { mon: { open: "08:00", close: "22:00" } },
  closures: [],
};

const baseClass = {
  id: "cls-1",
  name: "Yoga Flow",
  trainingProgramId: "prg-1",
  maxCapacity: 20,
  minCapacity: 1,
  requiresFacility: true,
  requiredEquipment: [],
};

const baseFacility = {
  id: "fac-1",
  name: "Studio A",
  branchId: "br-1",
  facilityTypeId: "ft-1",
  capacity: 20,
  status: "active",
  openingHours: {},
  availabilityBlocks: [],
  maintenanceWindows: [],
  equipmentByCategory: {},
  overlappingSessions: [],
};

const baseTrainer = {
  id: "trn-1",
  name: "Coach Ali",
  status: "active",
  activeBranchIds: ["br-1"],
  qualifiedProgramIds: ["prg-1"],
  eligibleClassIds: ["cls-1"],
  availabilities: [],
  overlappingSessions: [],
};

describe("conflict detection, capacity, lifecycle & scope", () => {
  it("detects trainer and facility overlaps including buffer margins as blocking", () => {
    const start = new Date("2026-05-04T10:00:00Z"); // Monday
    const end = new Date("2026-05-04T11:00:00Z");
    const res = evaluateSchedulingConflicts({
      startsAt: start,
      endsAt: end,
      capacity: 15,
      setupBufferMinutes: 15,
      cleanupBufferMinutes: 15,
      trainerBufferMinutes: 10,
      branch: baseBranch,
      cls: baseClass,
      facility: {
        ...baseFacility,
        overlappingSessions: [
          {
            id: "sess-prev",
            startsAt: new Date("2026-05-04T08:45:00Z"),
            endsAt: new Date("2026-05-04T09:45:00Z"),
            setupBufferMinutes: 0,
            cleanupBufferMinutes: 10, // ends 09:55 vs new occupied starts 09:45 -> buffer overlap!
            facilityId: "fac-1",
            status: "scheduled",
            className: "Pilates",
          },
        ],
      },
      trainers: [
        {
          role: "lead",
          snapshot: {
            ...baseTrainer,
            overlappingSessions: [
              {
                sessionId: "sess-prev",
                trainerId: "trn-1",
                startsAt: new Date("2026-05-04T09:00:00Z"),
                endsAt: new Date("2026-05-04T09:55:00Z"),
                trainerBufferMinutes: 10,
                sessionStatus: "scheduled",
                className: "Pilates",
              },
            ],
          },
        },
      ],
      settings: baseSettings,
    });
    expect(res.hasBlocking).toBe(true);
    const codes = res.conflicts.map((c) => c.code);
    expect(codes).toContain("FACILITY_BUFFER_OVERLAP");
    expect(codes).toContain("TRAINER_BUFFER_OVERLAP");
  });

  it("blocks scheduling on branch holiday closures and prevents capacity below bookings", () => {
    const res = evaluateSchedulingConflicts({
      startsAt: new Date("2026-05-04T10:00:00Z"),
      endsAt: new Date("2026-05-04T11:00:00Z"),
      capacity: 3,
      confirmedBookingsCount: 5,
      branch: {
        ...baseBranch,
        closures: [
          {
            id: "cl-1",
            closureType: "holiday",
            title: "National Holiday",
            startDate: "2026-05-04",
            endDate: "2026-05-04",
            isFullDay: true,
            specialOpenTime: null,
            specialCloseTime: null,
            isRecurringYearly: false,
          },
        ],
      },
      cls: baseClass,
      facility: baseFacility,
      trainers: [{ role: "lead", snapshot: baseTrainer }],
      settings: baseSettings,
    });
    expect(res.hasBlocking).toBe(true);
    expect(res.conflicts.map((c) => c.code)).toContain("BRANCH_HOLIDAY");
    expect(res.conflicts.map((c) => c.code)).toContain("CAPACITY_BELOW_BOOKINGS");
  });

  it("allows missing facility when class.requiresFacility is false and setting permits", () => {
    const settings = mergeSchedulingSettings(
      "org-1",
      { branch_id: null, require_facility_assignment: false } as never,
      null,
      null,
    );
    const res = evaluateSchedulingConflicts({
      startsAt: new Date("2026-05-04T10:00:00Z"),
      endsAt: new Date("2026-05-04T11:00:00Z"),
      capacity: 10,
      branch: baseBranch,
      cls: { ...baseClass, requiresFacility: false },
      facility: null,
      trainers: [{ role: "lead", snapshot: baseTrainer }],
      settings,
    });
    expect(res.hasBlocking).toBe(false);
  });

  it("rejects org-locked settings on branch override patches", () => {
    expect(() =>
      assertNoOrgLockedOverridesOnBranch({ allowCrossBranchTrainers: true }),
    ).toThrow(/org/i);
    expect(() =>
      assertNoOrgLockedOverridesOnBranch({ defaultDurationMinutes: 45 }),
    ).not.toThrow();
  });

  it("enforces session lifecycle transitions and orthogonal booking availability", () => {
    expect(canTransitionSessionStatus("draft", "scheduled")).toBe(true);
    expect(canTransitionSessionStatus("scheduled", "in_progress")).toBe(true);
    expect(canTransitionSessionStatus("in_progress", "completed")).toBe(true);
    expect(canTransitionSessionStatus("completed", "scheduled")).toBe(false);
    expect(canTransitionSessionStatus("cancelled", "scheduled")).toBe(false);
    expect(() => assertValidSessionTransition("completed", "in_progress")).toThrow();

    const future = new Date(Date.now() + 3_600_000);
    expect(
      resolveBookingAvailability({
        sessionStatus: "cancelled",
        startsAt: future,
        capacity: 20,
        bookedCount: 0,
        bookingOpenMinutesBefore: 10080,
        bookingCloseMinutesBefore: 15,
      }),
    ).toBe("closed");

    expect(
      resolveBookingAvailability({
        sessionStatus: "scheduled",
        startsAt: future,
        capacity: 20,
        bookedCount: 5,
        bookingOpenMinutesBefore: 10080,
        bookingCloseMinutesBefore: 15,
      }),
    ).toBe("open");

    expect(
      resolveBookingAvailability({
        sessionStatus: "scheduled",
        startsAt: future,
        capacity: 20,
        bookedCount: 20,
        bookingOpenMinutesBefore: 10080,
        bookingCloseMinutesBefore: 15,
      }),
    ).toBe("closed");
  });

  it("resolves modification scopes while preserving completed/cancelled/exception sessions", () => {
    const now = new Date("2026-05-05T00:00:00Z");
    const sessions = [
      { id: "s1", occurrenceDate: "2026-05-01", startsAt: new Date("2026-05-01T10:00:00Z"), endsAt: new Date("2026-05-01T11:00:00Z"), status: "completed" as const, isException: false },
      { id: "s2", occurrenceDate: "2026-05-06", startsAt: new Date("2026-05-06T10:00:00Z"), endsAt: new Date("2026-05-06T11:00:00Z"), status: "scheduled" as const, isException: false },
      { id: "s3", occurrenceDate: "2026-05-08", startsAt: new Date("2026-05-08T10:00:00Z"), endsAt: new Date("2026-05-08T11:00:00Z"), status: "scheduled" as const, isException: true },
      { id: "s4", occurrenceDate: "2026-05-10", startsAt: new Date("2026-05-10T10:00:00Z"), endsAt: new Date("2026-05-10T11:00:00Z"), status: "cancelled" as const, isException: false },
      { id: "s5", occurrenceDate: "2026-05-12", startsAt: new Date("2026-05-12T10:00:00Z"), endsAt: new Date("2026-05-12T11:00:00Z"), status: "scheduled" as const, isException: false },
    ];

    const single = resolveModificationScope({ scope: "this_session_only", anchorSession: sessions[1]!, seriesSessions: sessions, now });
    expect(single.included.map((s) => s.id)).toEqual(["s2"]);

    const future = resolveModificationScope({ scope: "this_and_future", anchorSession: sessions[1]!, seriesSessions: sessions, now });
    expect(future.included.map((s) => s.id)).toEqual(["s2", "s5"]);
    expect(future.skippedExceptions.map((s) => s.id)).toEqual(["s3"]);
    expect(future.skippedTerminal.map((s) => s.id)).toEqual(["s4"]);

    const entire = resolveModificationScope({ scope: "entire_schedule", anchorSession: sessions[1]!, seriesSessions: sessions, now });
    expect(entire.included.map((s) => s.id)).toEqual(["s2", "s5"]);
    expect(entire.skippedTerminal.map((s) => s.id)).toEqual(["s1", "s4"]);
  });
});
