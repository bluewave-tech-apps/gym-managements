import { Prisma } from "@/server/db/generated/prisma/client";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { getPrisma } from "@/server/db/client";
import { branchDayStartUtc, todayInTimezone } from "@/server/memberships/dates";
import { sanitizeSpreadsheetCell } from "@/server/members/import-export";

function branchSqlFilter(branchFilter: string[] | null, alias = "ar"): Prisma.Sql {
  if (!branchFilter) return Prisma.empty;
  if (branchFilter.length === 0) return Prisma.sql`AND FALSE`;
  return Prisma.sql`AND ${Prisma.raw(alias)}.branch_id = ANY(${branchFilter}::uuid[])`;
}

/**
 * Branch-timezone aware daily summary KPIs.
 */
export async function getDailyAttendanceSummary(
  orgId: string,
  branchFilter: string[] | null,
  targetDate?: string,
) {
  const prisma = getPrisma();
  let tz = "UTC";
  if (branchFilter && branchFilter.length === 1) {
    const b = await prisma.branches.findFirst({
      where: { id: branchFilter[0], organization_id: orgId },
      select: { timezone: true },
    });
    tz = b?.timezone || "UTC";
  } else {
    const org = await prisma.organizations.findUnique({
      where: { id: orgId },
      select: { timezone: true },
    });
    tz = org?.timezone || "UTC";
  }

  const isoDate = targetDate ?? todayInTimezone(tz);
  const startUtc = branchDayStartUtc(tz, isoDate);
  const endUtc = new Date(startUtc.getTime() + 86_400_000 - 1);

  const branchWhere = branchFilter ? { branch_id: { in: branchFilter } } : {};

  const [
    totalCheckIns,
    totalCheckOuts,
    openNow,
    qrCheckIns,
    manualCheckIns,
    overrideCheckIns,
    deniedAttempts,
    cancelledToday,
  ] = await Promise.all([
    prisma.attendance_records.count({
      where: {
        organization_id: orgId,
        ...branchWhere,
        status: { not: "cancelled" },
        check_in_at: { gte: startUtc, lte: endUtc },
      },
    }),
    prisma.attendance_records.count({
      where: {
        organization_id: orgId,
        ...branchWhere,
        status: { in: ["completed", "auto_closed"] },
        check_out_at: { gte: startUtc, lte: endUtc },
      },
    }),
    prisma.attendance_records.count({
      where: {
        organization_id: orgId,
        ...branchWhere,
        status: "open",
        check_out_at: null,
      },
    }),
    prisma.attendance_records.count({
      where: {
        organization_id: orgId,
        ...branchWhere,
        status: { not: "cancelled" },
        entry_method: "qr",
        check_in_at: { gte: startUtc, lte: endUtc },
      },
    }),
    prisma.attendance_records.count({
      where: {
        organization_id: orgId,
        ...branchWhere,
        status: { not: "cancelled" },
        entry_method: "manual_search",
        check_in_at: { gte: startUtc, lte: endUtc },
      },
    }),
    prisma.attendance_records.count({
      where: {
        organization_id: orgId,
        ...branchWhere,
        status: { not: "cancelled" },
        entry_method: "override",
        check_in_at: { gte: startUtc, lte: endUtc },
      },
    }),
    prisma.membership_access_attempts.count({
      where: {
        organization_id: orgId,
        ...branchWhere,
        access_result: "denied",
        evaluated_at: { gte: startUtc, lte: endUtc },
      },
    }),
    prisma.attendance_records.count({
      where: {
        organization_id: orgId,
        ...branchWhere,
        status: "cancelled",
        cancelled_at: { gte: startUtc, lte: endUtc },
      },
    }),
  ]);

  return {
    date: isoDate,
    timezone: tz,
    totalCheckIns,
    totalCheckOuts,
    openNow,
    qrCheckIns,
    manualCheckIns,
    overrideCheckIns,
    deniedAttempts,
    cancelledToday,
  };
}

/**
 * Full server-side PostgreSQL analytics: daily trend, peak hours (branch local TZ),
 * by branch, by membership plan, denied reasons, avg visits/duration, inactive members.
 */
export async function getAttendanceAnalytics(
  orgId: string,
  branchFilter: string[] | null,
  params: { dateFrom?: string; dateTo?: string; inactiveDaysThreshold?: number },
) {
  const prisma = getPrisma();
  const org = await prisma.organizations.findUnique({ where: { id: orgId }, select: { timezone: true } });
  const fallbackTz = org?.timezone || "UTC";
  const today = todayInTimezone(fallbackTz);
  const dateTo = params.dateTo ?? today;
  const dateFrom =
    params.dateFrom ??
    new Date(Date.parse(`${dateTo}T00:00:00Z`) - 29 * 86_400_000).toISOString().slice(0, 10);
  const inactiveDays = params.inactiveDaysThreshold ?? 14;
  const bf = branchSqlFilter(branchFilter, "ar");
  const bfMaa = branchSqlFilter(branchFilter, "maa");

  const [byBranch, byDay, peakHours, byPlan, deniedBreakdown, durationAndAvg, inactiveMembers] =
    await Promise.all([
      prisma.$queryRaw<Array<{ branch_id: string; branch_name: string; check_ins: bigint; open_now: bigint }>>`
        SELECT
          b.id AS branch_id,
          b.name AS branch_name,
          COUNT(ar.id) FILTER (WHERE ar.status <> 'cancelled' AND ar.attendance_date BETWEEN ${dateFrom}::date AND ${dateTo}::date) AS check_ins,
          COUNT(ar.id) FILTER (WHERE ar.status = 'open' AND ar.check_out_at IS NULL) AS open_now
        FROM public.branches b
        LEFT JOIN public.attendance_records ar
          ON ar.organization_id = b.organization_id AND ar.branch_id = b.id
        WHERE b.organization_id = ${orgId}::uuid
          ${branchFilter ? Prisma.sql`AND b.id = ANY(${branchFilter}::uuid[])` : Prisma.empty}
        GROUP BY b.id, b.name
        ORDER BY check_ins DESC
      `,
      prisma.$queryRaw<Array<{ day: Date; check_ins: bigint; unique_members: bigint }>>`
        SELECT
          ar.attendance_date AS day,
          COUNT(*) AS check_ins,
          COUNT(DISTINCT ar.member_id) AS unique_members
        FROM public.attendance_records ar
        WHERE ar.organization_id = ${orgId}::uuid
          AND ar.status <> 'cancelled'
          AND ar.attendance_date BETWEEN ${dateFrom}::date AND ${dateTo}::date
          ${bf}
        GROUP BY ar.attendance_date
        ORDER BY ar.attendance_date ASC
      `,
      prisma.$queryRaw<Array<{ hour: number; check_ins: bigint }>>`
        SELECT
          EXTRACT(HOUR FROM (ar.check_in_at AT TIME ZONE COALESCE(NULLIF(b.timezone, ''), 'UTC')))::int AS hour,
          COUNT(*) AS check_ins
        FROM public.attendance_records ar
        JOIN public.branches b ON b.organization_id = ar.organization_id AND b.id = ar.branch_id
        WHERE ar.organization_id = ${orgId}::uuid
          AND ar.status <> 'cancelled'
          AND ar.attendance_date BETWEEN ${dateFrom}::date AND ${dateTo}::date
          ${bf}
        GROUP BY hour
        ORDER BY hour ASC
      `,
      prisma.$queryRaw<Array<{ plan_name: string; check_ins: bigint }>>`
        SELECT
          COALESCE(mp.name, 'No Plan / Override') AS plan_name,
          COUNT(*) AS check_ins
        FROM public.attendance_records ar
        LEFT JOIN public.membership_subscriptions ms
          ON ms.organization_id = ar.organization_id AND ms.id = ar.subscription_id
        LEFT JOIN public.membership_plans mp
          ON mp.organization_id = ms.organization_id AND mp.id = ms.plan_id
        WHERE ar.organization_id = ${orgId}::uuid
          AND ar.status <> 'cancelled'
          AND ar.attendance_date BETWEEN ${dateFrom}::date AND ${dateTo}::date
          ${bf}
        GROUP BY plan_name
        ORDER BY check_ins DESC
        LIMIT 10
      `,
      prisma.$queryRaw<Array<{ reason: string; count: bigint }>>`
        SELECT
          COALESCE(maa.denial_reason_code, 'UNKNOWN') AS reason,
          COUNT(*) AS count
        FROM public.membership_access_attempts maa
        WHERE maa.organization_id = ${orgId}::uuid
          AND maa.access_result = 'denied'
          AND maa.evaluated_at >= ${dateFrom}::date::timestamptz
          AND maa.evaluated_at < (${dateTo}::date + 1)::timestamptz
          ${bfMaa}
        GROUP BY reason
        ORDER BY count DESC
        LIMIT 15
      `,
      prisma.$queryRaw<Array<{ total_visits: bigint; unique_members: bigint; avg_duration_minutes: number | null }>>`
        SELECT
          COUNT(*) AS total_visits,
          COUNT(DISTINCT ar.member_id) AS unique_members,
          AVG(EXTRACT(EPOCH FROM (ar.check_out_at - ar.check_in_at)) / 60.0)
            FILTER (WHERE ar.check_out_at IS NOT NULL) AS avg_duration_minutes
        FROM public.attendance_records ar
        WHERE ar.organization_id = ${orgId}::uuid
          AND ar.status <> 'cancelled'
          AND ar.attendance_date BETWEEN ${dateFrom}::date AND ${dateTo}::date
          ${bf}
      `,
      prisma.$queryRaw<Array<{ id: string; member_number: string; full_name: string; last_visit_at: Date | null }>>`
        SELECT
          m.id,
          m.member_number,
          btrim(m.first_name || ' ' || m.last_name) AS full_name,
          MAX(ar.check_in_at) AS last_visit_at
        FROM public.members m
        LEFT JOIN public.attendance_records ar
          ON ar.organization_id = m.organization_id AND ar.member_id = m.id AND ar.status <> 'cancelled'
        WHERE m.organization_id = ${orgId}::uuid
          AND m.status = 'active'
          ${branchFilter ? Prisma.sql`AND m.registration_branch_id = ANY(${branchFilter}::uuid[])` : Prisma.empty}
        GROUP BY m.id, m.member_number, m.first_name, m.last_name
        HAVING MAX(ar.check_in_at) IS NULL OR MAX(ar.check_in_at) < now() - make_interval(days => ${inactiveDays})
        ORDER BY MAX(ar.check_in_at) ASC NULLS FIRST
        LIMIT 25
      `,
    ]);

  const statsRow = durationAndAvg[0];
  const totalVisits = Number(statsRow?.total_visits ?? 0);
  const uniqueMembers = Number(statsRow?.unique_members ?? 0);

  return {
    range: { dateFrom, dateTo },
    totals: {
      totalVisits,
      uniqueMembers,
      avgVisitsPerMember: uniqueMembers > 0 ? Number((totalVisits / uniqueMembers).toFixed(2)) : 0,
      avgDurationMinutes:
        statsRow?.avg_duration_minutes !== null && statsRow?.avg_duration_minutes !== undefined
          ? Math.round(Number(statsRow.avg_duration_minutes))
          : null,
    },
    byBranch: byBranch.map((r) => ({
      branchId: r.branch_id,
      branchName: r.branch_name,
      checkIns: Number(r.check_ins),
      openNow: Number(r.open_now),
    })),
    byDay: byDay.map((r) => ({
      date: r.day.toISOString().slice(0, 10),
      checkIns: Number(r.check_ins),
      uniqueMembers: Number(r.unique_members),
    })),
    peakHours: Array.from({ length: 24 }, (_, hour) => {
      const hit = peakHours.find((p) => p.hour === hour);
      return { hour, label: `${String(hour).padStart(2, "0")}:00`, checkIns: Number(hit?.check_ins ?? 0) };
    }),
    byPlan: byPlan.map((r) => ({ planName: r.plan_name, checkIns: Number(r.check_ins) })),
    deniedBreakdown: deniedBreakdown.map((r) => ({ reason: r.reason, count: Number(r.count) })),
    inactiveMembers: inactiveMembers.map((m) => ({
      id: m.id,
      memberNumber: m.member_number,
      fullName: m.full_name || m.member_number,
      lastVisitAt: m.last_visit_at?.toISOString() ?? null,
    })),
  };
}

export async function exportAttendanceData(
  orgId: string,
  branchFilter: string[] | null,
  params: { dateFrom?: string; dateTo?: string; status?: string; format: "csv" | "xlsx" },
): Promise<{ filename: string; mimeType: string; contentBase64: string; rowCount: number }> {
  const prisma = getPrisma();
  const rows = await prisma.attendance_records.findMany({
    where: {
      organization_id: orgId,
      ...(branchFilter ? { branch_id: { in: branchFilter } } : {}),
      ...(params.status ? { status: params.status } : {}),
      ...(params.dateFrom || params.dateTo
        ? {
            attendance_date: {
              ...(params.dateFrom ? { gte: new Date(`${params.dateFrom}T00:00:00Z`) } : {}),
              ...(params.dateTo ? { lte: new Date(`${params.dateTo}T00:00:00Z`) } : {}),
            },
          }
        : {}),
    },
    include: {
      branches: { select: { name: true } },
      members: { select: { member_number: true, first_name: true, last_name: true } },
      access_devices: { select: { name: true } },
    },
    orderBy: { check_in_at: "desc" },
    take: 10_000,
  });

  const flat = rows.map((r) => ({
    Date: sanitizeSpreadsheetCell(r.attendance_date.toISOString().slice(0, 10)),
    Branch: sanitizeSpreadsheetCell(r.branches.name),
    MemberCode: sanitizeSpreadsheetCell(r.members.member_number),
    MemberName: sanitizeSpreadsheetCell(`${r.members.first_name} ${r.members.last_name}`.trim()),
    Status: sanitizeSpreadsheetCell(r.status),
    EntryMethod: sanitizeSpreadsheetCell(r.entry_method),
    CheckInAt: sanitizeSpreadsheetCell(r.check_in_at.toISOString()),
    CheckOutAt: sanitizeSpreadsheetCell(r.check_out_at?.toISOString() ?? ""),
    CheckOutMethod: sanitizeSpreadsheetCell(r.check_out_method ?? ""),
    Device: sanitizeSpreadsheetCell(r.access_devices?.name ?? r.device_id ?? ""),
  }));

  const stamp = new Date().toISOString().slice(0, 10);

  if (params.format === "xlsx") {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Attendance");
    ws.columns = [
      { header: "Date", key: "Date", width: 14 },
      { header: "Branch", key: "Branch", width: 20 },
      { header: "Member Code", key: "MemberCode", width: 16 },
      { header: "Member Name", key: "MemberName", width: 26 },
      { header: "Status", key: "Status", width: 14 },
      { header: "Entry Method", key: "EntryMethod", width: 15 },
      { header: "Check In (UTC)", key: "CheckInAt", width: 24 },
      { header: "Check Out (UTC)", key: "CheckOutAt", width: 24 },
      { header: "Check Out Method", key: "CheckOutMethod", width: 16 },
      { header: "Device", key: "Device", width: 18 },
    ];
    ws.addRows(flat);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    return {
      filename: `attendance-${stamp}.xlsx`,
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      contentBase64: buf.toString("base64"),
      rowCount: flat.length,
    };
  }

  const csv = Papa.unparse(flat);
  return {
    filename: `attendance-${stamp}.csv`,
    mimeType: "text/csv;charset=utf-8",
    contentBase64: Buffer.from(csv, "utf8").toString("base64"),
    rowCount: flat.length,
  };
}
