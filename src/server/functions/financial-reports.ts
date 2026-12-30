import { createServerFn } from "@tanstack/react-start";
import type { Prisma } from "@/server/db/generated/prisma/client";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logSecurityEvent } from "@/server/lib/audit";
import { enforceRateLimit, RATE_LIMITS } from "@/server/lib/rate-limit";
import { buildCsvDocument, fromMinor, toMinor } from "@/server/finance/money";
import { financialFilterSchema, financialReportQuerySchema } from "@/features/finance/schemas";

function buildDateRange(dateFrom?: string, dateTo?: string) {
  if (!dateFrom && !dateTo) return undefined;
  return {
    ...(dateFrom ? { gte: new Date(`${dateFrom}T00:00:00.000Z`) } : {}),
    ...(dateTo ? { lte: new Date(`${dateTo}T23:59:59.999Z`) } : {}),
  };
}

export const getFinanceOverviewFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => financialFilterSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "financial_reports.view", data.branchId ?? null);
    const prisma = getPrisma();

    const org = await prisma.organizations.findUnique({ where: { id: orgId }, select: { currency_code: true } });
    if (!org) throw AppError.notFound("Organization");
    const currencyCode = data.currencyCode ?? org.currency_code;
    const todayIso = new Date().toISOString().slice(0, 10);
    const payDateFilter = buildDateRange(data.dateFrom ?? todayIso, data.dateTo ?? todayIso);

    const branchFilter = data.branchId ? { branch_id: data.branchId } : {};
    const payWhere: Prisma.paymentsWhereInput = {
      organization_id: orgId,
      currency_code: currencyCode,
      ...branchFilter,
      ...(data.paymentMethodId ? { payment_method_id: data.paymentMethodId } : {}),
      ...(data.employeeUserId ? { received_by: data.employeeUserId } : {}),
    };

    const [
      completedPayments,
      pendingTransfersCount,
      refundsAgg,
      openRegistersCount,
      activeShiftsCount,
      pendingReconsCount,
      discrepanciesCount,
      recentPayments,
      recentRefunds,
      recentInvoices,
    ] = await Promise.all([
      prisma.payments.findMany({
        where: {
          ...payWhere,
          status: { in: ["completed", "refunded"] },
          ...(payDateFilter ? { payment_date: payDateFilter } : {}),
        },
        select: { amount: true, payment_methods: { select: { code: true } } },
      }),
      prisma.payments.count({ where: { ...payWhere, status: "awaiting_verification" } }),
      prisma.payment_refunds.aggregate({
        where: {
          organization_id: orgId,
          currency_code: currencyCode,
          ...branchFilter,
          ...(payDateFilter ? { processed_at: payDateFilter } : {}),
        },
        _sum: { amount: true },
        _count: { id: true },
      }),
      prisma.cash_registers.count({ where: { organization_id: orgId, status: "active", ...branchFilter } }),
      prisma.cash_shifts.count({ where: { organization_id: orgId, status: "open", ...branchFilter } }),
      prisma.cash_reconciliations.count({ where: { organization_id: orgId, status: "submitted", ...branchFilter } }),
      prisma.cash_shifts.count({
        where: {
          organization_id: orgId,
          ...branchFilter,
          difference_amount: { not: 0 },
          status: { in: ["pending_reconciliation", "discrepancy_rejected"] },
        },
      }),
      prisma.payments.findMany({
        where: { organization_id: orgId, ...branchFilter },
        include: {
          members: { select: { first_name: true, last_name: true, member_number: true } },
          payment_methods: { select: { name: true } },
        },
        orderBy: { payment_date: "desc" },
        take: 6,
      }),
      prisma.refund_requests.findMany({
        where: { organization_id: orgId, ...branchFilter },
        include: { members: { select: { first_name: true, last_name: true, member_number: true } } },
        orderBy: { created_at: "desc" },
        take: 6,
      }),
      prisma.invoices.findMany({
        where: { organization_id: orgId, ...branchFilter },
        include: { members: { select: { first_name: true, last_name: true, member_number: true } } },
        orderBy: { issue_date: "desc" },
        take: 6,
      }),
    ]);

    let totalMinor = 0;
    let cashMinor = 0;
    let bankMinor = 0;
    for (const p of completedPayments) {
      const m = toMinor(p.amount.toFixed(2));
      totalMinor += m;
      if (p.payment_methods.code === "cash") cashMinor += m;
      if (p.payment_methods.code === "bank_transfer") bankMinor += m;
    }
    const refundedMinor = refundsAgg._sum.amount ? toMinor(refundsAgg._sum.amount.toFixed(2)) : 0;

    return {
      currencyCode,
      totalPaymentsToday: fromMinor(totalMinor),
      totalCashPayments: fromMinor(cashMinor),
      totalBankTransfers: fromMinor(bankMinor),
      pendingBankTransfersCount: pendingTransfersCount,
      totalRefunds: fromMinor(refundedMinor),
      refundsCount: refundsAgg._count.id,
      netCollectedAmount: fromMinor(totalMinor - refundedMinor),
      openCashRegistersCount: openRegistersCount,
      activeCashShiftsCount: activeShiftsCount,
      shiftsAwaitingReconciliationCount: pendingReconsCount,
      cashDiscrepanciesCount: discrepanciesCount,
      recentPayments: recentPayments.map((p) => ({
        id: p.id,
        paymentNumber: p.payment_number,
        memberName: `${p.members.first_name} ${p.members.last_name}`.trim() || p.members.member_number,
        methodName: p.payment_methods.name,
        amount: p.amount.toFixed(2),
        currencyCode: p.currency_code,
        status: p.status,
        paymentDate: p.payment_date.toISOString(),
      })),
      recentRefunds: recentRefunds.map((r) => ({
        id: r.id,
        requestNumber: r.request_number,
        memberName: `${r.members.first_name} ${r.members.last_name}`.trim() || r.members.member_number,
        requestedAmount: r.requested_amount.toFixed(2),
        currencyCode: r.currency_code,
        status: r.status,
        createdAt: r.created_at.toISOString(),
      })),
      recentInvoices: recentInvoices.map((i) => ({
        id: i.id,
        invoiceNumber: i.invoice_number,
        memberName: `${i.members.first_name} ${i.members.last_name}`.trim() || i.members.member_number,
        totalAmount: i.total_amount.toFixed(2),
        currencyCode: i.currency_code,
        status: i.status,
        issueDate: i.issue_date.toISOString(),
      })),
    };
  });

export interface FinancialReportTableResult {
  title: string;
  columns: string[];
  rows: Array<Array<string | number>>;
}

async function computeReport(orgId: string, data: ReturnType<typeof financialReportQuerySchema.parse>): Promise<FinancialReportTableResult> {
  const prisma = getPrisma();
  const branchFilter = data.branchId ? { branch_id: data.branchId } : {};
  const range = buildDateRange(data.dateFrom, data.dateTo);

  switch (data.reportType) {
    case "daily_payments":
    case "monthly_payments": {
      const payments = await prisma.payments.findMany({
        where: {
          organization_id: orgId,
          status: { in: ["completed", "refunded"] },
          ...branchFilter,
          ...(data.paymentMethodId ? { payment_method_id: data.paymentMethodId } : {}),
          ...(data.currencyCode ? { currency_code: data.currencyCode } : {}),
          ...(range ? { payment_date: range } : {}),
        },
        select: { payment_date: true, amount: true, currency_code: true },
        orderBy: { payment_date: "desc" },
        take: 5000,
      });
      const buckets = new Map<string, { count: number; totalMinor: number; currency: string }>();
      for (const p of payments) {
        const period =
          data.reportType === "daily_payments"
            ? p.payment_date.toISOString().slice(0, 10)
            : p.payment_date.toISOString().slice(0, 7);
        const key = `${period}|${p.currency_code}`;
        const cur = buckets.get(key) ?? { count: 0, totalMinor: 0, currency: p.currency_code };
        cur.count += 1;
        cur.totalMinor += toMinor(p.amount.toFixed(2));
        buckets.set(key, cur);
      }
      return {
        title: data.reportType === "daily_payments" ? "Daily Payments" : "Monthly Payments",
        columns: ["Period", "Currency", "Payments Count", "Total Amount"],
        rows: Array.from(buckets.entries()).map(([k, v]) => [k.split("|")[0] ?? "", v.currency, v.count, fromMinor(v.totalMinor)]),
      };
    }

    case "payment_methods": {
      const payments = await prisma.payments.findMany({
        where: {
          organization_id: orgId,
          status: { in: ["completed", "refunded"] },
          ...branchFilter,
          ...(data.currencyCode ? { currency_code: data.currencyCode } : {}),
          ...(range ? { payment_date: range } : {}),
        },
        include: { payment_methods: { select: { name: true } } },
        take: 5000,
      });
      const map = new Map<string, { count: number; totalMinor: number; currency: string }>();
      for (const p of payments) {
        const key = `${p.payment_methods.name}|${p.currency_code}`;
        const cur = map.get(key) ?? { count: 0, totalMinor: 0, currency: p.currency_code };
        cur.count += 1;
        cur.totalMinor += toMinor(p.amount.toFixed(2));
        map.set(key, cur);
      }
      return {
        title: "Payment Methods Breakdown",
        columns: ["Payment Method", "Currency", "Count", "Gross Collected"],
        rows: Array.from(map.entries()).map(([k, v]) => [k.split("|")[0] ?? "", v.currency, v.count, fromMinor(v.totalMinor)]),
      };
    }

    case "branch_revenue": {
      const payments = await prisma.payments.findMany({
        where: {
          organization_id: orgId,
          status: { in: ["completed", "refunded"] },
          ...branchFilter,
          ...(range ? { payment_date: range } : {}),
        },
        include: { branches: { select: { name: true } } },
        take: 5000,
      });
      const map = new Map<string, { count: number; totalMinor: number; currency: string }>();
      for (const p of payments) {
        const key = `${p.branches.name}|${p.currency_code}`;
        const cur = map.get(key) ?? { count: 0, totalMinor: 0, currency: p.currency_code };
        cur.count += 1;
        cur.totalMinor += toMinor(p.amount.toFixed(2));
        map.set(key, cur);
      }
      return {
        title: "Branch Revenue",
        columns: ["Branch", "Currency", "Payments Count", "Gross Revenue"],
        rows: Array.from(map.entries()).map(([k, v]) => [k.split("|")[0] ?? "", v.currency, v.count, fromMinor(v.totalMinor)]),
      };
    }

    case "employee_collections": {
      const payments = await prisma.payments.findMany({
        where: {
          organization_id: orgId,
          status: { in: ["completed", "refunded"] },
          ...branchFilter,
          ...(range ? { payment_date: range } : {}),
        },
        include: { app_users_payments_received_byToapp_users: { select: { full_name: true } } },
        take: 5000,
      });
      const map = new Map<string, { count: number; totalMinor: number; currency: string }>();
      for (const p of payments) {
        const key = `${p.app_users_payments_received_byToapp_users.full_name}|${p.currency_code}`;
        const cur = map.get(key) ?? { count: 0, totalMinor: 0, currency: p.currency_code };
        cur.count += 1;
        cur.totalMinor += toMinor(p.amount.toFixed(2));
        map.set(key, cur);
      }
      return {
        title: "Employee Collections",
        columns: ["Employee", "Currency", "Payments Recorded", "Total Collected"],
        rows: Array.from(map.entries()).map(([k, v]) => [k.split("|")[0] ?? "", v.currency, v.count, fromMinor(v.totalMinor)]),
      };
    }

    case "refunds": {
      const rows = await prisma.payment_refunds.findMany({
        where: { organization_id: orgId, ...branchFilter, ...(range ? { processed_at: range } : {}) },
        include: {
          payments: { select: { payment_number: true } },
          branches: { select: { name: true } },
          app_users: { select: { full_name: true } },
        },
        orderBy: { processed_at: "desc" },
        take: 1000,
      });
      return {
        title: "Refunds",
        columns: ["Refund #", "Payment #", "Branch", "Amount", "Currency", "Reason", "Processed By", "Date"],
        rows: rows.map((r) => [
          r.refund_number,
          r.payments.payment_number,
          r.branches.name,
          r.amount.toFixed(2),
          r.currency_code,
          r.reason,
          r.app_users.full_name,
          r.processed_at.toISOString().slice(0, 10),
        ]),
      };
    }

    case "cash_shift_performance": {
      const rows = await prisma.cash_shifts.findMany({
        where: { organization_id: orgId, ...branchFilter, ...(range ? { opened_at: range } : {}) },
        include: {
          branches: { select: { name: true } },
          cash_registers: { select: { register_code: true } },
          employees: { include: { app_users: { select: { full_name: true } } } },
        },
        orderBy: { opened_at: "desc" },
        take: 500,
      });
      return {
        title: "Cash Shift Performance",
        columns: ["Shift #", "Branch", "Register", "Employee", "Opening", "Expected", "Actual", "Difference", "Currency", "Status"],
        rows: rows.map((s) => [
          s.shift_number,
          s.branches.name,
          s.cash_registers.register_code,
          s.employees.app_users?.full_name ?? s.employees.employee_number,
          s.opening_balance.toFixed(2),
          s.expected_closing_balance?.toFixed(2) ?? "-",
          s.actual_closing_balance?.toFixed(2) ?? "-",
          s.difference_amount?.toFixed(2) ?? "-",
          s.currency_code,
          s.status,
        ]),
      };
    }

    case "cash_discrepancies": {
      const rows = await prisma.cash_shifts.findMany({
        where: {
          organization_id: orgId,
          ...branchFilter,
          difference_amount: { not: 0 },
          ...(range ? { opened_at: range } : {}),
        },
        include: {
          branches: { select: { name: true } },
          cash_registers: { select: { register_code: true } },
          employees: { include: { app_users: { select: { full_name: true } } } },
        },
        orderBy: { opened_at: "desc" },
        take: 500,
      });
      return {
        title: "Cash Discrepancies",
        columns: ["Shift #", "Branch", "Register", "Employee", "Expected", "Actual", "Variance", "Currency", "Status"],
        rows: rows.map((s) => [
          s.shift_number,
          s.branches.name,
          s.cash_registers.register_code,
          s.employees.app_users?.full_name ?? s.employees.employee_number,
          s.expected_closing_balance?.toFixed(2) ?? "-",
          s.actual_closing_balance?.toFixed(2) ?? "-",
          s.difference_amount?.toFixed(2) ?? "0.00",
          s.currency_code,
          s.status,
        ]),
      };
    }

    case "discount_usage": {
      const rows = await prisma.applied_discounts.findMany({
        where: { organization_id: orgId, ...branchFilter, ...(range ? { created_at: range } : {}) },
        include: {
          branches: { select: { name: true } },
          members: { select: { first_name: true, last_name: true, member_number: true } },
        },
        orderBy: { created_at: "desc" },
        take: 1000,
      });
      return {
        title: "Discount Usage",
        columns: ["Date", "Branch", "Member", "Code", "Discount Name", "Type", "Amount", "Currency"],
        rows: rows.map((d) => [
          d.created_at.toISOString().slice(0, 10),
          d.branches.name,
          `${d.members.first_name} ${d.members.last_name}`.trim() || d.members.member_number,
          d.code_snapshot ?? "-",
          d.name_snapshot,
          d.discount_type_snapshot,
          d.computed_amount.toFixed(2),
          d.currency_code,
        ]),
      };
    }

    case "pending_bank_transfers": {
      const rows = await prisma.payments.findMany({
        where: {
          organization_id: orgId,
          status: "awaiting_verification",
          ...branchFilter,
        },
        include: {
          branches: { select: { name: true } },
          members: { select: { first_name: true, last_name: true, member_number: true } },
          app_users_payments_received_byToapp_users: { select: { full_name: true } },
        },
        orderBy: { submitted_at: "asc" },
        take: 500,
      });
      return {
        title: "Outstanding Bank Transfer Verification",
        columns: ["Payment #", "Branch", "Member", "Reference", "Bank", "Amount", "Currency", "Recorded By", "Submitted At"],
        rows: rows.map((p) => [
          p.payment_number,
          p.branches.name,
          `${p.members.first_name} ${p.members.last_name}`.trim() || p.members.member_number,
          p.transaction_reference ?? "-",
          p.transfer_bank_name ?? "-",
          p.amount.toFixed(2),
          p.currency_code,
          p.app_users_payments_received_byToapp_users.full_name,
          p.submitted_at?.toISOString().slice(0, 10) ?? "-",
        ]),
      };
    }
  }
}

export const getFinancialReportFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => financialReportQuerySchema.parse(input))
  .handler(async ({ data }): Promise<FinancialReportTableResult> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "financial_reports.view", data.branchId ?? null);
    return computeReport(orgId, data);
  });

export const exportFinancialReportCsvFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => financialReportQuerySchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    enforceRateLimit(`financial_export:${session.userId}`, RATE_LIMITS.financialExport);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "financial_reports.export", data.branchId ?? null);
    const meta = getRequestMeta();

    const report = await computeReport(orgId, data);
    await logSecurityEvent({
      organizationId: orgId,
      branchId: data.branchId ?? null,
      actorUserId: session.userId,
      eventType: "financial_export",
      severity: "info",
      metadata: { dataset: data.reportType, rowCount: report.rows.length },
      ...meta,
    });

    const csv = buildCsvDocument(report.columns, report.rows);
    return { fileName: `${data.reportType}-${new Date().toISOString().slice(0, 10)}.csv`, csv };
  });
