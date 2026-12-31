import { randomBytes } from "node:crypto";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { logAuditEvent } from "@/server/lib/audit";
import { getEffectiveAccessPolicy, type SelfCheckinVerificationMode } from "@/server/attendance/policy-service";
import { isPhoneOtpEnabled } from "@/server/auth/phone-otp-provider";

export interface PublicBranchQrSummary {
  publicCode: string;
  status: "active" | "inactive" | "revoked" | "not_found";
  branchName: string | null;
  organizationName: string | null;
  logoUrl: string | null;
  address: string | null;
  city: string | null;
  phone: string | null;
  operatingHoursJson: string;
  timezone: string;
  publicDescription: string | null;
  publicDescriptionAr: string | null;
  verificationMode: SelfCheckinVerificationMode;
  gpsConfigured: boolean;
  geofenceRadiusMeters: number;
  selfCheckinEnabled: boolean;
  phoneOtpEnabled: boolean;
  emailOtpEnabled: boolean;
}

export interface BranchQrCodeDto {
  id: string;
  branchId: string;
  branchName: string;
  branchCode: string;
  branchStatus: string;
  publicCode: string;
  version: number;
  status: "active" | "revoked";
  label: string | null;
  revokedAt: string | null;
  revocationReason: string | null;
  createdAt: string;
  latitude: number | null;
  longitude: number | null;
  geofenceRadiusMeters: number;
  selfCheckinEnabled: boolean;
  selfCheckinVerificationMode: SelfCheckinVerificationMode;
}

export function generatePublicBranchCode(): string {
  // 18 bytes => 24 base64url chars, prefixed with `br_` (total 27 chars, unguessable)
  return `br_${randomBytes(18).toString("base64url")}`;
}

export function isValidPublicBranchCode(code: string): boolean {
  return /^br_[A-Za-z0-9_-]{9,61}$/.test(code.trim());
}

/**
 * Public, zero-PII, zero-internal-ID resolution of a printed branch QR code.
 * Never returns UUIDs, member records, or private operational settings.
 */
export async function resolvePublicBranchQr(publicCodeRaw: string): Promise<PublicBranchQrSummary> {
  const publicCode = publicCodeRaw.trim();
  const baseNotFound: PublicBranchQrSummary = {
    publicCode,
    status: "not_found",
    branchName: null,
    organizationName: null,
    logoUrl: null,
    address: null,
    city: null,
    phone: null,
    operatingHoursJson: "{}",
    timezone: "UTC",
    publicDescription: null,
    publicDescriptionAr: null,
    verificationMode: "balanced",
    gpsConfigured: false,
    geofenceRadiusMeters: 150,
    selfCheckinEnabled: false,
    phoneOtpEnabled: isPhoneOtpEnabled(),
    emailOtpEnabled: true,
  };

  if (!isValidPublicBranchCode(publicCode)) {
    return baseNotFound;
  }

  const prisma = getPrisma();
  const qr = await prisma.branch_qr_codes.findUnique({
    where: { public_code: publicCode },
    select: {
      organization_id: true,
      branch_id: true,
      public_code: true,
      status: true,
      branches: {
        select: {
          name: true,
          status: true,
          address: true,
          city: true,
          phone: true,
          operating_hours: true,
          timezone: true,
          logo_url: true,
          public_description: true,
          public_description_ar: true,
          latitude: true,
          longitude: true,
          geofence_radius_meters: true,
          organizations: {
            select: { name: true, logo_url: true, status: true },
          },
        },
      },
    },
  });

  if (!qr) return baseNotFound;

  const branch = qr.branches;
  const org = branch.organizations;
  const isRevoked = qr.status !== "active";
  const isInactive = branch.status !== "active" || org.status !== "active";

  const policy = await getEffectiveAccessPolicy(qr.organization_id, qr.branch_id, prisma);

  return {
    publicCode: qr.public_code,
    status: isRevoked ? "revoked" : isInactive ? "inactive" : "active",
    branchName: branch.name,
    organizationName: org.name,
    logoUrl: branch.logo_url ?? org.logo_url ?? null,
    address: branch.address,
    city: branch.city,
    phone: branch.phone,
    operatingHoursJson: JSON.stringify(
      branch.operating_hours && typeof branch.operating_hours === "object"
        ? branch.operating_hours
        : {},
    ),
    timezone: branch.timezone || "UTC",
    publicDescription: branch.public_description,
    publicDescriptionAr: branch.public_description_ar,
    verificationMode: policy.selfCheckinVerificationMode,
    gpsConfigured: branch.latitude !== null && branch.longitude !== null,
    geofenceRadiusMeters: branch.geofence_radius_meters,
    selfCheckinEnabled: policy.attendanceEnabled && policy.selfCheckinEnabled,
    phoneOtpEnabled: isPhoneOtpEnabled(),
    emailOtpEnabled: true,
  };
}

export async function generateOrRegenerateBranchQr(params: {
  organizationId: string;
  branchId: string;
  actorUserId: string;
  label?: string | null;
  reason?: string | null;
  regenerate: boolean;
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
}): Promise<{ id: string; publicCode: string; version: number; status: "active" }> {
  const prisma = getPrisma();

  return prisma.$transaction(async (tx) => {
    const branch = await tx.branches.findFirst({
      where: { id: params.branchId, organization_id: params.organizationId },
      select: { id: true, name: true, status: true },
    });
    if (!branch) throw AppError.notFound("Branch");
    if (branch.status !== "active") {
      throw AppError.validation("Cannot issue an entrance QR code for an inactive branch.");
    }

    const existingActive = await tx.branch_qr_codes.findFirst({
      where: {
        organization_id: params.organizationId,
        branch_id: params.branchId,
        status: "active",
      },
      select: { id: true, public_code: true, version: true },
    });

    if (existingActive && !params.regenerate) {
      throw AppError.conflict(
        "This branch already has an active entrance QR code. Use Regenerate to replace it.",
      );
    }

    const lastRow = await tx.branch_qr_codes.findFirst({
      where: { organization_id: params.organizationId, branch_id: params.branchId },
      orderBy: { version: "desc" },
      select: { version: true },
    });
    const nextVersion = (lastRow?.version ?? 0) + 1;

    if (existingActive) {
      await tx.branch_qr_codes.update({
        where: { id: existingActive.id },
        data: {
          status: "revoked",
          revoked_by: params.actorUserId,
          revoked_at: new Date(),
          revocation_reason: params.reason?.trim() || "Regenerated by administrator",
        },
      });
    }

    const created = await tx.branch_qr_codes.create({
      data: {
        organization_id: params.organizationId,
        branch_id: params.branchId,
        public_code: generatePublicBranchCode(),
        version: nextVersion,
        status: "active",
        label: params.label?.trim() || `${branch.name} Entrance QR v${nextVersion}`,
        created_by: params.actorUserId,
      },
      select: { id: true, public_code: true, version: true },
    });

    await logAuditEvent(
      {
        organizationId: params.organizationId,
        branchId: params.branchId,
        actorUserId: params.actorUserId,
        action: params.regenerate ? "branch_qr.regenerated" : "branch_qr.generated",
        entityType: "branch_qr_code",
        entityId: created.id,
        ...params.requestMeta,
      },
      tx,
    );

    return {
      id: created.id,
      publicCode: created.public_code,
      version: created.version,
      status: "active",
    };
  });
}

export async function revokeBranchQr(params: {
  organizationId: string;
  qrId: string;
  actorUserId: string;
  reason: string;
  requestMeta?: { ipAddress?: string | null; userAgent?: string | null; requestId?: string | null };
}): Promise<{ id: string; status: "revoked" }> {
  const prisma = getPrisma();

  return prisma.$transaction(async (tx) => {
    const existing = await tx.branch_qr_codes.findFirst({
      where: { id: params.qrId, organization_id: params.organizationId },
      select: { id: true, branch_id: true, status: true },
    });
    if (!existing) throw AppError.notFound("Branch QR code");
    if (existing.status === "revoked") {
      return { id: existing.id, status: "revoked" };
    }

    await tx.branch_qr_codes.update({
      where: { id: existing.id },
      data: {
        status: "revoked",
        revoked_by: params.actorUserId,
        revoked_at: new Date(),
        revocation_reason: params.reason.trim(),
      },
    });

    await logAuditEvent(
      {
        organizationId: params.organizationId,
        branchId: existing.branch_id,
        actorUserId: params.actorUserId,
        action: "branch_qr.revoked",
        entityType: "branch_qr_code",
        entityId: existing.id,
        ...params.requestMeta,
      },
      tx,
    );

    return { id: existing.id, status: "revoked" };
  });
}

export async function listBranchQrOverview(
  organizationId: string,
  allowedBranchIds: string[] | null,
): Promise<BranchQrCodeDto[]> {
  const prisma = getPrisma();
  const [branches, qrRows, policies] = await Promise.all([
    prisma.branches.findMany({
      where: {
        organization_id: organizationId,
        archived_at: null,
        ...(allowedBranchIds ? { id: { in: allowedBranchIds } } : {}),
      },
      orderBy: [{ is_main_branch: "desc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        branch_code: true,
        status: true,
        latitude: true,
        longitude: true,
        geofence_radius_meters: true,
      },
    }),
    prisma.branch_qr_codes.findMany({
      where: {
        organization_id: organizationId,
        ...(allowedBranchIds ? { branch_id: { in: allowedBranchIds } } : {}),
      },
      orderBy: { created_at: "desc" },
    }),
    prisma.access_policies.findMany({
      where: { organization_id: organizationId },
      select: {
        branch_id: true,
        self_checkin_enabled: true,
        self_checkin_verification_mode: true,
      },
    }),
  ]);

  const branchMap = new Map(branches.map((b) => [b.id, b]));
  const orgPolicy = policies.find((p) => p.branch_id === null);
  const policyByBranch = new Map(
    policies.filter((p) => p.branch_id !== null).map((p) => [p.branch_id!, p]),
  );

  return qrRows
    .map((q): BranchQrCodeDto | null => {
      const b = branchMap.get(q.branch_id);
      if (!b) return null;
      const p = policyByBranch.get(b.id) ?? orgPolicy;
      return {
        id: q.id,
        branchId: b.id,
        branchName: b.name,
        branchCode: b.branch_code,
        branchStatus: b.status,
        publicCode: q.public_code,
        version: q.version,
        status: q.status === "revoked" ? "revoked" : "active",
        label: q.label,
        revokedAt: q.revoked_at?.toISOString() ?? null,
        revocationReason: q.revocation_reason,
        createdAt: q.created_at.toISOString(),
        latitude: b.latitude !== null ? Number(b.latitude) : null,
        longitude: b.longitude !== null ? Number(b.longitude) : null,
        geofenceRadiusMeters: b.geofence_radius_meters,
        selfCheckinEnabled: p?.self_checkin_enabled ?? true,
        selfCheckinVerificationMode:
          p?.self_checkin_verification_mode === "frictionless" ||
          p?.self_checkin_verification_mode === "strict"
            ? p.self_checkin_verification_mode
            : "balanced",
      };
    })
    .filter((x): x is BranchQrCodeDto => x !== null);
}
