import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent } from "@/server/lib/audit";

export const listFacilityTypesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const rows = await getPrisma().facility_types.findMany({
      where: { is_active: true, OR: [{ organization_id: null }, { organization_id: orgId }] },
      orderBy: { name: "asc" },
    });
    return rows.map((r) => ({ id: r.id, code: r.code, name: r.name }));
  });

export const listEquipmentCategoriesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const rows = await getPrisma().equipment_categories.findMany({
      where: { is_active: true, OR: [{ organization_id: null }, { organization_id: orgId }] },
      orderBy: { name: "asc" },
    });
    return rows.map((r) => ({ id: r.id, code: r.code, name: r.name }));
  });

export const listFacilitiesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        branchId: z.string().uuid().nullable().optional(),
        status: z.enum(["active", "maintenance", "unavailable", "archived"]).nullable().optional(),
      })
      .strict()
      .parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);

    const rows = await getPrisma().facilities.findMany({
      where: {
        organization_id: orgId,
        ...(data.branchId ? { branch_id: data.branchId } : {}),
        ...(data.status ? { status: data.status } : {}),
      },
      include: {
        branches: { select: { name: true, branch_code: true } },
        facility_types: { select: { name: true, code: true } },
        facility_areas: { select: { id: true, name: true, capacity: true, status: true } },
      },
      orderBy: [{ name: "asc" }],
    });

    return rows.map((f) => ({
      id: f.id,
      branchId: f.branch_id,
      branchName: f.branches.name,
      facilityTypeId: f.facility_type_id,
      facilityTypeName: f.facility_types.name,
      code: f.code,
      name: f.name,
      capacity: f.capacity,
      areaSqm: f.area_sqm ? Number(f.area_sqm) : null,
      status: f.status,
      areas: f.facility_areas,
      createdAt: f.created_at.toISOString(),
    }));
  });

export const getFacilityFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), facilityId: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);

    const f = await getPrisma().facilities.findFirst({
      where: { organization_id: orgId, id: data.facilityId },
      include: {
        branches: { select: { id: true, name: true, timezone: true } },
        facility_types: { select: { id: true, name: true } },
        facility_areas: { orderBy: { name: "asc" } },
        facility_availabilities: { orderBy: { starts_at: "desc" }, take: 50 },
        equipment_maintenance: { orderBy: { starts_at: "desc" }, take: 30 },
        facility_equipment: {
          where: { archived_at: null },
          include: { equipment_categories: { select: { name: true } } },
          orderBy: { name: "asc" },
        },
      },
    });
    if (!f) throw AppError.notFound("Facility");

    return {
      id: f.id,
      branchId: f.branch_id,
      branchName: f.branches.name,
      branchTimezone: f.branches.timezone,
      facilityTypeId: f.facility_type_id,
      facilityTypeName: f.facility_types.name,
      code: f.code,
      name: f.name,
      capacity: f.capacity,
      areaSqm: f.area_sqm ? Number(f.area_sqm) : null,
      status: f.status,
      areas: f.facility_areas.map((a) => ({
        id: a.id,
        code: a.code,
        name: a.name,
        capacity: a.capacity,
        status: a.status,
      })),
      availabilities: f.facility_availabilities.map((a) => ({
        id: a.id,
        startsAt: a.starts_at.toISOString(),
        endsAt: a.ends_at.toISOString(),
        availabilityType: a.availability_type,
        reason: a.reason,
      })),
      maintenance: f.equipment_maintenance.map((m) => ({
        id: m.id,
        title: m.title,
        maintenanceType: m.maintenance_type,
        priority: m.priority,
        status: m.status,
        startsAt: m.starts_at.toISOString(),
        endsAt: m.ends_at?.toISOString() ?? null,
      })),
      equipment: f.facility_equipment.map((e) => ({
        id: e.id,
        equipmentCode: e.equipment_code,
        name: e.name,
        categoryName: e.equipment_categories.name,
        operationalStatus: e.operational_status,
        maintenanceStatus: e.maintenance_status,
      })),
    };
  });

export const createFacilityFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        branchId: z.string().uuid(),
        facilityTypeId: z.string().uuid(),
        code: z.string().trim().toUpperCase().min(1).max(32),
        name: z.string().trim().min(2).max(120),
        capacity: z.number().int().min(1).max(2000),
        areaSqm: z.number().positive().nullable().optional(),
        status: z.enum(["active", "maintenance", "unavailable"]).default("active"),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "facilities.create", data.branchId);
    const meta = getRequestMeta();

    return getPrisma().$transaction(async (tx) => {
      const f = await tx.facilities.create({
        data: {
          organization_id: orgId,
          branch_id: data.branchId,
          facility_type_id: data.facilityTypeId,
          code: data.code,
          name: data.name,
          capacity: data.capacity,
          area_sqm: data.areaSqm ?? null,
          status: data.status,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: data.branchId,
          actorUserId: session.userId,
          action: "facility.created",
          entityType: "facility",
          entityId: f.id,
          ...meta,
        },
        tx,
      );
      return { id: f.id };
    });
  });

export const updateFacilityFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        facilityId: z.string().uuid(),
        name: z.string().trim().min(2).max(120).optional(),
        capacity: z.number().int().min(1).max(2000).optional(),
        status: z.enum(["active", "maintenance", "unavailable", "archived"]).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const meta = getRequestMeta();

    return getPrisma().$transaction(async (tx) => {
      const existing = await tx.facilities.findFirst({ where: { organization_id: orgId, id: data.facilityId } });
      if (!existing) throw AppError.notFound("Facility");
      await requirePermission(session, orgId, "facilities.update", existing.branch_id);

      await tx.facilities.update({
        where: { id: existing.id },
        data: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.capacity !== undefined ? { capacity: data.capacity } : {}),
          ...(data.status !== undefined ? { status: data.status } : {}),
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: existing.branch_id,
          actorUserId: session.userId,
          action: "facility.updated",
          entityType: "facility",
          entityId: existing.id,
          ...meta,
        },
        tx,
      );
      return { id: existing.id };
    });
  });

export const addFacilityAvailabilityFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        organizationId: z.string().uuid().optional(),
        facilityId: z.string().uuid(),
        startsAt: z.string().datetime(),
        endsAt: z.string().datetime(),
        availabilityType: z.enum(["available", "blocked", "maintenance"]),
        reason: z.string().trim().max(300).optional(),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const f = await prisma.facilities.findFirst({ where: { organization_id: orgId, id: data.facilityId } });
    if (!f) throw AppError.notFound("Facility");
    await requirePermission(session, orgId, "facilities.manage_availability", f.branch_id);

    const startsAt = new Date(data.startsAt);
    const endsAt = new Date(data.endsAt);
    if (endsAt <= startsAt) throw AppError.validation("End time must be after start time.");

    const created = await prisma.facility_availabilities.create({
      data: {
        organization_id: orgId,
        facility_id: f.id,
        starts_at: startsAt,
        ends_at: endsAt,
        availability_type: data.availabilityType,
        reason: data.reason ?? null,
        created_by: session.userId,
      },
    });
    return { id: created.id };
  });

export const deleteFacilityAvailabilityFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), id: z.string().uuid() }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const row = await prisma.facility_availabilities.findFirst({
      where: { organization_id: orgId, id: data.id },
      include: { facilities: { select: { branch_id: true } } },
    });
    if (!row) throw AppError.notFound("Availability block");
    await requirePermission(session, orgId, "facilities.manage_availability", row.facilities.branch_id);
    await prisma.facility_availabilities.delete({ where: { id: row.id } });
    return { ok: true };
  });

export const listMaintenanceFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), branchId: z.string().uuid().nullable().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "facilities.view", data.branchId ?? null);

    const rows = await getPrisma().equipment_maintenance.findMany({
      where: { organization_id: orgId, ...(data.branchId ? { branch_id: data.branchId } : {}) },
      include: {
        branches: { select: { name: true } },
        facilities: { select: { name: true } },
      },
      orderBy: { starts_at: "desc" },
      take: 100,
    });
    return rows.map((m) => ({
      id: m.id,
      branchName: m.branches.name,
      facilityName: m.facilities?.name ?? null,
      title: m.title,
      maintenanceType: m.maintenance_type,
      priority: m.priority,
      status: m.status,
      startsAt: m.starts_at.toISOString(),
      endsAt: m.ends_at?.toISOString() ?? null,
    }));
  });

export const listFacilityEquipmentFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional(), branchId: z.string().uuid().nullable().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "facilities.view", data.branchId ?? null);

    const rows = await getPrisma().facility_equipment.findMany({
      where: { organization_id: orgId, archived_at: null, ...(data.branchId ? { branch_id: data.branchId } : {}) },
      include: {
        branches: { select: { name: true } },
        facilities: { select: { name: true } },
        equipment_categories: { select: { name: true } },
      },
      orderBy: { name: "asc" },
      take: 200,
    });
    return rows.map((e) => ({
      id: e.id,
      equipmentCode: e.equipment_code,
      name: e.name,
      branchName: e.branches.name,
      facilityName: e.facilities.name,
      categoryName: e.equipment_categories.name,
      operationalStatus: e.operational_status,
      maintenanceStatus: e.maintenance_status,
    }));
  });
