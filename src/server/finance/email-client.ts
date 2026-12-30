import { AppError } from "@/lib/errors";
import { getEmailFunctionConfig } from "@/server/env";
import { createLogger } from "@/server/lib/logger";

const logger = createLogger("email-client");

export interface SendEdgeEmailInput {
  to: string | string[];
  subject: string;
  text: string;
  html: string;
  fromName?: string;
  replyTo?: string;
}

export interface SendEdgeEmailResult {
  ok: true;
  messageId: string;
  accepted: string[];
  rejected: string[];
}

interface EdgeErrorPayload {
  ok?: false;
  error?: string;
}

/**
 * Server-only client for the self-hosted `send-email` Supabase Edge Function.
 * Never leaks SMTP secrets, service-role tokens, or upstream stack traces.
 */
export async function sendEdgeEmail(input: SendEdgeEmailInput): Promise<SendEdgeEmailResult> {
  let config: { url: string; headers: Record<string, string> };
  try {
    config = getEmailFunctionConfig();
  } catch (err) {
    logger.error("Email edge function configuration missing", {
      error: err instanceof Error ? err.message : "unknown",
    });
    throw AppError.internal("Email service is not configured on the server.");
  }

  let response: Response;
  try {
    response = await fetch(config.url, {
      method: "POST",
      headers: config.headers,
      body: JSON.stringify({
        to: input.to,
        subject: input.subject,
        text: input.text,
        html: input.html,
        ...(input.fromName ? { fromName: input.fromName } : {}),
        ...(input.replyTo ? { replyTo: input.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    logger.error("Failed to reach send-email edge function", {
      error: err instanceof Error ? err.name : "unknown",
    });
    throw new AppError("INTERNAL_ERROR", "Unable to reach email service. Please try again shortly.", {
      status: 502,
    });
  }

  let payload: (SendEdgeEmailResult | EdgeErrorPayload) | null = null;
  try {
    payload = (await response.json()) as SendEdgeEmailResult | EdgeErrorPayload;
  } catch {
    payload = null;
  }

  if (!response.ok || !payload || payload.ok !== true) {
    const safeStatus = response.status >= 400 && response.status < 600 ? response.status : 502;
    logger.warn("send-email edge function returned error", {
      status: response.status,
      reason: payload && "error" in payload ? payload.error : undefined,
    });
    if (response.status === 401 || response.status === 500) {
      throw AppError.internal("Email service authentication or SMTP configuration failed.");
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "Failed to send email. Please verify the recipient address and try again.",
      { status: safeStatus === 400 ? 400 : 502 },
    );
  }

  return {
    ok: true,
    messageId: payload.messageId,
    accepted: Array.isArray(payload.accepted) ? payload.accepted : [],
    rejected: Array.isArray(payload.rejected) ? payload.rejected : [],
  };
}
