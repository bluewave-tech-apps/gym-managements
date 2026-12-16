import { z } from "zod";

/**
 * SERVER-ONLY environment configuration.
 *
 * This module must never be imported by client code: it reads secrets
 * (DATABASE_URL, AUTH_SECRET). The `window` guard fails closed if it is
 * accidentally bundled for the browser. Client-safe config lives in
 * `src/config/env.ts` (VITE_* variables only).
 *
 * Validation is centralized here and performed lazily on first use
 * (memoized), so merely importing types/helpers stays side-effect free.
 */
const serverEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    DATABASE_URL: z
      .string()
      .url()
      .refine((value) => value.startsWith("postgresql://") || value.startsWith("postgres://"), {
        message: "DATABASE_URL must be a PostgreSQL connection string.",
      }),
    AUTH_SECRET: z.string().min(32).optional(),
    AUTH_DEV_MODE: z
      .string()
      .optional()
      .transform((value) => value === "true")
      .default("false"),
    STORAGE_DRIVER: z.string().min(1).default("local"),
    STORAGE_BUCKET: z.string().optional(),
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
    // --- Supabase (SERVER-ONLY — optional integration) ---
    // Base URL of the Supabase gateway (self-hosted Kong public URL from
    // `gym_backend/.env`: SUPABASE_PUBLIC_URL). Optional so the app still
    // boots in mock mode when the stack is not running.
    SUPABASE_URL: z
      .union([z.string().url(), z.literal("")])
      .optional()
      .transform((value) => (value ? value : undefined)),
    // New opaque secret key (`sb_secret_...`, service_role-equivalent).
    // Bypasses RLS — server-only, never exposed to the browser.
    SUPABASE_SECRET_KEY: z
      .union([z.string().min(1), z.literal("")])
      .optional()
      .transform((value) => (value ? value : undefined)),
    // Legacy service-role JWT key (fallback for older self-hosted stacks).
    SUPABASE_SERVICE_ROLE_KEY: z
      .union([z.string().min(1), z.literal("")])
      .optional()
      .transform((value) => (value ? value : undefined)),
  })
  .superRefine((env, ctx) => {
    // Supabase vars are all-or-nothing: a URL without a server key (or a key
    // without a URL) is a misconfiguration, not a partial integration.
    const supabaseKey = env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY;
    if ((env.SUPABASE_URL && !supabaseKey) || (!env.SUPABASE_URL && supabaseKey)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["SUPABASE_URL"],
        message:
          "SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) must be set together.",
      });
    }
    if (env.NODE_ENV === "production") {
      if (env.AUTH_DEV_MODE) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["AUTH_DEV_MODE"],
          message: "AUTH_DEV_MODE must be false in production.",
        });
      }
      if (!env.AUTH_SECRET) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["AUTH_SECRET"],
          message: "AUTH_SECRET is required in production (min. 32 characters).",
        });
      }
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cachedEnv: ServerEnv | null = null;

/**
 * Parse and memoize the validated server environment.
 * Throws an Error listing only the NAMES of invalid variables (never
 * values) so misconfiguration is diagnosable without leaking secrets.
 */
export function getServerEnv(): ServerEnv {
  if (typeof window !== "undefined") {
    throw new Error("src/server/env.ts is server-only and must not be imported by client code.");
  }
  if (cachedEnv) return cachedEnv;

  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const invalidKeys = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".")))];
    throw new Error(
      `Invalid server environment configuration. Check: ${invalidKeys.join(", ")}. ` +
        "See .env.example for the required variables.",
    );
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}

export function isProduction(): boolean {
  return getServerEnv().NODE_ENV === "production";
}
