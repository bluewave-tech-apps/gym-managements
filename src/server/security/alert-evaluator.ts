import { createHmac } from "node:crypto";
import { createLogger, redactSensitiveValue } from "@/server/lib/logger";
import type { SecurityEventType, SecuritySeverity } from "@/server/lib/audit";

const logger = createLogger("security-alerts");

export interface SecurityAlertPayload {
  id: string;
  timestamp: string;
  severity: SecuritySeverity;
  eventType: SecurityEventType | string;
  title: string;
  count: number;
  windowSeconds: number;
  organizationId?: string | null;
  branchId?: string | null;
  actorUserId?: string | null;
  requestId?: string | null;
  metadata?: Record<string, unknown>;
}

interface AlertRule {
  threshold: number;
  windowMs: number;
  cooldownMs: number;
  severity: SecuritySeverity;
  title: string;
}

const ALERT_RULES: Partial<Record<SecurityEventType | string, AlertRule>> = {
  login_failed: {
    threshold: 5,
    windowMs: 15 * 60_000,
    cooldownMs: 15 * 60_000,
    severity: "high",
    title: "Repeated failed login attempts detected",
  },
  mfa_challenge_failed: {
    threshold: 5,
    windowMs: 10 * 60_000,
    cooldownMs: 15 * 60_000,
    severity: "high",
    title: "Repeated MFA challenge failures detected",
  },
  password_reset: {
    threshold: 4,
    windowMs: 60 * 60_000,
    cooldownMs: 30 * 60_000,
    severity: "medium",
    title: "Multiple password reset events in short window",
  },
  privilege_escalation_attempt: {
    threshold: 1,
    windowMs: 15 * 60_000,
    cooldownMs: 5 * 60_000,
    severity: "critical",
    title: "Privilege escalation attempt blocked",
  },
  self_approval_attempt: {
    threshold: 1,
    windowMs: 15 * 60_000,
    cooldownMs: 5 * 60_000,
    severity: "high",
    title: "Self-approval attempt blocked",
  },
  unauthorized_access: {
    threshold: 5,
    windowMs: 10 * 60_000,
    cooldownMs: 10 * 60_000,
    severity: "high",
    title: "Repeated unauthorized access attempts",
  },
  permission_denied: {
    threshold: 10,
    windowMs: 10 * 60_000,
    cooldownMs: 10 * 60_000,
    severity: "medium",
    title: "Spike in HTTP 403 permission denials",
  },
  rate_limit_exceeded: {
    threshold: 10,
    windowMs: 5 * 60_000,
    cooldownMs: 10 * 60_000,
    severity: "medium",
    title: "Repeated HTTP 429 rate-limit violations",
  },
  rate_limit_backend_degraded: {
    threshold: 1,
    windowMs: 5 * 60_000,
    cooldownMs: 5 * 60_000,
    severity: "high",
    title: "Distributed rate-limit backend degraded",
  },
  forged_qr_attempt: {
    threshold: 3,
    windowMs: 10 * 60_000,
    cooldownMs: 10 * 60_000,
    severity: "high",
    title: "Multiple forged QR credential attempts",
  },
  payment_tamper_attempt: {
    threshold: 1,
    windowMs: 15 * 60_000,
    cooldownMs: 5 * 60_000,
    severity: "critical",
    title: "Payment tampering attempt detected",
  },
  refund_policy_violation: {
    threshold: 3,
    windowMs: 30 * 60_000,
    cooldownMs: 15 * 60_000,
    severity: "high",
    title: "Unusual refund policy violations",
  },
  scheduling_cross_branch_denied: {
    threshold: 3,
    windowMs: 15 * 60_000,
    cooldownMs: 15 * 60_000,
    severity: "medium",
    title: "Repeated cross-branch access attempts",
  },
  training_cross_org_denied: {
    threshold: 1,
    windowMs: 15 * 60_000,
    cooldownMs: 5 * 60_000,
    severity: "high",
    title: "Cross-organization training access denied",
  },
  csrf_violation: {
    threshold: 3,
    windowMs: 10 * 60_000,
    cooldownMs: 10 * 60_000,
    severity: "high",
    title: "CSRF same-origin validation failures",
  },
  critical_app_error: {
    threshold: 5,
    windowMs: 5 * 60_000,
    cooldownMs: 10 * 60_000,
    severity: "critical",
    title: "Spike in unhandled server errors",
  },
};

const MAX_TRACKED_KEYS = 5_000;
const counters = new Map<string, { timestamps: number[]; lastAlertAt: number }>();

function pruneCounters(now: number): void {
  if (counters.size <= MAX_TRACKED_KEYS) return;
  for (const [key, entry] of counters) {
    const newest = entry.timestamps[entry.timestamps.length - 1] ?? 0;
    if (now - newest > 60 * 60_000) {
      counters.delete(key);
    }
    if (counters.size <= MAX_TRACKED_KEYS * 0.8) break;
  }
  while (counters.size > MAX_TRACKED_KEYS) {
    const firstKey = counters.keys().next().value;
    if (firstKey === undefined) break;
    counters.delete(firstKey);
  }
}

export function signAlertPayload(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body, "utf8").digest("hex");
}

async function dispatchWebhook(payload: SecurityAlertPayload): Promise<void> {
  const url = process.env.SECURITY_ALERT_WEBHOOK_URL?.trim();
  if (!url) return;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && process.env.NODE_ENV === "production") {
      logger.warn("Refusing insecure non-HTTPS alert webhook in production");
      return;
    }
    const body = JSON.stringify(payload);
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "user-agent": "gym-management-security-alerts/1.0",
    };
    const secret = process.env.SECURITY_ALERT_WEBHOOK_SECRET?.trim();
    if (secret) {
      headers["x-security-alert-signature"] = `sha256=${signAlertPayload(body, secret)}`;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3_000);
    try {
      await fetch(parsed.toString(), {
        method: "POST",
        headers,
        body,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    logger.warn("Alert webhook delivery failed", {
      error: err instanceof Error ? err.message : "unknown",
    });
  }
}

export function evaluateSecuritySignal(input: {
  eventType: SecurityEventType | string;
  severity?: SecuritySeverity;
  organizationId?: string | null;
  branchId?: string | null;
  actorUserId?: string | null;
  requestId?: string | null;
  dedupeKey?: string;
  metadata?: Record<string, unknown>;
}): SecurityAlertPayload | null {
  const rule = ALERT_RULES[input.eventType];
  if (!rule && input.severity !== "critical" && input.severity !== "high") {
    return null;
  }

  const effectiveRule: AlertRule = rule ?? {
    threshold: 1,
    windowMs: 10 * 60_000,
    cooldownMs: 10 * 60_000,
    severity: input.severity ?? "high",
    title: `Security alert: ${input.eventType}`,
  };

  const now = Date.now();
  pruneCounters(now);

  const key = `${input.eventType}:${input.organizationId ?? "global"}:${input.dedupeKey ?? input.actorUserId ?? "anon"}`;
  const entry = counters.get(key) ?? { timestamps: [], lastAlertAt: 0 };
  entry.timestamps = entry.timestamps.filter((ts) => now - ts <= effectiveRule.windowMs);
  entry.timestamps.push(now);
  counters.set(key, entry);

  if (entry.timestamps.length < effectiveRule.threshold) return null;
  if (entry.lastAlertAt > 0 && now - entry.lastAlertAt < effectiveRule.cooldownMs) return null;

  entry.lastAlertAt = now;
  const payload: SecurityAlertPayload = {
    id: `${input.eventType}-${now}`,
    timestamp: new Date(now).toISOString(),
    severity: effectiveRule.severity,
    eventType: input.eventType,
    title: effectiveRule.title,
    count: entry.timestamps.length,
    windowSeconds: Math.round(effectiveRule.windowMs / 1000),
    organizationId: input.organizationId ?? null,
    branchId: input.branchId ?? null,
    actorUserId: input.actorUserId ?? null,
    requestId: input.requestId ?? null,
    metadata: input.metadata
      ? (redactSensitiveValue(input.metadata) as Record<string, unknown>)
      : undefined,
  };

  logger.warn("security_alert", { alert: payload });
  void dispatchWebhook(payload);
  return payload;
}

export function __resetAlertEvaluatorForTests(): void {
  counters.clear();
}
