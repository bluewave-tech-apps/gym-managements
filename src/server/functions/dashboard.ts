import { createServerFn } from "@tanstack/react-start";
import { getPrisma } from "@/server/db/client";
import { checkUserPermission, requireActiveSession } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { addDays, isoDateToUtcDate, todayInTimezone } from "@/server/memberships/dates";

export interface DashboardStat {
  id: string;
  label: string;
  value: string;
  rawValue?: number;
  delta: string;
  deltaTone: "positive" | "negative" | "neutral";
}

export interface DashboardSummary {
  stats: DashboardStat[];
  weeklyCheckIns: { day: string; checkIns: number }[];
  recentActivity: {
    id: string;
    label: string;
    detail: string;
    time: string;
    action?: string;
    entityType?: string;
    createdAtIso?: string;
  }[];
}

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const getDashboardSummary = createServerFn({ method: "GET" }).handler(
  async (): Promise<DashboardSummary> => {
    const session = await requireActiveSession();
    const orgId = session.activeOrganizationId ? resolveActiveOrgId(session) : null;

    if (!orgId) {
      return { stats: [], weeklyCheckIns: [], recentActivity: [] };
    }

    const prisma = getPrisma();
    const [canViewMembers, canViewAttendance, canViewPayments, canViewSubs, canViewAudit] = await Promise.all([
      session.isPlatformAdmin ||
        checkUserPermission(session.userId, orgId, "members.view", null).then((r) => r.allowed),
      session.isPlatformAdmin ||
        checkUserPermission(session.userId, orgId, "attendance.view", null).then((r) => r.allowed),
      session.isPlatformAdmin ||
        checkUserPermission(session.userId, orgId, "payments.view", null).then((r) => r.allowed),
      session.isPlatformAdmin ||
        checkUserPermission(session.userId, orgId, "subscriptions.view", null).then((r) => r.allowed),
      session.isPlatformAdmin ||
        checkUserPermission(session.userId, orgId, "audit.view", null).then((r) => r.allowed),
    ]);

    const today = todayInTimezone("UTC");
    const todayStart = new Date(`${today}T00:00:00.000Z`);
    const monthStart = new Date(`${today.slice(0, 7)}-01T00:00:00.000Z`);
    const sevenDaysAgo = new Date(todayStart.getTime() - 6 * 86_400_000);

    const [
      activeMembersCount,
      checkInsTodayCount,
      revenueMonthAgg,
      expiringCount,
      recentAttendanceRows,
      recentAuditRows,
    ] = await Promise.all([
      canViewMembers
        ? prisma.members.count({ where: { organization_id: orgId, status: "active" } })
        : Promise.resolve(null),
      canViewAttendance
        ? prisma.attendance_records.count({
            where: { organization_id: orgId, check_in_at: { gte: todayStart } },
          })
        : Promise.resolve(null),
      canViewPayments
        ? prisma.payments.aggregate({
            where: {
              organization_id: orgId,
              status: "completed",
              payment_date: { gte: monthStart },
            },
            _sum: { amount: true },
          })
        : Promise.resolve(null),
      canViewSubs
        ? prisma.membership_subscriptions.count({
            where: {
              organization_id: orgId,
              status: "active",
              end_date: { lte: isoDateToUtcDate(addDays(today, 7)) },
            },
          })
        : Promise.resolve(null),
      canViewAttendance
        ? prisma.attendance_records.findMany({
            where: { organization_id: orgId, check_in_at: { gte: sevenDaysAgo } },
            select: { check_in_at: true },
          })
        : Promise.resolve([]),
      canViewAudit
        ? prisma.audit_logs.findMany({
            where: { organization_id: orgId },
            orderBy: { created_at: "desc" },
            take: 6,
          })
        : Promise.resolve([]),
    ]);

    const stats: DashboardStat[] = [];
    if (activeMembersCount !== null) {
      stats.push({
        id: "active-members",
        label: "Active members",
        value: activeMembersCount.toLocaleString(),
        rawValue: activeMembersCount,
        delta: "Live",
        deltaTone: "neutral",
      });
    }
    if (checkInsTodayCount !== null) {
      stats.push({
        id: "checkins-today",
        label: "Check-ins today",
        value: checkInsTodayCount.toLocaleString(),
        rawValue: checkInsTodayCount,
        delta: "Live",
        deltaTone: "positive",
      });
    }
    if (revenueMonthAgg !== null) {
      const revenueNum = Number(revenueMonthAgg._sum.amount ?? 0);
      stats.push({
        id: "revenue-month",
        label: "Revenue (month)",
        value: revenueNum.toLocaleString(undefined, {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }),
        rawValue: revenueNum,
        delta: "Completed",
        deltaTone: "positive",
      });
    }
    if (expiringCount !== null) {
      stats.push({
        id: "expiring",
        label: "Expiring in 7 days",
        value: expiringCount.toLocaleString(),
        rawValue: expiringCount,
        delta: expiringCount > 0 ? "Needs follow-up" : "All clear",
        deltaTone: expiringCount > 0 ? "neutral" : "positive",
      });
    }

    // Aggregate last 7 days check-ins by day
    const dayCounts = new Map<string, number>();
    for (let i = 6; i >= 0; i--) {
      const d = addDays(today, -i);
      dayCounts.set(d, 0);
    }
    for (const row of recentAttendanceRows) {
      const d = row.check_in_at.toISOString().slice(0, 10);
      if (dayCounts.has(d)) dayCounts.set(d, (dayCounts.get(d) ?? 0) + 1);
    }

    const weeklyCheckIns = Array.from(dayCounts.entries()).map(([iso, checkIns]) => ({
      day: DAY_LABELS[new Date(`${iso}T00:00:00Z`).getUTCDay()] ?? iso.slice(5),
      checkIns,
    }));

    const recentActivity = recentAuditRows.map((a) => ({
      id: a.id,
      label: a.action.replace(/[._]/g, " "),
      detail: a.entity_type.replace(/_/g, " "),
      time: a.created_at.toLocaleTimeString(),
      action: a.action,
      entityType: a.entity_type,
      createdAtIso: a.created_at.toISOString(),
    }));

    return { stats, weeklyCheckIns, recentActivity };
  },
);
