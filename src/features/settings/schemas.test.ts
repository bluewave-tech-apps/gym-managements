import { describe, expect, it } from "vitest";
import { DEFAULT_PROFILE_VALUES, profileSchema } from "@/features/settings/schemas";

describe("profileSchema (shared client/server validation)", () => {
  it("accepts a valid profile and normalizes email casing", () => {
    const parsed = profileSchema.parse({
      fullName: "Alex Morgan",
      email: "  ALEX@Gym.Local ",
      branchId: "downtown",
      notificationsEnabled: true,
    });
    expect(parsed.email).toBe("alex@gym.local");
  });

  it("rejects invalid emails and short names", () => {
    expect(
      profileSchema.safeParse({
        fullName: "A",
        email: "not-an-email",
        branchId: "",
        notificationsEnabled: true,
      }).success,
    ).toBe(false);
  });

  it("rejects unknown fields (mass-assignment protection)", () => {
    const result = profileSchema.safeParse({
      ...DEFAULT_PROFILE_VALUES,
      fullName: "Alex Morgan",
      email: "alex@gym.local",
      branchId: "downtown",
      role: "super_admin",
    });
    expect(result.success).toBe(false);
  });
});
