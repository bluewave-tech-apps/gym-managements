import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { Prisma } from "@/server/db/generated/prisma/client";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { checkUserPermission, requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { calculateCashShiftSummary } from "@/server/finance/cash";
import { assertSupportedCurrency } from "@/server/finance/currency";
import {
  closeCashShiftSchema,
  createCashRegisterSchema,
  decideReconciliationSchema,
  listCashShiftsSchema,
  openCashShiftSchema,
  recordCashMovementSchema,
  updateCashRegisterSchema,
} from "@/features/finance/schemas";
import type { PaginatedResult } from "@/types/api";

// -----------------------------------------------------------------------------
// Cash Registers
// -----------------------------------------------------------------------------
export const listCashRegistersFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), branchId: z.string().uuid().nullable().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "cash_registers.view", data.branchId ?? null);
    const prisma = getPrisma();

    const rows = await prisma.cash_registers.findMany({
      where: { organization_id: orgId, ...(data.branchId ? { branch_id: data.branchId } : {}) },
      include: {
        branches: { select: { id: true, name: true } },
        cash_shifts: {
          where: { status: "open" },
          take: 1,
          include: {
            employees: { include: { app_users: { select: { full_name: true } } } },
          },
        },
      },
      orderBy: [{ branches: { name: "asc" } }, { register_code: "asc" }],
    });

    return rows.map((r) => ({
      id: r.id,
      branchId: r.branch_id,
      branchName: r.branches.name,
      registerCode: r.register_code,
      name: r.name,
      description: r.description,
      status: r.status,
      activeShift: r.cash_shifts[0]
        ? {
            id: r.cash_shifts[0].id,
            shiftNumber: r.cash_shifts[0].shift_number,
            openedAt: r.cash_shifts[0].opened_at.toISOString(),
            openingBalance: r.cash_shifts[0].opening_balance.toFixed(2),
            currencyCode: r.cash_shifts[0].currency_code,
            responsibleEmployeeName: r.cash_shifts[0].employees.app_users?.full_name ?? r.cash_shifts[0].employees.employee_number,
          }
        : null,
    }));
  });

export const createCashRegisterFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createCashRegisterSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "cash_registers.create", data.branchId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const branch = await prisma.branches.findFirst({ where: { id: data.branchId, organization_id: orgId, status: "active" } });
    if (!branch) throw AppError.notFound("Active branch");

    const created = await prisma.cash_registers.create({
      data: {
        organization_id: orgId,
        branch_id: data.branchId,
        register_code: data.registerCode,
        name: data.name,
        description: data.description ?? null,
        created_by: session.userId,
        updated_by: session.userId,
      },
    });
    await logAuditEvent({
      organizationId: orgId,
      branchId: data.branchId,
      actorUserId: session.userId,
      action: "cash_register.created",
      entityType: "cash_register",
      entityId: created.id,
      ...meta,
    });
    return { id: created.id, registerCode: created.register_code };
  });

export const updateCashRegisterFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => updateCashRegisterSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const reg = await prisma.cash_registers.findFirst({ where: { id: data.registerId, organization_id: orgId } });
    if (!reg) throw AppError.notFound("Cash register");
    await requirePermission(session, orgId, "cash_registers.update", reg.branch_id);

    await prisma.cash_registers.update({
      where: { id: reg.id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        updated_by: session.userId,
      },
    });
    await logAuditEvent({
      organizationId: orgId,
      branchId: reg.branch_id,
      actorUserId: session.userId,
      action: "cash_register.updated",
      entityType: "cash_register",
      entityId: reg.id,
      ...meta,
    });
    return { id: reg.id };
  });

export const toggleCashRegisterStatusFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), registerId: z.string().uuid(), active: z.boolean() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const reg = await prisma.cash_registers.findFirst({
      where: { id: data.registerId, organization_id: orgId },
      include: { cash_shifts: { where: { status: "open" }, take: 1 } },
    });
    if (!reg) throw AppError.notFound("Cash register");
    await requirePermission(session, orgId, "cash_registers.deactivate", reg.branch_id);

    if (!data.active && reg.cash_shifts.length > 0) {
      throw AppError.validation("Cannot deactivate a cash register with an open shift.");
    }
    await prisma.cash_registers.update({
      where: { id: reg.id },
      data: {
        status: data.active ? "active" : "inactive",
        deactivated_at: data.active ? null : new Date(),
        updated_by: session.userId,
      },
    });
    await logAuditEvent({
      organizationId: orgId,
      branchId: reg.branch_id,
      actorUserId: session.userId,
      action: data.active ? "cash_register.reactivated" : "cash_register.deactivated",
      entityType: "cash_register",
      entityId: reg.id,
      ...meta,
    });
    return { id: reg.id, status: data.active ? "active" : "inactive" };
  });

// -----------------------------------------------------------------------------
// Cash Shifts & Movements
// -----------------------------------------------------------------------------
export const getMyActiveShiftFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), branchId: z.string().uuid().nullable().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const emp = await prisma.employees.findFirst({
      where: { organization_id: orgId, user_id: session.userId, status: "active" },
    });
    if (!emp) return null;

    const shift = await prisma.cash_shifts.findFirst({
      where: {
        organization_id: orgId,
        responsible_employee_id: emp.id,
        status: "open",
        ...(data.branchId ? { branch_id: data.branchId } : {}),
      },
      include: {
        branches: { select: { name: true } },
        cash_registers: { select: { name: true, register_code: true } },
        cash_shift_transactions: { orderBy: { created_at: "asc" } },
      },
    });
    if (!shift) return null;

    const summary = calculateCashShiftSummary(
      shift.cash_shift_transactions.map((t) => ({
        direction: t.direction as "in" | "out",
        amount: t.amount.toFixed(2),
        transactionType: t.transaction_type as "opening",
      })),
    );

    return {
      id: shift.id,
      shiftNumber: shift.shift_number,
      branchId: shift.branch_id,
      branchName: shift.branches.name,
      registerId: shift.register_id,
      registerName: shift.cash_registers.name,
      registerCode: shift.cash_registers.register_code,
      currencyCode: shift.currency_code,
      openedAt: shift.opened_at.toISOString(),
      ...summary,
    };
  });

export const listCashShiftsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listCashShiftsSchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PaginatedResult<{
    id: string;
    shiftNumber: string;
    branchName: string;
    registerCode: string;
    registerName: string;
    responsibleEmployeeName: string;
    status: string;
    currencyCode: string;
    openingBalance: string;
    expectedClosingBalance: string | null;
    actualClosingBalance: string | null;
    differenceAmount: string | null;
    openedAt: string;
    closedAt: string | null;
  }>> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "cash_shifts.view", data.branchId ?? null);
    const prisma = getPrisma();

    const where: Prisma.cash_shiftsWhereInput = {
      organization_id: orgId,
      ...(data.branchId ? { branch_id: data.branchId } : {}),
      ...(data.registerId ? { register_id: data.registerId } : {}),
      ...(data.status ? { status: data.status } : {}),
      ...(data.dateFrom || data.dateTo
        ? {
            opened_at: {
              ...(data.dateFrom ? { gte: new Date(`${data.dateFrom}T00:00:00.000Z`) } : {}),
              ...(data.dateTo ? { lte: new Date(`${data.dateTo}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.cash_shifts.count({ where }),
      prisma.cash_shifts.findMany({
        where,
        include: {
          branches: { select: { name: true } },
          cash_registers: { select: { register_code: true, name: true } },
          employees: { include: { app_users: { select: { full_name: true } } } },
        },
        orderBy: { opened_at: "desc" },
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((s) => ({
        id: s.id,
        shiftNumber: s.shift_number,
        branchName: s.branches.name,
        registerCode: s.cash_registers.register_code,
        registerName: s.cash_registers.name,
        responsibleEmployeeName: s.employees.app_users?.full_name ?? s.employees.employee_number,
        status: s.status,
        currencyCode: s.currency_code,
        openingBalance: s.opening_balance.toFixed(2),
        expectedClosingBalance: s.expected_closing_balance?.toFixed(2) ?? null,
        actualClosingBalance: s.actual_closing_balance?.toFixed(2) ?? null,
        differenceAmount: s.difference_amount?.toFixed(2) ?? null,
        openedAt: s.opened_at.toISOString(),
        closedAt: s.closed_at?.toISOString() ?? null,
      })),
      pagination: {
        page: data.page,
        pageSize: data.pageSize,
        totalItems,
        totalPages,
        hasNextPage: data.page < totalPages,
        hasPreviousPage: data.page > 1,
      },
    };
  });

export const getCashShiftDetailsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), shiftId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const s = await prisma.cash_shifts.findFirst({
      where: { id: data.shiftId, organization_id: orgId },
      include: {
        branches: { select: { id: true, name: true } },
        cash_registers: { select: { id: true, register_code: true, name: true } },
        employees: { include: { app_users: { select: { id: true, full_name: true } } } },
        cash_shift_transactions: {
          orderBy: { created_at: "asc" },
          include: { app_users_cash_shift_transactions_performed_byToapp_users: { select: { full_name: true } } },
        },
        cash_reconciliations: {
          orderBy: { submission_number: "desc" },
          include: {
            app_users_cash_reconciliations_submitted_byToapp_users: { select: { full_name: true } },
            app_users_cash_reconciliations_reviewed_byToapp_users: { select: { full_name: true } },
          },
        },
      },
    });
    if (!s) throw AppError.notFound("Cash shift");
    await requirePermission(session, orgId, "cash_shifts.view_details", s.branch_id);

    const summary = calculateCashShiftSummary(
      s.cash_shift_transactions.map((t) => ({
        direction: t.direction as "in" | "out",
        amount: t.amount.toFixed(2),
        transactionType: t.transaction_type as "opening",
      })),
    );

    return {
      id: s.id,
      shiftNumber: s.shift_number,
      status: s.status,
      currencyCode: s.currency_code,
      openedAt: s.opened_at.toISOString(),
      closedAt: s.closed_at?.toISOString() ?? null,
      actualClosingBalance: s.actual_closing_balance?.toFixed(2) ?? null,
      differenceAmount: s.difference_amount?.toFixed(2) ?? null,
      openingNotes: s.opening_notes,
      closingNotes: s.closing_notes,
      isResponsibleUser: s.employees.app_users?.id === session.userId,
      responsibleEmployeeName: s.employees.app_users?.full_name ?? s.employees.employee_number,
      branch: s.branches,
      register: s.cash_registers,
      summary,
      transactions: s.cash_shift_transactions.map((t) => ({
        id: t.id,
        transactionType: t.transaction_type,
        direction: t.direction,
        amount: t.amount.toFixed(2),
        currencyCode: t.currency_code,
        reason: t.reason,
        referenceType: t.reference_type,
        referenceId: t.reference_id,
        performedByName: t.app_users_cash_shift_transactions_performed_byToapp_users.full_name,
        createdAt: t.created_at.toISOString(),
      })),
      reconciliations: s.cash_reconciliations.map((r) => ({
        id: r.id,
        submissionNumber: r.submission_number,
        expectedBalance: r.expected_balance.toFixed(2),
        actualBalance: r.actual_balance.toFixed(2),
        differenceAmount: r.difference_amount.toFixed(2),
        status: r.status,
        submittedByName: r.app_users_cash_reconciliations_submitted_byToapp_users.full_name,
        submittedAt: r.submitted_at.toISOString(),
        submissionNotes: r.submission_notes,
        reviewedByName: r.app_users_cash_reconciliations_reviewed_byToapp_users?.full_name ?? null,
        reviewedAt: r.reviewed_at?.toISOString() ?? null,
        reviewNotes: r.review_notes,
      })),
    };
  });

export const openCashShiftFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => openCashShiftSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "cash_shifts.open", data.branchId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const [org, employee] = await Promise.all([
      prisma.organizations.findUnique({ where: { id: orgId }, select: { currency_code: true } }),
      prisma.employees.findFirst({
        where: { organization_id: orgId, user_id: session.userId, status: "active" },
      }),
    ]);
    if (!employee) {
      throw AppError.validation("An active employee profile is required to open a cash register shift.");
    }
    if (!org && !data.currencyCode) {
      throw AppError.notFound("Organization");
    }
    const rawCurrencyCode = data.currencyCode ?? org!.currency_code;
    const supportedCurrency = await assertSupportedCurrency(prisma, rawCurrencyCode);
    const currencyCode = supportedCurrency.code;

    const res = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{ shift_id: string; shift_number: string; status: string; replayed: boolean }>
      >`
        SELECT * FROM app_security.open_cash_shift(
          ${orgId}::uuid,
          ${data.branchId}::uuid,
          ${data.registerId}::uuid,
          ${employee.id}::uuid,
          ${session.userId}::uuid,
          ${data.openingBalance.toFixed(2)}::numeric,
          ${currencyCode}::char(3),
          ${data.notes ?? null}::text,
          ${data.idempotencyKey}::text
        )
      `;
      const row = rows[0];
      if (!row) throw AppError.internal("Failed to open cash shift.");
      if (!row.replayed) {
        await logAuditEvent(
          {
            organizationId: orgId,
            branchId: data.branchId,
            actorUserId: session.userId,
            action: "cash_shift.opened",
            entityType: "cash_shift",
            entityId: row.shift_id,
            ...meta,
          },
          tx,
        );
      }
      return row;
    });

    return {
      shiftId: res.shift_id,
      shiftNumber: res.shift_number,
      status: res.status,
      replayed: res.replayed,
    };
  });

export const recordCashMovementFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => recordCashMovementSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const shift = await prisma.cash_shifts.findFirst({
      where: { id: data.shiftId, organization_id: orgId },
      include: { employees: { select: { user_id: true } } },
    });
    if (!shift) throw AppError.notFound("Cash shift");
    await requirePermission(session, orgId, "cash_transactions.create_adjustment", shift.branch_id);

    if (shift.employees.user_id !== session.userId && !session.isPlatformAdmin) {
      const canApprove = (await checkUserPermission(session.userId, orgId, "cash_transactions.approve_adjustment", shift.branch_id)).allowed;
      if (!canApprove) {
        await logSecurityEvent({
          organizationId: orgId,
          branchId: shift.branch_id,
          actorUserId: session.userId,
          eventType: "cash_shift_unauthorized_use",
          severity: "high",
          metadata: { shiftId: shift.id },
          ...meta,
        });
        throw AppError.forbidden("You are not authorized to record movements on another employee's shift.");
      }
    }

    const approvedBy =
      data.transactionType === "adjustment" &&
      (session.isPlatformAdmin ||
        (await checkUserPermission(session.userId, orgId, "cash_transactions.approve_adjustment", shift.branch_id)).allowed)
        ? session.userId
        : null;

    if (data.transactionType === "adjustment" && !approvedBy) {
      throw AppError.forbidden("Adjustments require cash_transactions.approve_adjustment permission.");
    }

    const res = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{ transaction_id: string; expected_balance_after: string; replayed: boolean }>
      >`
        SELECT * FROM app_security.record_cash_shift_movement(
          ${orgId}::uuid,
          ${shift.id}::uuid,
          ${data.transactionType}::text,
          ${data.direction}::text,
          ${data.amount.toFixed(2)}::numeric,
          ${data.reason}::text,
          ${session.userId}::uuid,
          ${approvedBy}::uuid,
          NULL::uuid,
          ${data.idempotencyKey}::text,
          ${meta.requestId ?? null}::text
        )
      `;
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: shift.branch_id,
          actorUserId: session.userId,
          action: `cash_shift.${data.transactionType}`,
          entityType: "cash_shift",
          entityId: shift.id,
          changes: [{ fieldName: "amount", newValue: data.amount.toFixed(2) }, { fieldName: "reason", newValue: data.reason }],
          ...meta,
        },
        tx,
      );
      if (data.transactionType === "adjustment") {
        await logSecurityEvent(
          {
            organizationId: orgId,
            branchId: shift.branch_id,
            actorUserId: session.userId,
            eventType: "cash_adjustment_created",
            severity: "medium",
            metadata: { shiftId: shift.id, direction: data.direction, amount: data.amount, reason: data.reason },
            ...meta,
          },
          { db: tx },
        );
      }
      return rows[0];
    });

    return {
      transactionId: res?.transaction_id ?? null,
      expectedBalanceAfter: String(res?.expected_balance_after ?? "0.00"),
      replayed: Boolean(res?.replayed),
    };
  });

export const closeCashShiftFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => closeCashShiftSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const shift = await prisma.cash_shifts.findFirst({
      where: { id: data.shiftId, organization_id: orgId },
      include: { employees: { select: { user_id: true } } },
    });
    if (!shift) throw AppError.notFound("Cash shift");
    await requirePermission(session, orgId, "cash_shifts.close", shift.branch_id);

    if (shift.employees.user_id !== session.userId && !session.isPlatformAdmin) {
      const canOverride = (await checkUserPermission(session.userId, orgId, "cash_shifts.approve_reconciliation", shift.branch_id)).allowed;
      if (!canOverride) {
        await logSecurityEvent({
          organizationId: orgId,
          branchId: shift.branch_id,
          actorUserId: session.userId,
          eventType: "cash_shift_unauthorized_use",
          severity: "high",
          metadata: { shiftId: shift.id, action: "close" },
          ...meta,
        });
        throw AppError.forbidden("Only the responsible employee or an authorized manager can close this shift.");
      }
    }

    const res = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{
          reconciliation_id: string;
          shift_status: string;
          expected_balance: string;
          actual_balance: string;
          difference_amount: string;
          requires_approval: boolean;
        }>
      >`
        SELECT * FROM app_security.close_cash_shift_and_submit_reconciliation(
          ${orgId}::uuid,
          ${shift.id}::uuid,
          ${data.actualClosingBalance.toFixed(2)}::numeric,
          ${session.userId}::uuid,
          ${data.notes ?? null}::text
        )
      `;
      const row = rows[0];
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: shift.branch_id,
          actorUserId: session.userId,
          action: "cash_shift.closed_submitted",
          entityType: "cash_shift",
          entityId: shift.id,
          ...meta,
        },
        tx,
      );
      if (row && Number(row.difference_amount) !== 0) {
        await logSecurityEvent(
          {
            organizationId: orgId,
            branchId: shift.branch_id,
            actorUserId: session.userId,
            eventType: "cash_reconciliation_discrepancy",
            severity: row.requires_approval ? "high" : "low",
            metadata: {
              shiftId: shift.id,
              expected: row.expected_balance,
              actual: row.actual_balance,
              difference: row.difference_amount,
            },
            ...meta,
          },
          { db: tx },
        );
      }
      return row;
    });

    return {
      reconciliationId: res?.reconciliation_id ?? null,
      shiftStatus: res?.shift_status ?? "closed",
      expectedBalance: String(res?.expected_balance ?? "0.00"),
      actualBalance: String(res?.actual_balance ?? "0.00"),
      differenceAmount: String(res?.difference_amount ?? "0.00"),
      requiresApproval: Boolean(res?.requires_approval),
    };
  });

export const listReconciliationsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({
      organizationId: z.string().uuid().optional(),
      branchId: z.string().uuid().nullable().optional(),
      status: z.enum(["submitted", "approved", "rejected"]).optional(),
    }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const allowed =
      session.isPlatformAdmin ||
      (await checkUserPermission(session.userId, orgId, "cash_shifts.approve_reconciliation", data.branchId ?? null)).allowed ||
      (await checkUserPermission(session.userId, orgId, "cash_shifts.view", data.branchId ?? null)).allowed;
    if (!allowed) throw AppError.forbidden();

    const prisma = getPrisma();
    const rows = await prisma.cash_reconciliations.findMany({
      where: {
        organization_id: orgId,
        ...(data.branchId ? { branch_id: data.branchId } : {}),
        ...(data.status ? { status: data.status } : {}),
      },
      include: {
        branches: { select: { name: true } },
        cash_shifts: {
          select: {
            id: true,
            shift_number: true,
            cash_registers: { select: { name: true, register_code: true } },
          },
        },
        app_users_cash_reconciliations_submitted_byToapp_users: { select: { full_name: true } },
        app_users_cash_reconciliations_reviewed_byToapp_users: { select: { full_name: true } },
      },
      orderBy: { submitted_at: "desc" },
      take: 100,
    });

    return rows.map((r) => ({
      id: r.id,
      shiftId: r.cash_shift_id,
      shiftNumber: r.cash_shifts.shift_number,
      branchName: r.branches.name,
      registerName: `${r.cash_shifts.cash_registers.name} (${r.cash_shifts.cash_registers.register_code})`,
      submissionNumber: r.submission_number,
      expectedBalance: r.expected_balance.toFixed(2),
      actualBalance: r.actual_balance.toFixed(2),
      differenceAmount: r.difference_amount.toFixed(2),
      currencyCode: r.currency_code,
      status: r.status,
      submittedById: r.submitted_by,
      submittedByName: r.app_users_cash_reconciliations_submitted_byToapp_users.full_name,
      submittedAt: r.submitted_at.toISOString(),
      reviewedByName: r.app_users_cash_reconciliations_reviewed_byToapp_users?.full_name ?? null,
      reviewNotes: r.review_notes,
    }));
  });

export const decideReconciliationFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => decideReconciliationSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const rec = await prisma.cash_reconciliations.findFirst({ where: { id: data.reconciliationId, organization_id: orgId } });
    if (!rec) throw AppError.notFound("Cash reconciliation");
    await requirePermission(
      session,
      orgId,
      data.decision === "approve" ? "cash_shifts.approve_reconciliation" : "cash_shifts.reject_reconciliation",
      rec.branch_id,
    );

    const res = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ reconciliation_status: string; shift_status: string }>>`
        SELECT * FROM app_security.decide_cash_reconciliation(
          ${orgId}::uuid,
          ${rec.id}::uuid,
          ${data.decision}::text,
          ${session.userId}::uuid,
          ${data.notes?.trim() || null}::text
        )
      `;
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: rec.branch_id,
          actorUserId: session.userId,
          action: `cash_reconciliation.${data.decision}d`,
          entityType: "cash_reconciliation",
          entityId: rec.id,
          changes: [{ fieldName: "review_notes", newValue: data.notes ?? null }],
          ...meta,
        },
        tx,
      );
      return rows[0];
    });

    return {
      reconciliationStatus: res?.reconciliation_status ?? "approved",
      shiftStatus: res?.shift_status ?? "closed",
    };
  });
