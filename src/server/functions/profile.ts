import { createServerFn } from "@tanstack/react-start";
import { AppError } from "@/lib/errors";
import { profileSchema, type ProfileFormValues } from "@/features/settings/schemas";
import { requirePermission } from "@/server/auth/middleware";

/**
 * Profile update — FOUNDATION DEMO of the write path.
 *
 * Security properties demonstrated:
 * - Input is validated with a strict Zod schema (unknown fields rejected).
 * - The handler builds the result field-by-field from validated data —
 *   raw input is never spread into a record (mass-assignment protection).
 * - Permission is enforced by middleware on the server.
 * - A server-side field error is returned as structured `fieldErrors`
 *   the form maps back onto fields (try `taken@gym.local`).
 *
 * TODO(database phase): persist via Prisma and scope by session user id
 * (ignore any client-supplied id entirely).
 */
/** Shared schema (single source of truth for client + server validation). */
export const updateProfileInputSchema = profileSchema;

export type UpdateProfileInput = ProfileFormValues;

export interface UpdateProfileResult {
  fullName: string;
  email: string;
  branchId: string;
  notificationsEnabled: boolean;
  updatedAt: string;
}

export const updateProfile = createServerFn({ method: "POST" })
  .validator(updateProfileInputSchema)
  .middleware([requirePermission("settings.write")])
  .handler(async ({ data }): Promise<UpdateProfileResult> => {
    // Demo-only server rule: proves field-error mapping end-to-end.
    if (data.email === "taken@gym.local") {
      throw AppError.validation("This email is already in use.", {
        email: ["This email is already in use."],
      });
    }

    return {
      fullName: data.fullName,
      email: data.email,
      branchId: data.branchId,
      notificationsEnabled: data.notificationsEnabled,
      updatedAt: new Date().toISOString(),
    };
  });
