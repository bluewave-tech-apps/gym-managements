// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  branchClosureSchema,
  createScheduleSeriesSchema,
  updateSchedulingSettingsSchema,
} from "../schemas";

describe("scheduling Zod schemas", () => {
  it("rejects weekly series without weekdays", () => {
    const parsed = createScheduleSeriesSchema.safeParse({
      branchId: "00000000-0000-4000-8000-000000000001",
      classId: "00000000-0000-4000-8000-000000000002",
      title: "Yoga",
      startDate: "2026-06-01",
      localStartTime: "18:00",
      durationMinutes: 60,
      recurrenceType: "weekly",
      weekdays: [],
      defaultCapacity: 20,
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects endDate earlier than startDate", () => {
    const parsed = createScheduleSeriesSchema.safeParse({
      branchId: "00000000-0000-4000-8000-000000000001",
      classId: "00000000-0000-4000-8000-000000000002",
      title: "Yoga",
      startDate: "2026-06-10",
      endDate: "2026-06-01",
      endCondition: "on_date",
      localStartTime: "18:00",
      durationMinutes: 60,
      recurrenceType: "daily",
      defaultCapacity: 20,
    });
    expect(parsed.success).toBe(false);
  });

  it("enforces strict unknown key rejection on settings schema", () => {
    const parsed = updateSchedulingSettingsSchema.safeParse({
      branchId: null,
      bogusField: true,
    });
    expect(parsed.success).toBe(false);
  });

  it("requires special open/close times for partial-day branch closures", () => {
    const parsed = branchClosureSchema.safeParse({
      branchId: "00000000-0000-4000-8000-000000000001",
      closureType: "special_hours",
      title: "Short Day",
      startDate: "2026-06-01",
      endDate: "2026-06-01",
      isFullDay: false,
    });
    expect(parsed.success).toBe(false);
  });
});
