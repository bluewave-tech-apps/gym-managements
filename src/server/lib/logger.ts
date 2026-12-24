import { getServerEnv } from "@/server/env";
import { getLogContext } from "@/server/lib/log-context";

type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEY_PATTERN =
  /(password|secret|token|apikey|api_key|rawkey|raw_key|authorization|cookie|set-cookie|mfa_secret|private_key|national_?id|credential|card_?number|cvv|otp|qr_?token|transfer_?account|service_?role)/i;

const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;
const GYM_TOKEN_PATTERN = /\b(gmp|gmdv|gml|gmd_v1)[._][A-Za-z0-9._-]{12,}\b/g;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}\b/gi;
const CARD_LIKE_PATTERN = /(?<![A-Za-z0-9-])(?:\d{13,19}|\d{4}[ -]\d{4}[ -]\d{4}[ -]\d{1,7})(?![A-Za-z0-9-])/g;

export function redactSensitiveString(input: string): string {
  return input
    .replace(JWT_PATTERN, "[REDACTED_JWT]")
    .replace(GYM_TOKEN_PATTERN, "$1_[REDACTED]")
    .replace(BEARER_PATTERN, "Bearer [REDACTED]")
    .replace(CARD_LIKE_PATTERN, (match) => {
      const digits = match.replace(/\D/g, "");
      return digits.length >= 13 && digits.length <= 19 ? `[REDACTED_CARD_${digits.slice(-4)}]` : match;
    });
}

export function redactSensitiveValue(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined) return value;
  if (typeof value === "string") return redactSensitiveString(value);
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Error) {
    return { name: value.name, message: redactSensitiveString(value.message) };
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY_PATTERN.test(k) ? "[REDACTED]" : redactSensitiveValue(v, depth + 1);
    }
    return out;
  }
  return String(value);
}

function shouldLog(level: LogLevel): boolean {
  try {
    const configured = getServerEnv().LOG_LEVEL;
    return LEVEL_RANK[level] >= LEVEL_RANK[configured];
  } catch {
    return true;
  }
}

export interface Logger {
  debug: (message: string, meta?: Record<string, unknown>) => void;
  info: (message: string, meta?: Record<string, unknown>) => void;
  warn: (message: string, meta?: Record<string, unknown>) => void;
  error: (message: string, meta?: Record<string, unknown>) => void;
}

export function createLogger(scope: string): Logger {
  const emit = (level: LogLevel, message: string, meta?: Record<string, unknown>) => {
    if (!shouldLog(level)) return;
    const ctx = getLogContext();
    const entry = {
      timestamp: new Date().toISOString(),
      ts: new Date().toISOString(),
      level,
      service: ctx?.service ?? "gym-management-web",
      environment: process.env.NODE_ENV ?? "development",
      scope,
      ...(ctx?.requestId ? { request_id: ctx.requestId } : {}),
      ...(ctx?.correlationId ? { correlation_id: ctx.correlationId } : {}),
      ...(ctx?.userId ? { user_id: ctx.userId } : {}),
      ...(ctx?.organizationId ? { organization_id: ctx.organizationId } : {}),
      ...(ctx?.branchId ? { branch_id: ctx.branchId } : {}),
      message: redactSensitiveString(message),
      ...(meta ? { meta: redactSensitiveValue(meta) } : {}),
    };
    const line = JSON.stringify(entry);
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.log(line);
  };

  return {
    debug: (m, meta) => emit("debug", m, meta),
    info: (m, meta) => emit("info", m, meta),
    warn: (m, meta) => emit("warn", m, meta),
    error: (m, meta) => emit("error", m, meta),
  };
}
