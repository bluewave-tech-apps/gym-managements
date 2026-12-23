import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { publishAttendanceEvent } from "./realtime-service";

const DEVICE_KEY_PREFIX = "gmdv_";

export function generateDeviceApiKey(): { rawKey: string; keyHash: string } {
  const entropy = randomBytes(32).toString("base64url");
  const rawKey = `${DEVICE_KEY_PREFIX}${entropy}`;
  return { rawKey, keyHash: hashDeviceApiKey(rawKey) };
}

export function hashDeviceApiKey(rawKey: string): string {
  return createHash("sha256").update(rawKey.trim(), "utf8").digest("hex");
}

export function verifyDeviceKeyHash(rawKey: string, storedHash: string | null): boolean {
  if (!storedHash || !rawKey.trim().startsWith(DEVICE_KEY_PREFIX)) return false;
  const computed = Buffer.from(hashDeviceApiKey(rawKey), "hex");
  const expected = Buffer.from(storedHash, "hex");
  if (computed.length !== expected.length || computed.length === 0) return false;
  return timingSafeEqual(computed, expected);
}

export interface AuthenticatedDevice {
  id: string;
  organizationId: string;
  branchId: string;
  accessPointId: string;
  accessPointDirection: "entry" | "exit" | "bidirectional";
  deviceCode: string;
  name: string;
  deviceType: string;
}

/**
 * Authenticates a headless scanner/turnstile via `x-device-api-key`.
 * Never trusts client-supplied `branch_id` if it conflicts with the device's bound branch.
 */
export async function authenticateScannerDevice(
  rawApiKey: string,
  claimedBranchId?: string | null,
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null },
): Promise<AuthenticatedDevice> {
  const prisma = getPrisma();
  const trimmed = rawApiKey.trim();
  if (!trimmed.startsWith(DEVICE_KEY_PREFIX) || trimmed.length < 32) {
    throw AppError.unauthorized("Invalid scanner device API key.");
  }

  const keyHash = hashDeviceApiKey(trimmed);
  const device = await prisma.access_devices.findFirst({
    where: { api_key_hash: keyHash },
    include: {
      access_points: { select: { id: true, direction: true, status: true } },
      branches: { select: { id: true, status: true } },
    },
  });

  if (!device || !verifyDeviceKeyHash(trimmed, device.api_key_hash)) {
    await logSecurityEvent({
      eventType: "unauthorized_device_attempt",
      severity: "high",
      metadata: { reason: "unknown_api_key", claimedBranchId: claimedBranchId ?? null },
      ...requestMeta,
    });
    throw AppError.unauthorized("Scanner device is not recognized.");
  }

  if (device.status === "retired" || device.status === "maintenance") {
    await logSecurityEvent({
      organizationId: device.organization_id,
      branchId: device.branch_id,
      eventType: "unauthorized_device_attempt",
      severity: "medium",
      metadata: { deviceId: device.id, deviceStatus: device.status },
      ...requestMeta,
    });
    throw AppError.forbidden(`Scanner device is currently ${device.status}.`);
  }

  if (claimedBranchId && claimedBranchId !== device.branch_id) {
    await logSecurityEvent({
      organizationId: device.organization_id,
      branchId: device.branch_id,
      eventType: "unauthorized_device_attempt",
      severity: "high",
      metadata: {
        deviceId: device.id,
        boundBranchId: device.branch_id,
        claimedBranchId,
        reason: "branch_mismatch",
      },
      ...requestMeta,
    });
    throw AppError.forbidden("Scanner device is not authorized for the specified branch.");
  }

  if (device.branches.status !== "active" || device.access_points.status !== "active") {
    throw AppError.forbidden("Scanner branch or access point is inactive.");
  }

  // Heartbeat update (non-blocking feel)
  await prisma.access_devices.update({
    where: { id: device.id },
    data: { last_seen_at: new Date(), status: device.status === "offline" ? "online" : device.status },
  });

  return {
    id: device.id,
    organizationId: device.organization_id,
    branchId: device.branch_id,
    accessPointId: device.access_point_id,
    accessPointDirection: device.access_points.direction as "entry" | "exit" | "bidirectional",
    deviceCode: device.device_code,
    name: device.name,
    deviceType: device.device_type,
  };
}

// Access Points CRUD ----------------------------------------------------------
export async function listAccessPoints(orgId: string, branchFilter: string[] | null) {
  const prisma = getPrisma();
  const rows = await prisma.access_points.findMany({
    where: {
      organization_id: orgId,
      ...(branchFilter ? { branch_id: { in: branchFilter } } : {}),
    },
    include: {
      branches: { select: { name: true } },
      _count: { select: { access_devices: true } },
    },
    orderBy: [{ branches: { name: "asc" } }, { name: "asc" }],
  });

  return rows.map((r) => ({
    id: r.id,
    branchId: r.branch_id,
    branchName: r.branches.name,
    code: r.code,
    name: r.name,
    pointType: r.point_type,
    direction: r.direction as "entry" | "exit" | "bidirectional",
    status: r.status as "active" | "inactive" | "maintenance",
    deviceCount: r._count.access_devices,
    createdAt: r.created_at.toISOString(),
  }));
}

export async function createAccessPoint(params: {
  organizationId: string;
  branchId: string;
  code: string;
  name: string;
  pointType: string;
  direction: string;
  status: string;
  actorUserId: string;
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
}) {
  const prisma = getPrisma();
  const branch = await prisma.branches.findFirst({
    where: { id: params.branchId, organization_id: params.organizationId },
    select: { id: true },
  });
  if (!branch) throw AppError.notFound("Branch");

  return prisma.$transaction(async (tx) => {
    const created = await tx.access_points.create({
      data: {
        organization_id: params.organizationId,
        branch_id: params.branchId,
        code: params.code.trim().toUpperCase(),
        name: params.name.trim(),
        point_type: params.pointType,
        direction: params.direction,
        status: params.status,
      },
    });
    await logAuditEvent(
      {
        organizationId: params.organizationId,
        branchId: params.branchId,
        actorUserId: params.actorUserId,
        action: "access_points.created",
        entityType: "access_point",
        entityId: created.id,
        ...params.requestMeta,
      },
      tx,
    );
    return { id: created.id, code: created.code, name: created.name };
  });
}

export async function updateAccessPoint(params: {
  organizationId: string;
  id: string;
  name?: string;
  pointType?: string;
  direction?: string;
  status?: string;
  actorUserId: string;
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
}) {
  const prisma = getPrisma();
  const existing = await prisma.access_points.findFirst({
    where: { id: params.id, organization_id: params.organizationId },
  });
  if (!existing) throw AppError.notFound("Access point");

  return prisma.$transaction(async (tx) => {
    const updated = await tx.access_points.update({
      where: { id: existing.id },
      data: {
        ...(params.name !== undefined ? { name: params.name.trim() } : {}),
        ...(params.pointType !== undefined ? { point_type: params.pointType } : {}),
        ...(params.direction !== undefined ? { direction: params.direction } : {}),
        ...(params.status !== undefined ? { status: params.status } : {}),
      },
    });
    await logAuditEvent(
      {
        organizationId: params.organizationId,
        branchId: existing.branch_id,
        actorUserId: params.actorUserId,
        action: "access_points.updated",
        entityType: "access_point",
        entityId: updated.id,
        ...params.requestMeta,
      },
      tx,
    );
    return { id: updated.id, branchId: updated.branch_id, status: updated.status };
  });
}

// Access Devices CRUD ---------------------------------------------------------
export async function listAccessDevices(orgId: string, branchFilter: string[] | null) {
  const prisma = getPrisma();
  const rows = await prisma.access_devices.findMany({
    where: {
      organization_id: orgId,
      ...(branchFilter ? { branch_id: { in: branchFilter } } : {}),
    },
    select: {
      id: true,
      branch_id: true,
      access_point_id: true,
      device_code: true,
      name: true,
      device_type: true,
      status: true,
      last_seen_at: true,
      created_at: true,
      updated_at: true,
      branches: { select: { name: true } },
      access_points: { select: { name: true, direction: true } },
      // NEVER select api_key_hash!
    },
    orderBy: [{ branches: { name: "asc" } }, { name: "asc" }],
  });

  return rows.map((r) => ({
    id: r.id,
    branchId: r.branch_id,
    branchName: r.branches.name,
    accessPointId: r.access_point_id,
    accessPointName: r.access_points.name,
    accessPointDirection: r.access_points.direction,
    deviceCode: r.device_code,
    name: r.name,
    deviceType: r.device_type,
    status: r.status as "online" | "offline" | "maintenance" | "retired",
    lastSeenAt: r.last_seen_at?.toISOString() ?? null,
    createdAt: r.created_at.toISOString(),
  }));
}

export async function createAccessDevice(params: {
  organizationId: string;
  branchId: string;
  accessPointId: string;
  deviceCode: string;
  name: string;
  deviceType: string;
  status: string;
  generateApiKey: boolean;
  actorUserId: string;
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
}) {
  const prisma = getPrisma();
  const point = await prisma.access_points.findFirst({
    where: {
      id: params.accessPointId,
      organization_id: params.organizationId,
      branch_id: params.branchId,
    },
    select: { id: true },
  });
  if (!point) throw AppError.notFound("Access point in the selected branch");

  const keyPair = params.generateApiKey ? generateDeviceApiKey() : null;

  const created = await prisma.$transaction(async (tx) => {
    const dev = await tx.access_devices.create({
      data: {
        organization_id: params.organizationId,
        branch_id: params.branchId,
        access_point_id: params.accessPointId,
        device_code: params.deviceCode.trim().toUpperCase(),
        name: params.name.trim(),
        device_type: params.deviceType,
        status: params.status,
        api_key_hash: keyPair?.keyHash ?? null,
      },
      select: { id: true, device_code: true, name: true, branch_id: true, status: true },
    });

    await logAuditEvent(
      {
        organizationId: params.organizationId,
        branchId: params.branchId,
        actorUserId: params.actorUserId,
        action: "access_devices.created",
        entityType: "access_device",
        entityId: dev.id,
        ...params.requestMeta,
      },
      tx,
    );
    await logSecurityEvent(
      {
        organizationId: params.organizationId,
        branchId: params.branchId,
        actorUserId: params.actorUserId,
        eventType: "attendance_device_registered",
        severity: "info",
        metadata: { deviceId: dev.id, deviceCode: dev.device_code },
        ...params.requestMeta,
      },
      { db: tx },
    );
    return dev;
  });

  void publishAttendanceEvent({
    event: "attendance.device_status_changed",
    organizationId: params.organizationId,
    branchId: created.branch_id,
    entityId: created.id,
    serverTimestamp: new Date().toISOString(),
  });

  return {
    id: created.id,
    deviceCode: created.device_code,
    name: created.name,
    rawApiKey: keyPair?.rawKey ?? null,
  };
}

export async function updateAccessDevice(params: {
  organizationId: string;
  id: string;
  branchId?: string;
  accessPointId?: string;
  name?: string;
  deviceType?: string;
  status?: string;
  actorUserId: string;
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
}) {
  const prisma = getPrisma();
  const existing = await prisma.access_devices.findFirst({
    where: { id: params.id, organization_id: params.organizationId },
  });
  if (!existing) throw AppError.notFound("Scanner device");

  const nextBranchId = params.branchId ?? existing.branch_id;
  const nextPointId = params.accessPointId ?? existing.access_point_id;

  if (params.branchId || params.accessPointId) {
    const point = await prisma.access_points.findFirst({
      where: { id: nextPointId, organization_id: params.organizationId, branch_id: nextBranchId },
      select: { id: true },
    });
    if (!point) throw AppError.validation("Access point does not belong to the target branch.");
  }

  const updated = await prisma.$transaction(async (tx) => {
    const dev = await tx.access_devices.update({
      where: { id: existing.id },
      data: {
        branch_id: nextBranchId,
        access_point_id: nextPointId,
        ...(params.name !== undefined ? { name: params.name.trim() } : {}),
        ...(params.deviceType !== undefined ? { device_type: params.deviceType } : {}),
        ...(params.status !== undefined ? { status: params.status } : {}),
      },
      select: { id: true, branch_id: true, status: true },
    });
    await logAuditEvent(
      {
        organizationId: params.organizationId,
        branchId: dev.branch_id,
        actorUserId: params.actorUserId,
        action: "access_devices.updated",
        entityType: "access_device",
        entityId: dev.id,
        ...params.requestMeta,
      },
      tx,
    );
    await logSecurityEvent(
      {
        organizationId: params.organizationId,
        branchId: dev.branch_id,
        actorUserId: params.actorUserId,
        eventType: "attendance_device_updated",
        severity: "info",
        metadata: { deviceId: dev.id, status: dev.status },
        ...params.requestMeta,
      },
      { db: tx },
    );
    return dev;
  });

  void publishAttendanceEvent({
    event: "attendance.device_status_changed",
    organizationId: params.organizationId,
    branchId: updated.branch_id,
    entityId: updated.id,
    serverTimestamp: new Date().toISOString(),
  });

  return { id: updated.id, branchId: updated.branch_id, status: updated.status };
}

export async function rotateAccessDeviceApiKey(params: {
  organizationId: string;
  id: string;
  actorUserId: string;
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
}) {
  const prisma = getPrisma();
  const existing = await prisma.access_devices.findFirst({
    where: { id: params.id, organization_id: params.organizationId },
    select: { id: true, branch_id: true, device_code: true },
  });
  if (!existing) throw AppError.notFound("Scanner device");

  const keyPair = generateDeviceApiKey();
  await prisma.$transaction(async (tx) => {
    await tx.access_devices.update({
      where: { id: existing.id },
      data: { api_key_hash: keyPair.keyHash },
    });
    await logAuditEvent(
      {
        organizationId: params.organizationId,
        branchId: existing.branch_id,
        actorUserId: params.actorUserId,
        action: "access_devices.key_rotated",
        entityType: "access_device",
        entityId: existing.id,
        ...params.requestMeta,
      },
      tx,
    );
    await logSecurityEvent(
      {
        organizationId: params.organizationId,
        branchId: existing.branch_id,
        actorUserId: params.actorUserId,
        eventType: "attendance_device_updated",
        severity: "medium",
        metadata: { deviceId: existing.id, action: "api_key_rotated" },
        ...params.requestMeta,
      },
      { db: tx },
    );
  });

  return { id: existing.id, rawApiKey: keyPair.rawKey };
}
