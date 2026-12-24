import { AppError } from "@/lib/errors";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { enforceRateLimit, RATE_LIMITS } from "@/server/lib/rate-limit";
import { getConfiguredTrustProxyHops, resolveClientIpFromHeaders } from "@/server/lib/request-ip";
import { createLogger } from "@/server/lib/logger";
import { evaluateSecuritySignal } from "@/server/security/alert-evaluator";
import { authenticateScannerDevice } from "./device-service";
import type { ScanActorContext } from "./attendance-engine";
import type { SessionContext } from "@/server/auth/types";

const apiLogger = createLogger("api-http");

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

export function handleApiError(err: unknown): Response {
  if (err instanceof AppError) {
    const extraHeaders =
      err.status === 429 && err.retryAfterSec
        ? { "Retry-After": String(err.retryAfterSec) }
        : undefined;
    return jsonResponse(
      { success: false, error: { code: err.code, message: err.message } },
      err.status,
      extraHeaders,
    );
  }
  if (err && typeof err === "object" && "name" in err && (err as { name: string }).name === "ZodError") {
    const rawIssues = (err as { issues?: unknown }).issues;
    const issues = Array.isArray(rawIssues)
      ? (rawIssues as Array<{ path?: Array<string | number>; message?: string }>).map(
          (i) => ({
            path: Array.isArray(i.path) ? i.path.join(".") : "",
            message: i.message ?? "Invalid value",
          }),
        )
      : undefined;
    return jsonResponse(
      {
        success: false,
        error: { code: "VALIDATION_ERROR", message: "Invalid request payload.", details: issues },
      },
      400,
    );
  }
  apiLogger.error("Unhandled API error", {
    error: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? err.stack : undefined,
  });
  evaluateSecuritySignal({
    eventType: "critical_app_error",
    severity: "critical",
    metadata: { source: "api_route" },
  });
  return jsonResponse(
    { success: false, error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred." } },
    500,
  );
}

export function extractRequestMeta(request: Request) {
  return {
    ipAddress: resolveClientIpFromHeaders(request.headers, getConfiguredTrustProxyHops()),
    userAgent: request.headers.get("user-agent"),
    requestId: request.headers.get("x-request-id"),
  };
}

export async function parseJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw AppError.validation("Request body must be valid JSON.");
  }
}

/**
 * Resolves either a headless scanner device (`x-device-api-key`) OR an authenticated
 * staff browser session for `/api/attendance/scan`, `/check-in`, and `/check-out`.
 */
export async function resolveScanActor(
  request: Request,
  claimedOrgId?: string,
  claimedBranchId?: string | null,
): Promise<{
  mode: "device" | "staff";
  session: SessionContext | null;
  actor: ScanActorContext;
}> {
  const meta = extractRequestMeta(request);
  const deviceApiKey = request.headers.get("x-device-api-key")?.trim();

  if (deviceApiKey) {
    enforceRateLimit(`device_auth:${deviceApiKey.slice(0, 14)}:${meta.ipAddress ?? "ip"}`, RATE_LIMITS.deviceAuth);
    const device = await authenticateScannerDevice(deviceApiKey, claimedBranchId, meta);
    return {
      mode: "device",
      session: null,
      actor: {
        organizationId: device.organizationId,
        actorUserId: null,
        deviceId: device.id,
        deviceBoundBranchId: device.branchId,
        deviceBoundAccessPointId: device.accessPointId,
        deviceDirection: device.accessPointDirection,
        requestMeta: meta,
      },
    };
  }

  const session = await requireActiveSession();
  enforceRateLimit(`qr_validate:${session.userId}`, RATE_LIMITS.qrValidate);
  const orgId = resolveActiveOrgId(session, claimedOrgId);
  return {
    mode: "staff",
    session,
    actor: {
      organizationId: orgId,
      actorUserId: session.userId,
      deviceId: null,
      deviceBoundBranchId: null,
      deviceBoundAccessPointId: null,
      deviceDirection: null,
      requestMeta: meta,
    },
  };
}
