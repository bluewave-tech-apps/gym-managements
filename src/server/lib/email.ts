import { createLogger } from "@/server/lib/logger";

const logger = createLogger("email");

export interface SendEmailRequest {
  to: string | string[];
  subject: string;
  text: string;
  html: string;
  fromName?: string;
  replyTo?: string;
}

export type SendEmailResult =
  | { ok: true; messageId: string; accepted: string[] }
  | { ok: false; error: string };

/**
 * Server-only client invoking the self-hosted Supabase `send-email` Edge Function.
 * - Never exposes SMTP credentials, secret headers, or email body/links in logs.
 * - Returns a structured result so callers can persist delivery status without
 *   rolling back critical onboarding database transactions.
 */
export async function sendTransactionalEmail(payload: SendEmailRequest): Promise<SendEmailResult> {
  const supabaseUrl = (process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "").trim();
  const emailSecret = (
    process.env.EMAIL_FUNCTION_SECRET ??
    process.env.SUPABASE_SECRET_KEY ??
    ""
  ).trim();
  const defaultSenderName = (process.env.EMAIL_SENDER_NAME ?? "").trim();

  if (!supabaseUrl) {
    return { ok: false, error: "SUPABASE_URL is not configured." };
  }
  if (!emailSecret) {
    return { ok: false, error: "EMAIL_FUNCTION_SECRET / SUPABASE_SECRET_KEY is not configured." };
  }

  const endpoint = `${supabaseUrl.replace(/\/$/, "")}/functions/v1/send-email`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-email-secret": emailSecret,
        ...(process.env.SUPABASE_SECRET_KEY
          ? { Authorization: `Bearer ${process.env.SUPABASE_SECRET_KEY}` }
          : {}),
      },
      body: JSON.stringify({
        to: payload.to,
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
        ...(payload.fromName || defaultSenderName
          ? { fromName: payload.fromName ?? defaultSenderName }
          : {}),
        ...(payload.replyTo ? { replyTo: payload.replyTo } : {}),
      }),
      signal: controller.signal,
    });

    const rawBody = await response.text();
    let parsed: { ok?: boolean; messageId?: string; accepted?: string[]; error?: string } = {};
    try {
      parsed = JSON.parse(rawBody) as typeof parsed;
    } catch {
      parsed = {};
    }

    if (!response.ok || parsed.ok !== true) {
      const errorMsg = parsed.error ?? `HTTP ${response.status}`;
      logger.warn("Transactional email delivery failed", { status: response.status, error: errorMsg });
      return { ok: false, error: errorMsg };
    }

    logger.info("Transactional email delivered", {
      messageId: parsed.messageId ?? "unknown",
      recipientCount: Array.isArray(payload.to) ? payload.to.length : 1,
    });
    return {
      ok: true,
      messageId: parsed.messageId ?? "",
      accepted: parsed.accepted ?? [],
    };
  } catch (err) {
    const errorMsg =
      err instanceof Error
        ? err.name === "AbortError"
          ? "Email service timed out."
          : err.message
        : "Unknown email delivery error.";
    logger.warn("Transactional email request threw", { error: errorMsg });
    return { ok: false, error: errorMsg };
  } finally {
    clearTimeout(timer);
  }
}

export function getSiteOrigin(): string {
  return (process.env.SITE_URL?.trim() || "http://localhost:3205").replace(/\/$/, "");
}

export function isNonProductionEnv(): boolean {
  return (process.env.NODE_ENV ?? "development") !== "production";
}
