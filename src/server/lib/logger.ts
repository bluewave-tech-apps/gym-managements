/**
 * Minimal structured server logger (no third-party dependency).
 *
 * Emits one JSON object per line to stdout/stderr so any log aggregator
 * (journald, Docker, CloudWatch, ...) can ingest it. Swap the sink for a
 * dedicated library (e.g. pino) later without changing call sites:
 * `createLogger(scope)` is the entire public surface.
 *
 * Rules: log identifiers and safe context only — never secrets, tokens,
 * passwords, or full request bodies. Errors are logged server-side with
 * stacks; clients only ever receive sanitized messages.
 */
export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

function configuredLevel(): LogLevel {
  const raw = process.env.LOG_LEVEL;
  return raw === "debug" || raw === "info" || raw === "warn" || raw === "error" ? raw : "info";
}

type LogContext = Record<string, unknown>;

function emit(level: LogLevel, scope: string, message: string, context?: LogContext): void {
  if (LEVEL_ORDER[level] < LEVEL_ORDER[configuredLevel()]) return;
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    scope,
    message,
    ...(context ?? {}),
  };
  const line = JSON.stringify(entry);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
}

/** Serialize an error for server-side logs (message + stack + name). */
export function serializeError(error: unknown): LogContext {
  if (error instanceof Error) {
    return { errName: error.name, errMessage: error.message, errStack: error.stack };
  }
  return { errMessage: String(error) };
}

export interface Logger {
  debug(message: string, context?: LogContext): void;
  info(message: string, context?: LogContext): void;
  warn(message: string, context?: LogContext): void;
  error(message: string, context?: LogContext): void;
}

export function createLogger(scope: string): Logger {
  return {
    debug: (message, context) => emit("debug", scope, message, context),
    info: (message, context) => emit("info", scope, message, context),
    warn: (message, context) => emit("warn", scope, message, context),
    error: (message, context) => emit("error", scope, message, context),
  };
}
