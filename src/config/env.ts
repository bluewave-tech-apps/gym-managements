import { z } from "zod";

/**
 * Client-safe environment configuration.
 *
 * Only `VITE_`-prefixed variables may be read here; Vite inlines them into
 * the browser bundle. Server secrets (DATABASE_URL, AUTH_SECRET, ...) must
 * NEVER be added to this module — they live in `src/server/env.ts`.
 */
const optionalUrl = z
  .union([z.string().url(), z.literal("")])
  .optional()
  .transform((value) => (value ? value : undefined));

const clientEnvSchema = z.object({
  VITE_APP_NAME: z.string().min(1).default("Gym Management"),
  // Supabase project URL (public Kong gateway URL for the self-hosted stack
  // in `gym_backend/`). Safe to expose: it is a public endpoint, not a secret.
  VITE_SUPABASE_URL: optionalUrl,
  // Supabase *publishable* (or legacy anon) key. Low-privilege by design —
  // data access is still governed by Row Level Security. The secret /
  // service-role key must NEVER be prefixed with `VITE_`.
  VITE_SUPABASE_PUBLISHABLE_KEY: z
    .union([z.string().min(1), z.literal("")])
    .optional()
    .transform((value) => (value ? value : undefined)),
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
