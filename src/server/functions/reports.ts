import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getPrisma } from "@/server/db/client";
import { checkUserPermission, requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { addDays, isoDateToUtcDate, todayInTimezone, toIsoDateString } from "@/server/memberships/dates";

export const getMembershipDashboardFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        branchId: z.string().uuid().nullable().optional(),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const branchId = data.branchId ?? null;
    await requirePermission(session, orgId, "membership_reports.view", branchId);

    const prisma = getPrisma();
    const [org, settings] = await Promise.all([
      prisma.organizations.findUnique({ where: { id: orgId }, select: { timezone: true } }),
      prisma.membership_settings.findUnique({ where: { organization_id: orgId } }),
    ]);
    const expiringDays = settings?.expiring_soon_days ?? 7;
    const today = todayInTimezone(org?.timezone ?? "UTC");
    const todayStart = new Date(`${today}T00:00:00.000Z`);

    const canViewPayments =
      session.isPlatformAdmin ||
      (await checkUserPermission(session.userId, orgId, "payments.view", branchId)).allowed;

    const subBranch = branchId ? { branch_id: branchId } : {};
    const memBranch = branchId ? { registration_branch_id: branchId } : {};

    const [
      activeMembers,
      activeSubscriptions,
      scheduledSubscriptions,
      frozenSubscriptions,
      expiringSoonSubscriptions,
      expiredSubscriptions,
      todayCheckIns,
      deniedAttemptsToday,
      pendingVerifications,
    ] = await Promise.all([
      prisma.members.count({ where: { organization_id: orgId, status: "active", ...memBranch } }),
      prisma.membership_subscriptions.count({ where: { organization_id: orgId, status: "active", ...subBranch } }),
      prisma.membership_subscriptions.count({ where: { organization_id: orgId, status: "scheduled", ...subBranch } }),
      prisma.membership_subscriptions.count({ where: { organization_id: orgId, status: "frozen", ...subBranch } }),
      prisma.membership_subscriptions.count({
        where: {
          organization_id: orgId,
          status: "active",
          end_date: { lte: isoDateToUtcDate(addDays(today, expiringDays)) },
          ...subBranch,
        },
      }),
      prisma.membership_subscriptions.count({ where: { organization_id: orgId, status: "expired", ...subBranch } }),
      prisma.attendance_records.count({
        where: { organization_id: orgId, check_in_at: { gte: todayStart }, ...subBranch },
      }),
      prisma.membership_access_attempts.count({
        where: {
          organization_id: orgId,
          access_result: "denied",
          evaluated_at: { gte: todayStart },
          ...subBranch,
        },
      }),
      canViewPayments
        ? prisma.payments.count({ where: { organization_id: orgId, status: "pending", ...subBranch } })
        : Promise.resolve(0),
    ]);

    return {
      activeMembers,
      activeSubscriptions,
      scheduledSubscriptions,
      frozenSubscriptions,
      expiringSoonSubscriptions,
      expiredSubscriptions,
      expiringSoonWindowDays: expiringDays,
      todayCheckIns,
      deniedAttemptsToday,
      pendingVerifications,
      canViewPayments,
    };
  });

export const getFinancialSummaryReportFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        branchId: z.string().uuid().nullable().optional(),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const branchId = data.branchId ?? null;
    await requirePermission(session, orgId, "membership_reports.view", branchId);
    await requirePermission(session, orgId, "payments.view", branchId);

    const prisma = getPrisma();
    const branchFilter = branchId ? { branch_id: branchId } : {};

    const [completedAgg, pendingCount, refundsAgg] = await Promise.all([
      prisma.payments.aggregate({
        where: { organization_id: orgId, status: { in: ["completed", "refunded"] }, ...branchFilter },
        _sum: { amount: true },
        _count: { id: true },
      }),
      prisma.payments.count({
        where: { organization_id: orgId, status: "pending", ...branchFilter },
      }),
      prisma.payment_refunds.aggregate({
        where: { organization_id: orgId, ...branchFilter },
        _sum: { amount: true },
        _count: { id: true },
      }),
    ]);

    const gross = Number(completedAgg._sum.amount ?? 0);
    const refunded = Number(refundsAgg._sum.amount ?? 0);

    return {
      completedPaymentsCount: completedAgg._count.id,
      grossRevenue: gross.toFixed(2),
      refundCount: refundsAgg._count.id,
      totalRefunded: refunded.toFixed(2),
      netRevenue: (gross - refunded).toFixed(2),
      pendingVerificationsCount: pendingCount,
    };
  });

export const getExpiringSubscriptionsReportFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        branchId: z.string().uuid().nullable().optional(),
        withinDays: z.number().int().min(1).max(90).optional(),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const branchId = data.branchId ?? null;
    await requirePermission(session, orgId, "membership_reports.view", branchId);
    await requirePermission(session, orgId, "subscriptions.view", branchId);

    const prisma = getPrisma();
    const settings = await prisma.membership_settings.findUnique({ where: { organization_id: orgId } });
    const days = data.withinDays ?? settings?.expiring_soon_days ?? 7;
    const today = todayInTimezone("UTC");

    const rows = await prisma.membership_subscriptions.findMany({
      where: {
        organization_id: orgId,
        status: "active",
        end_date: { lte: isoDateToUtcDate(addDays(today, days)) },
        ...(branchId ? { branch_id: branchId } : {}),
      },
      include: {
        members: { select: { id: true, member_number: true, first_name: true, last_name: true, primary_phone: true } },
        membership_plans: { select: { name: true } },
        branches: { select: { name: true } },
      },
      orderBy: { end_date: "asc" },
      take: 100,
    });

    return rows.map((s) => ({
      id: s.id,
      subscriptionNumber: s.subscription_number,
      memberId: s.member_id,
      memberNumber: s.members.member_number,
      memberName: `${s.members.first_name} ${s.members.last_name}`.trim() || s.members.member_number,
      primaryPhone: s.members.primary_phone,
      planName: s.membership_plans.name,
      branchName: s.branches.name,
      endDate: toIsoDateString(s.end_date),
    }));
  });
