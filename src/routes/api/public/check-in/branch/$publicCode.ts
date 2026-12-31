import { createFileRoute } from "@tanstack/react-router";
import { getRequestMeta } from "@/server/auth/cookies";
import { enforceRateLimitAsync, RATE_LIMITS } from "@/server/lib/rate-limit";
import { resolvePublicBranchQr } from "@/server/member-portal/branch-qr-service";

export const Route = createFileRoute("/api/public/check-in/branch/$publicCode")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        try {
          const meta = getRequestMeta();
          await enforceRateLimitAsync(
            `pub_bqr_api:${meta.ipAddress ?? "unknown"}`,
            RATE_LIMITS.generalApi,
          );
          const summary = await resolvePublicBranchQr(params.publicCode);
          const httpStatus =
            summary.status === "not_found"
              ? 404
              : summary.status === "revoked"
                ? 410
                : 200;
          return new Response(JSON.stringify({ success: true, data: summary }), {
            status: httpStatus,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "no-store",
            },
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : "Request failed";
          const status = message.toLowerCase().includes("rate") ? 429 : 500;
          return new Response(
            JSON.stringify({
              success: false,
              error: status === 429 ? "Too many requests. Please wait a moment." : "Service unavailable.",
            }),
            {
              status,
              headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": "no-store",
              },
            },
          );
        }
      },
    },
  },
});
