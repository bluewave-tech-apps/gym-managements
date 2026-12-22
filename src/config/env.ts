import { z } from "zod";

/**
 * Client-safe environment configuration.
 *
 * Only `VITE_`-prefixed variables may be read here; Vite inlines them into
 * the browser bundle. Never add server secrets to this module.
 */
const clientEnvSchema = z.object({
  VITE_APP_NAME: z.string().min(1).default("Gym Management"),
  VITE_SUPABASE_URL: z.string().url().optional(),
  VITE_SUPABASE_PUBLISHABLE_KEY: z.string().min(1).optional(),
});

export type ClientEnv = z.infer<typeof clientEnvSchema>;

function parseClientEnv(): ClientEnv {
  const parsed = clientEnvSchema.safeParse(import.meta.env);
  if (!parsed.success) {
    // Log issue keys only — never values that might be sensitive.
    console.error(
      "[env] Invalid client environment:",
      parsed.error.issues.map((issue) => issue.path.join(".")),
    );
    return clientEnvSchema.parse({});
  }
  return parsed.data;
}

export const clientEnv: ClientEnv = parseClientEnv();
