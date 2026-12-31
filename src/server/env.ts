import { z } from "zod";

/**
 * Server-only environment configuration (Zod-validated, fail-fast in production).
 * Never import this module into client/browser code.
 */
if (typeof window !== "undefined") {
  throw new Error("src/server/env.ts must never be imported in browser code.");
}

const serverEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
    SITE_URL: z.string().url().optional(),
    ALLOWED_ORIGINS: z.string().optional(),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
    AUTH_SECRET: z.string().default(""),
    AUTH_DEV_MODE: z
      .string()
      .optional()
      .transform((v) => v === "true" || v === "1"),
    SUPABASE_URL: z.string().url().optional(),
    SUPABASE_SECRET_KEY: z.string().optional(),
    SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
    EMAIL_FUNCTION_URL: z.string().url().optional(),
    EMAIL_FUNCTION_SECRET: z.string().optional(),
    EMAIL_SENDER_NAME: z.string().optional(),
    EMAIL_SUPPORT_ADDRESS: z.string().optional(),
    VITE_SUPABASE_URL: z.string().url().optional(),
    VITE_SUPABASE_PUBLISHABLE_KEY: z.string().optional(),
    REDIS_URL: z.string().url().optional(),
    RATE_LIMIT_FAIL_POLICY: z.enum(["hybrid", "closed", "open"]).default("hybrid"),
    SECURITY_ALERT_WEBHOOK_URL: z.string().url().optional(),
    SECURITY_ALERT_WEBHOOK_SECRET: z.string().optional(),
    OTEL_EXPORTER_OTLP_ENDPOINT: z.string().url().optional(),
    STORAGE_DRIVER: z.string().default("local"),
    STORAGE_BUCKET: z.string().default("gym-assets"),
    QR_SIGNING_SECRET: z.string().default(""),
    QR_SIGNING_KEY_VERSION: z.coerce.number().int().min(1).max(999).default(1),
    QR_SIGNING_PREVIOUS_SECRETS: z.string().optional(),
    ENABLE_PHONE_OTP: z
      .string()
      .optional()
      .transform((v) => v === "true" || v === "1"),
    SMS_PROVIDER: z.string().optional(),
    VAPID_PUBLIC_KEY: z.string().optional(),
    VAPID_PRIVATE_KEY: z.string().optional(),
    VAPID_SUBJECT: z.string().optional(),
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  })
  .superRefine((val, ctx) => {
    if (val.NODE_ENV === "production") {
      if (val.AUTH_DEV_MODE) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["AUTH_DEV_MODE"],
          message: "AUTH_DEV_MODE is strictly forbidden in production.",
        });
      }
      if (!val.SITE_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["SITE_URL"],
          message: "SITE_URL is required in production to prevent Host header injection.",
        });
      }
      if (val.AUTH_SECRET.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["AUTH_SECRET"],
          message: "AUTH_SECRET must be at least 32 characters in production.",
        });
      }
      if (val.QR_SIGNING_SECRET.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["QR_SIGNING_SECRET"],
          message: "QR_SIGNING_SECRET must be at least 32 characters in production.",
        });
      }
    }
    const supaUrl = val.SUPABASE_URL ?? val.VITE_SUPABASE_URL;
    const supaKey = val.SUPABASE_SECRET_KEY || val.SUPABASE_SERVICE_ROLE_KEY;
    if (supaUrl && !supaKey) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["SUPABASE_SECRET_KEY"],
        message: "SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY is required when SUPABASE_URL is set.",
      });
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cachedEnv: ServerEnv | null = null;

export function getServerEnv(): ServerEnv {
  if (cachedEnv) return cachedEnv;
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const keys = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid server environment configuration:\n${keys.join("\n")}`);
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}

export function getSupabaseServerUrl(): string {
  const env = getServerEnv();
  const url = env.SUPABASE_URL ?? env.VITE_SUPABASE_URL;
  if (!url) throw new Error("SUPABASE_URL is not configured.");
  return url.replace(/\/$/, "");
}

export function getSupabaseSecretKey(): string {
  const env = getServerEnv();
  const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SECRET_KEY / SUPABASE_SERVICE_ROLE_KEY is not configured.");
  return key;
}

export function getSupabasePublishableKey(): string {
  const env = getServerEnv();
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!key) throw new Error("VITE_SUPABASE_PUBLISHABLE_KEY is not configured.");
  return key;
}

/**
 * Resolves URL and server-to-server auth headers for the self-hosted
 * `send-email` Supabase Edge Function (`x-email-secret` preferred, falling
 * back to `Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>`).
 */
export function getEmailFunctionConfig(): { url: string; headers: Record<string, string> } {
  const env = getServerEnv();
  const url = env.EMAIL_FUNCTION_URL
    ? env.EMAIL_FUNCTION_URL.replace(/\/$/, "")
    : `${getSupabaseServerUrl()}/functions/v1/send-email`;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  const emailSecret = env.EMAIL_FUNCTION_SECRET?.trim();
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (emailSecret) {
    headers["x-email-secret"] = emailSecret;
  } else if (serviceRoleKey) {
    headers.Authorization = `Bearer ${serviceRoleKey}`;
  }

  return { url, headers };
}
