import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getPrisma } from "@/server/db/client";
import { enforceRateLimitAsync, RATE_LIMITS } from "@/server/lib/rate-limit";
import { handleApiError, jsonResponse } from "@/server/attendance/api-http";
import { resolveAttendanceBranchFilter } from "@/server/attendance/permissions";
import { toIsoDateString } from "@/server/memberships/dates";

const attendanceQuerySchema = z.object({
  branch_id: z.string().uuid().optional(),
  member_id: z.string().uuid().optional(),
  status: z.enum(["checked_in", "checked_out", "auto_closed", "cancelled"]).optional(),
  date_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  date_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(25),
});

export const Route = createFileRoute("/api/attendance/")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const session = await requireActiveSession();
          const orgId = resolveActiveOrgId(session, undefined);
          await enforceRateLimitAsync(`att_list:${session.userId}`, RATE_LIMITS.generalApi);
          const url = new URL(request.url);
          const query = attendanceQuerySchema.parse({
            branch_id: url.searchParams.get("branch_id") ?? undefined,
            member_id: url.searchParams.get("member_id") ?? undefined,
            status: url.searchParams.get("status") ?? undefined,
            date_from: url.searchParams.get("date_from") ?? undefined,
            date_to: url.searchParams.get("date_to") ?? undefined,
            page: url.searchParams.get("page") ?? 1,
            page_size: url.searchParams.get("page_size") ?? 25,
          });
          const { branch_id: branchId, member_id: memberId, status, date_from: dateFrom, date_to: dateTo, page, page_size: pageSize } = query;

          const branchFilter = await resolveAttendanceBranchFilter(session, orgId, branchId);
          const prisma = getPrisma();
          const where = {
            organization_id: orgId,
            ...(branchFilter ? { branch_id: { in: branchFilter } } : {}),
            ...(memberId ? { member_id: memberId } : {}),
            ...(status ? { status } : {}),
            ...(dateFrom || dateTo
              ? {
                  attendance_date: {
                    ...(dateFrom ? { gte: new Date(`${dateFrom}T00:00:00Z`) } : {}),
                    ...(dateTo ? { lte: new Date(`${dateTo}T00:00:00Z`) } : {}),
                  },
                }
              : {}),
          };

          const [totalItems, rows] = await Promise.all([
            prisma.attendance_records.count({ where }),
            prisma.attendance_records.findMany({
              where,
              include: {
                branches: { select: { name: true } },
                members: { select: { member_number: true, first_name: true, last_name: true } },
              },
              orderBy: { check_in_at: "desc" },
              skip: (page - 1) * pageSize,
              take: pageSize,
            }),
          ]);

          return jsonResponse({
            success: true,
            items: rows.map((r) => ({
              id: r.id,
              branch_id: r.branch_id,
              branch_name: r.branches.name,
              member_id: r.member_id,
              member_number: r.members.member_number,
              member_name: `${r.members.first_name} ${r.members.last_name}`.trim(),
              status: r.status,
              attendance_date: toIsoDateString(r.attendance_date),
              entry_method: r.entry_method,
              check_out_method: r.check_out_method,
              check_in_at: r.check_in_at.toISOString(),
              check_out_at: r.check_out_at?.toISOString() ?? null,
            })),
            pagination: {
              page,
              page_size: pageSize,
              total_items: totalItems,
              total_pages: Math.max(1, Math.ceil(totalItems / pageSize)),
            },
          });
        } catch (err) {
          return handleApiError(err);
        }
      },
    },
  },
});
