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
  VITE_OFFLINE_SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(72).default(24),
  VITE_SYNC_BATCH_SIZE: z.coerce.number().int().min(1).max(100).default(25),
  VITE_SYNC_MAX_RETRIES: z.coerce.number().int().min(1).max(10).default(5),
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
