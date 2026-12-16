import { z } from "zod";

/**
 * Shared profile schema — ONE definition used by:
 * - the client form (TanStack Form Standard Schema validation), and
 * - the server function (`.validator(...)` runtime validation).
 *
 * Client validation is UX only; the server re-validates everything.
 * `.strict()` rejects unknown fields (mass-assignment protection).
 */
export const profileSchema = z
  .object({
    fullName: z.string().trim().min(2, "Name must be at least 2 characters.").max(80),
    email: z.string().trim().toLowerCase().email("Enter a valid email address."),
    branchId: z.string().min(1, "Select a branch."),
    notificationsEnabled: z.boolean(),
  })
  .strict();

export type ProfileFormValues = z.infer<typeof profileSchema>;

/** Branch options for the settings demo (real branches arrive with the database phase). */
export const BRANCH_OPTIONS = [
  { value: "downtown", label: "Downtown" },
  { value: "northgate", label: "Northgate" },
  { value: "riverside", label: "Riverside" },
] as const;

export const DEFAULT_PROFILE_VALUES: ProfileFormValues = {
  fullName: "",
  email: "",
  branchId: "",
  notificationsEnabled: true,
};
