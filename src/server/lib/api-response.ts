import { toClientError } from "@/lib/errors";
import type { ApiResponse } from "@/types/api";
import { handleServerError } from "@/server/lib/errors";

/** Build a JSON success response using the standard envelope. */
export function successResponse<TData>(data: TData, status = 200): Response {
  const body: ApiResponse<TData> = { success: true, data, error: null };
  return Response.json(body, { status });
}

/**
 * Build a JSON error response from any thrown value.
 * The error is routed through the central boundary first, so unknown
 * failures collapse to a generic message (no internal leakage).
 */
export function errorResponse(
  error: unknown,
  context: { scope: string; operation: string },
): Response {
  const appError = handleServerError(error, context);
  const body: ApiResponse<never> = { success: false, data: null, error: toClientError(appError) };
  return Response.json(body, { status: appError.status });
}
