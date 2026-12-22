import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { checkUserPermission, requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { enforceRateLimit, RATE_LIMITS } from "@/server/lib/rate-limit";
import { generateInvitationToken, hashInvitationToken } from "@/server/lib/security";
import {
  generateQrCredential,
  generateReferenceCode,
  normalizeNationalId,
  normalizePhone,
} from "@/server/memberships/codes";
import { isoDateToUtcDate, toIsoDateString } from "@/server/memberships/dates";
import { listParamsSchema } from "@/features/organization/schemas";
import {
  createTrainerSchema,
  memberProfileQuerySchema,
  memberQrActionSchema,
  memberSearchSchema,
  membershipSettingsSchema,
  memberStatusSchema,
  registerMemberSchema,
  updateMemberSchema,
  updateTrainerSchema,
} from "@/features/members/schemas";
import type { PaginatedResult } from "@/types/api";

export interface MemberRow {
  id: string;
  memberNumber: string;
  firstName: string;
  lastName: string;
  fullName: string;
  primaryPhone: string | null;
  email: string | null;
  status: string;
  hasAuthAccount: boolean;
  registrationBranchId: string | null;
  registrationBranchName: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  joinedAt: string | null;
  createdAt: string;
}

export interface DuplicateWarning {
  field: "primaryPhone" | "nationalId";
  existingMemberId: string;
  existingMemberNumber: string;
  existingFullName: string;
}

async function getOrgMembershipSettings(orgId: string) {
  const prisma = getPrisma();
  const existing = await prisma.membership_settings.findUnique({ where: { organization_id: orgId } });
  if (existing) return existing;
  return prisma.membership_settings.create({
    data: { organization_id: orgId },
  });
}

function buildDisplayName(first: string, last: string, linkedName?: string | null, fallback?: string): string {
  const combined = `${first} ${last}`.trim();
  if (combined.length > 0) return combined;
  if (linkedName && linkedName.trim().length > 0) return linkedName.trim();
  return fallback ?? "(Unnamed Member)";
}

export const getMembershipSettingsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ organizationId: z.string().uuid().optional() }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const canView =
      session.isPlatformAdmin ||
      (await checkUserPermission(session.userId, orgId, "settings.view")).allowed ||
      (await checkUserPermission(session.userId, orgId, "members.create")).allowed ||
      (await checkUserPermission(session.userId, orgId, "subscriptions.create")).allowed;
    if (!canView) throw AppError.forbidden("You do not have permission to view membership settings.");

    const s = await getOrgMembershipSettings(orgId);
    return {
      organizationId: s.organization_id,
      requireNationalId: s.require_national_id,
      requireVerifiedAccountForActiveMember: s.require_verified_account_for_active_member,
      duplicatePhonePolicy: s.duplicate_phone_policy as "allow" | "warn" | "block",
      duplicateNationalIdPolicy: s.duplicate_national_id_policy as "allow" | "warn" | "block",
      multiBranchAccessMode: s.multi_branch_access_mode as
        | "all_branches"
        | "home_branch_only"
        | "selected_branches",
      defaultTaxRatePercent: Number(s.default_tax_rate_percent),
      maxAutoDiscountPercent: Number(s.max_auto_discount_percent),
      expiringSoonDays: s.expiring_soon_days,
      qrAutoIssueOnMemberCreate: s.qr_auto_issue_on_member_create,
      memberCodePrefix: s.member_code_prefix,
      subscriptionCodePrefix: s.subscription_code_prefix,
      paymentCodePrefix: s.payment_code_prefix,
      refundCodePrefix: s.refund_code_prefix,
    };
  });

export const updateMembershipSettingsFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => membershipSettingsSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "settings.manage");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    return prisma.$transaction(async (tx) => {
      const updated = await tx.membership_settings.upsert({
        where: { organization_id: orgId },
        create: {
          organization_id: orgId,
          require_national_id: data.requireNationalId,
          require_verified_account_for_active_member: data.requireVerifiedAccountForActiveMember,
          duplicate_phone_policy: data.duplicatePhonePolicy,
          duplicate_national_id_policy: data.duplicateNationalIdPolicy,
          multi_branch_access_mode: data.multiBranchAccessMode,
          default_tax_rate_percent: data.defaultTaxRatePercent,
          max_auto_discount_percent: data.maxAutoDiscountPercent,
          expiring_soon_days: data.expiringSoonDays,
          qr_auto_issue_on_member_create: data.qrAutoIssueOnMemberCreate,
          member_code_prefix: data.memberCodePrefix,
          subscription_code_prefix: data.subscriptionCodePrefix,
          payment_code_prefix: data.paymentCodePrefix,
          refund_code_prefix: data.refundCodePrefix,
          updated_by: session.userId,
        },
        update: {
          require_national_id: data.requireNationalId,
          require_verified_account_for_active_member: data.requireVerifiedAccountForActiveMember,
          duplicate_phone_policy: data.duplicatePhonePolicy,
          duplicate_national_id_policy: data.duplicateNationalIdPolicy,
          multi_branch_access_mode: data.multiBranchAccessMode,
          default_tax_rate_percent: data.defaultTaxRatePercent,
          max_auto_discount_percent: data.maxAutoDiscountPercent,
          expiring_soon_days: data.expiringSoonDays,
          qr_auto_issue_on_member_create: data.qrAutoIssueOnMemberCreate,
          member_code_prefix: data.memberCodePrefix,
          subscription_code_prefix: data.subscriptionCodePrefix,
          payment_code_prefix: data.paymentCodePrefix,
          refund_code_prefix: data.refundCodePrefix,
          updated_by: session.userId,
        },
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "membership_settings.updated",
          entityType: "membership_settings",
          entityId: orgId,
          ...meta,
        },
        tx,
      );

      return { organizationId: updated.organization_id };
    });
  });

export const listMembersFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => memberSearchSchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PaginatedResult<MemberRow>> => {
    const session = await requireActiveSession();
    enforceRateLimit(`member_search:${session.userId}`, RATE_LIMITS.memberSearch);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "members.view", data.branchId ?? null);

    const canViewSensitive =
      session.isPlatformAdmin ||
      (await checkUserPermission(session.userId, orgId, "members.view_sensitive", data.branchId ?? null))
        .allowed;

    const prisma = getPrisma();
    const q = data.query?.trim();
    const where = {
      organization_id: orgId,
      ...(data.branchId ? { registration_branch_id: data.branchId } : {}),
      ...(data.status ? { status: data.status } : {}),
      ...(q
        ? {
            OR: [
              { member_number: { contains: q, mode: "insensitive" as const } },
              { first_name: { contains: q, mode: "insensitive" as const } },
              { last_name: { contains: q, mode: "insensitive" as const } },
              { primary_phone: { contains: q, mode: "insensitive" as const } },
              { email: { contains: q, mode: "insensitive" as const } },
              { national_id: { contains: q, mode: "insensitive" as const } },
              { app_users_members_user_idToapp_users: { full_name: { contains: q, mode: "insensitive" as const } } },
            ],
          }
        : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.members.count({ where }),
      prisma.members.findMany({
        where,
        include: {
          branches: { select: { id: true, name: true } },
          app_users_members_user_idToapp_users: { select: { full_name: true, email: true } },
        },
        orderBy: { created_at: "desc" },
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((m) => ({
        id: m.id,
        memberNumber: m.member_number,
        firstName: m.first_name,
        lastName: m.last_name,
        fullName: buildDisplayName(
          m.first_name,
          m.last_name,
          m.app_users_members_user_idToapp_users?.full_name,
          m.member_number,
        ),
        primaryPhone: m.primary_phone,
        email: canViewSensitive ? (m.email ?? m.app_users_members_user_idToapp_users?.email ?? null) : null,
        status: m.status,
        hasAuthAccount: Boolean(m.user_id),
        registrationBranchId: m.registration_branch_id,
        registrationBranchName: m.branches?.name ?? null,
        emergencyContactName: canViewSensitive ? m.emergency_contact_name : null,
        emergencyContactPhone: canViewSensitive ? m.emergency_contact_phone : null,
        joinedAt: m.joined_at?.toISOString() ?? null,
        createdAt: m.created_at.toISOString(),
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

export const getMemberProfileFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => memberProfileQuerySchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const member = await prisma.members.findFirst({
      where: { id: data.memberId, organization_id: orgId },
      include: {
        branches: { select: { id: true, name: true, timezone: true } },
        app_users_members_user_idToapp_users: { select: { id: true, full_name: true, email: true } },
        member_credentials: {
          where: { status: "active", credential_type: "qr" },
          select: { id: true, credential_prefix: true, issued_at: true, status: true },
          take: 1,
        },
      },
    });
    if (!member) throw AppError.notFound("Member");

    await requirePermission(session, orgId, "members.view", member.registration_branch_id ?? null);

    const [canViewSensitive, canViewPayments, canViewAttendance, canViewSubs] = await Promise.all([
      session.isPlatformAdmin ||
        checkUserPermission(session.userId, orgId, "members.view_sensitive", member.registration_branch_id).then(
          (r) => r.allowed,
        ),
      session.isPlatformAdmin ||
        checkUserPermission(session.userId, orgId, "payments.view", member.registration_branch_id).then(
          (r) => r.allowed,
        ),
      session.isPlatformAdmin ||
        checkUserPermission(session.userId, orgId, "attendance.view", member.registration_branch_id).then(
          (r) => r.allowed,
        ),
      session.isPlatformAdmin ||
        checkUserPermission(session.userId, orgId, "subscriptions.view", member.registration_branch_id).then(
          (r) => r.allowed,
        ),
    ]);

    const [subscriptions, payments, attendance, auditLogs] = await Promise.all([
      canViewSubs
        ? prisma.membership_subscriptions.findMany({
            where: { organization_id: orgId, member_id: member.id },
            include: {
              membership_plans: { select: { id: true, name: true, plan_code: true } },
              branches: { select: { id: true, name: true } },
              subscription_benefit_snapshots: { orderBy: { benefit_code: "asc" } },
            },
            orderBy: { created_at: "desc" },
          })
        : Promise.resolve([]),
      canViewPayments
        ? prisma.payments.findMany({
            where: { organization_id: orgId, member_id: member.id },
            include: {
              payment_methods: { select: { name: true, code: true } },
              membership_subscriptions: { select: { subscription_number: true } },
            },
            orderBy: { payment_date: "desc" },
          })
        : Promise.resolve([]),
      canViewAttendance
        ? prisma.attendance_records.findMany({
            where: { organization_id: orgId, member_id: member.id },
            include: { branches: { select: { name: true } } },
            orderBy: { check_in_at: "desc" },
            take: 50,
          })
        : Promise.resolve([]),
      prisma.audit_logs.findMany({
        where: { organization_id: orgId, entity_type: "member", entity_id: member.id },
        include: { app_users: { select: { full_name: true } } },
        orderBy: { created_at: "desc" },
        take: 30,
      }),
    ]);

    const activeSubscription =
      subscriptions.find((s) => s.status === "active" || s.status === "frozen") ??
      subscriptions.find((s) => s.status === "scheduled") ??
      null;

    return {
      member: {
        id: member.id,
        memberNumber: member.member_number,
        firstName: member.first_name,
        lastName: member.last_name,
        fullName: buildDisplayName(
          member.first_name,
          member.last_name,
          member.app_users_members_user_idToapp_users?.full_name,
          member.member_number,
        ),
        primaryPhone: member.primary_phone,
        alternativePhone: canViewSensitive ? member.alternative_phone : null,
        email: canViewSensitive
          ? (member.email ?? member.app_users_members_user_idToapp_users?.email ?? null)
          : null,
        nationalId: canViewSensitive ? member.national_id : null,
        address: canViewSensitive ? member.address : null,
        dateOfBirth: member.date_of_birth ? toIsoDateString(member.date_of_birth) : null,
        gender: member.gender,
        emergencyContactName: canViewSensitive ? member.emergency_contact_name : null,
        emergencyContactPhone: canViewSensitive ? member.emergency_contact_phone : null,
        notes: member.notes,
        profileImagePath: member.profile_image_path,
        status: member.status,
        statusReason: member.status_reason,
        hasAuthAccount: Boolean(member.user_id),
        registrationBranchId: member.registration_branch_id,
        registrationBranchName: member.branches?.name ?? null,
        joinedAt: member.joined_at?.toISOString() ?? null,
        archivedAt: member.archived_at?.toISOString() ?? null,
        createdAt: member.created_at.toISOString(),
        activeQrCredential: member.member_credentials[0]
          ? {
              id: member.member_credentials[0].id,
              credentialPrefix: member.member_credentials[0].credential_prefix,
              issuedAt: member.member_credentials[0].issued_at.toISOString(),
              status: member.member_credentials[0].status,
            }
          : null,
      },
      permissions: {
        canViewSensitive,
        canViewSubscriptions: canViewSubs,
        canViewPayments,
        canViewAttendance,
      },
      currentSubscription: activeSubscription
        ? {
            id: activeSubscription.id,
            subscriptionNumber: activeSubscription.subscription_number,
            planName: activeSubscription.membership_plans.name,
            branchName: activeSubscription.branches.name,
            startDate: toIsoDateString(activeSubscription.start_date),
            endDate: toIsoDateString(activeSubscription.end_date),
            status: activeSubscription.status,
            paymentStatus: activeSubscription.payment_status,
            finalPrice: canViewPayments ? activeSubscription.final_price.toFixed(2) : null,
            currencyCode: canViewPayments ? activeSubscription.currency_code : null,
          }
        : null,
      subscriptions: subscriptions.map((s) => ({
        id: s.id,
        subscriptionNumber: s.subscription_number,
        planName: s.membership_plans.name,
        branchName: s.branches.name,
        startDate: toIsoDateString(s.start_date),
        endDate: toIsoDateString(s.end_date),
        status: s.status,
        paymentStatus: s.payment_status,
        finalPrice: canViewPayments ? s.final_price.toFixed(2) : null,
        currencyCode: canViewPayments ? s.currency_code : null,
        createdAt: s.created_at.toISOString(),
      })),
      payments: payments.map((p) => ({
        id: p.id,
        paymentNumber: p.payment_number,
        subscriptionNumber: p.membership_subscriptions.subscription_number,
        methodName: p.payment_methods.name,
        amount: p.amount.toFixed(2),
        currencyCode: p.currency_code,
        status: p.status,
        paymentDate: p.payment_date.toISOString(),
      })),
      attendance: attendance.map((a) => ({
        id: a.id,
        branchName: a.branches.name,
        entryMethod: a.entry_method,
        checkInAt: a.check_in_at.toISOString(),
        checkOutAt: a.check_out_at?.toISOString() ?? null,
      })),
      activityTimeline: auditLogs.map((l) => ({
        id: l.id,
        action: l.action,
        actorName: l.app_users?.full_name ?? "System",
        createdAt: l.created_at.toISOString(),
      })),
    };
  });

/**
 * Register a gym member (supports walk-ins without Auth account per Q1: A).
 * Runs configurable duplicate phone / national ID checks and optionally issues an opaque QR token once.
 */
export const registerMemberFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => registerMemberSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "members.create", data.registrationBranchId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const branch = await prisma.branches.findFirst({
      where: { id: data.registrationBranchId, organization_id: orgId, status: "active" },
      select: { id: true },
    });
    if (!branch) throw AppError.notFound("Active registration branch");

    const settings = await getOrgMembershipSettings(orgId);
    const primaryPhone = normalizePhone(data.primaryPhone);
    const alternativePhone = normalizePhone(data.alternativePhone);
    const nationalId = normalizeNationalId(data.nationalId);

    if (settings.require_national_id && !nationalId) {
      throw AppError.validation("National ID is required by organization policy.");
    }

    if (data.sendInvitation && !data.email) {
      throw AppError.validation("Email is required when sending a member portal invitation.");
    }

    const warnings: DuplicateWarning[] = [];

    if (primaryPhone && settings.duplicate_phone_policy !== "allow") {
      const dupPhone = await prisma.members.findFirst({
        where: {
          organization_id: orgId,
          primary_phone: primaryPhone,
          status: { not: "archived" },
        },
        select: { id: true, member_number: true, first_name: true, last_name: true },
      });
      if (dupPhone) {
        if (settings.duplicate_phone_policy === "block") {
          throw AppError.conflict(
            `Phone number already registered to ${dupPhone.first_name} ${dupPhone.last_name} (${dupPhone.member_number}).`,
          );
        }
        warnings.push({
          field: "primaryPhone",
          existingMemberId: dupPhone.id,
          existingMemberNumber: dupPhone.member_number,
          existingFullName: `${dupPhone.first_name} ${dupPhone.last_name}`.trim(),
        });
      }
    }

    if (nationalId && settings.duplicate_national_id_policy !== "allow") {
      const dupNat = await prisma.members.findFirst({
        where: {
          organization_id: orgId,
          national_id: nationalId,
          status: { not: "archived" },
        },
        select: { id: true, member_number: true, first_name: true, last_name: true },
      });
      if (dupNat) {
        if (settings.duplicate_national_id_policy === "block") {
          throw AppError.conflict(
            `National ID already registered to ${dupNat.first_name} ${dupNat.last_name} (${dupNat.member_number}).`,
          );
        }
        warnings.push({
          field: "nationalId",
          existingMemberId: dupNat.id,
          existingMemberNumber: dupNat.member_number,
          existingFullName: `${dupNat.first_name} ${dupNat.last_name}`.trim(),
        });
      }
    }

    if (warnings.length > 0 && !data.confirmDuplicateOverride) {
      return {
        created: false as const,
        memberId: null,
        memberNumber: null,
        status: null,
        warnings,
        issuedQrToken: null,
        invitationPath: null,
      };
    }

    const memberNumber =
      data.memberNumber?.trim() || generateReferenceCode(settings.member_code_prefix);

    const dupNum = await prisma.members.findUnique({
      where: { organization_id_member_number: { organization_id: orgId, member_number: memberNumber } },
      select: { id: true },
    });
    if (dupNum) throw AppError.conflict(`Member code '${memberNumber}' already exists.`);

    const shouldIssueQr = data.issueQrCredential ?? settings.qr_auto_issue_on_member_create;
    const qr = shouldIssueQr ? generateQrCredential() : null;

    const rawInviteToken = data.sendInvitation && data.email ? generateInvitationToken() : null;
    const inviteTokenHash = rawInviteToken ? hashInvitationToken(rawInviteToken) : null;
    const orgSettings = await prisma.organization_settings.findUnique({
      where: { organization_id: orgId },
      select: { invitation_ttl_hours: true },
    });
    const ttlHours = orgSettings?.invitation_ttl_hours ?? 168;

    const initialStatus = settings.require_verified_account_for_active_member ? "pending" : "active";

    return prisma.$transaction(async (tx) => {
      const member = await tx.members.create({
        data: {
          organization_id: orgId,
          registration_branch_id: data.registrationBranchId,
          member_number: memberNumber,
          first_name: data.firstName,
          last_name: data.lastName,
          primary_phone: primaryPhone,
          alternative_phone: alternativePhone,
          email: data.email ?? null,
          national_id: nationalId,
          address: data.address ?? null,
          date_of_birth: data.dateOfBirth ? isoDateToUtcDate(data.dateOfBirth) : null,
          gender: data.gender ?? null,
          emergency_contact_name: data.emergencyContactName ?? null,
          emergency_contact_phone: normalizePhone(data.emergencyContactPhone),
          notes: data.notes ?? null,
          profile_image_path: data.profileImagePath ?? null,
          joined_at: new Date(),
          status: initialStatus,
          created_by: session.userId,
          updated_by: session.userId,
        },
      });

      if (qr) {
        await tx.member_credentials.create({
          data: {
            organization_id: orgId,
            member_id: member.id,
            credential_type: "qr",
            credential_prefix: qr.credentialPrefix,
            token_hash: qr.tokenHash,
            status: "active",
            issued_by: session.userId,
          },
        });
        await logSecurityEvent(
          {
            organizationId: orgId,
            branchId: data.registrationBranchId,
            actorUserId: session.userId,
            eventType: "qr_credential_issued",
            severity: "info",
            metadata: { memberId: member.id, credentialPrefix: qr.credentialPrefix },
            ...meta,
          },
          { db: tx },
        );
      }

      if (inviteTokenHash && data.email) {
        await tx.user_invitations.create({
          data: {
            organization_id: orgId,
            email: data.email,
            invitation_type: "member",
            member_id: member.id,
            invited_by: session.userId,
            token_hash: inviteTokenHash,
            expires_at: new Date(Date.now() + ttlHours * 3600_000),
            status: "pending",
          },
        });
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: data.registrationBranchId,
          actorUserId: session.userId,
          action: "member.registered",
          entityType: "member",
          entityId: member.id,
          ...meta,
        },
        tx,
      );

      return {
        created: true as const,
        memberId: member.id,
        memberNumber: member.member_number,
        status: member.status,
        warnings,
        issuedQrToken: qr?.rawToken ?? null,
        invitationPath: rawInviteToken ? `/invitations/accept?token=${rawInviteToken}` : null,
      };
    });
  });

export const updateMemberFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => updateMemberSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const existing = await prisma.members.findFirst({
      where: { id: data.memberId, organization_id: orgId },
    });
    if (!existing) throw AppError.notFound("Member");

    await requirePermission(session, orgId, "members.update", existing.registration_branch_id ?? null);

    const nextPhone = data.primaryPhone !== undefined ? normalizePhone(data.primaryPhone) : existing.primary_phone;
    const nextAltPhone =
      data.alternativePhone !== undefined ? normalizePhone(data.alternativePhone) : existing.alternative_phone;
    const nextNationalId =
      data.nationalId !== undefined ? normalizeNationalId(data.nationalId) : existing.national_id;

    return prisma.$transaction(async (tx) => {
      const updated = await tx.members.update({
        where: { id: existing.id },
        data: {
          first_name: data.firstName ?? existing.first_name,
          last_name: data.lastName ?? existing.last_name,
          primary_phone: nextPhone,
          alternative_phone: nextAltPhone,
          email: data.email !== undefined ? data.email : existing.email,
          national_id: nextNationalId,
          address: data.address !== undefined ? data.address : existing.address,
          date_of_birth:
            data.dateOfBirth !== undefined
              ? data.dateOfBirth
                ? isoDateToUtcDate(data.dateOfBirth)
                : null
              : existing.date_of_birth,
          gender: data.gender !== undefined ? data.gender : existing.gender,
          emergency_contact_name:
            data.emergencyContactName !== undefined
              ? data.emergencyContactName
              : existing.emergency_contact_name,
          emergency_contact_phone:
            data.emergencyContactPhone !== undefined
              ? normalizePhone(data.emergencyContactPhone)
              : existing.emergency_contact_phone,
          notes: data.notes !== undefined ? data.notes : existing.notes,
          profile_image_path:
            data.profileImagePath !== undefined ? data.profileImagePath : existing.profile_image_path,
          updated_by: session.userId,
        },
      });

      const changes: Array<{ fieldName: string; oldValue: unknown; newValue: unknown }> = [];
      if (updated.first_name !== existing.first_name) {
        changes.push({ fieldName: "first_name", oldValue: existing.first_name, newValue: updated.first_name });
      }
      if (updated.last_name !== existing.last_name) {
        changes.push({ fieldName: "last_name", oldValue: existing.last_name, newValue: updated.last_name });
      }
      if (updated.primary_phone !== existing.primary_phone) {
        changes.push({ fieldName: "primary_phone", oldValue: existing.primary_phone, newValue: updated.primary_phone });
      }
      if (updated.email !== existing.email) {
        changes.push({ fieldName: "email", oldValue: existing.email, newValue: updated.email });
      }
      if (updated.national_id !== existing.national_id) {
        changes.push({ fieldName: "national_id", oldValue: existing.national_id, newValue: updated.national_id });
      }

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: existing.registration_branch_id,
          actorUserId: session.userId,
          action: "member.updated",
          entityType: "member",
          entityId: updated.id,
          changes,
          ...meta,
        },
        tx,
      );
      return { id: updated.id };
    });
  });

/**
 * Independent member status transitions (decoupled from subscription status & auth.users).
 */
export const setMemberStatusFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberStatusSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const existing = await prisma.members.findFirst({ where: { id: data.memberId, organization_id: orgId } });
    if (!existing) throw AppError.notFound("Member");

    const requiredPerm =
      data.status === "blocked"
        ? "members.block"
        : data.status === "archived"
          ? "members.archive"
          : "members.suspend";
    await requirePermission(session, orgId, requiredPerm, existing.registration_branch_id ?? null);

    if (data.status === "active") {
      const settings = await getOrgMembershipSettings(orgId);
      if (settings.require_verified_account_for_active_member && !existing.user_id) {
        throw AppError.validation("A verified Auth account is required by policy before activating this member.");
      }
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.members.update({
        where: { id: existing.id },
        data: {
          status: data.status,
          status_reason: data.reason,
          archived_at: data.status === "archived" ? new Date() : existing.archived_at,
          updated_by: session.userId,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: existing.registration_branch_id,
          actorUserId: session.userId,
          action: `member.status_${data.status}`,
          entityType: "member",
          entityId: updated.id,
          ...meta,
          changes: [{ fieldName: "status", oldValue: existing.status, newValue: data.status }],
        },
        tx,
      );
      return { id: updated.id, status: updated.status };
    });
  });

/**
 * Issue (or rotate) an opaque zero-PII QR credential for a member.
 * Revokes any previous active QR credential atomically. Raw token is returned ONCE.
 */
export const issueMemberQrCredentialFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberQrActionSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const member = await prisma.members.findFirst({ where: { id: data.memberId, organization_id: orgId } });
    if (!member) throw AppError.notFound("Member");

    await requirePermission(
      session,
      orgId,
      "membership_access.credentials.manage",
      member.registration_branch_id ?? null,
    );

    const qr = generateQrCredential();
    return prisma.$transaction(async (tx) => {
      await tx.member_credentials.updateMany({
        where: { organization_id: orgId, member_id: member.id, credential_type: "qr", status: "active" },
        data: {
          status: "revoked",
          revoked_by: session.userId,
          revoked_at: new Date(),
          revocation_reason: data.reason ?? "Rotated for new QR credential",
        },
      });

      const created = await tx.member_credentials.create({
        data: {
          organization_id: orgId,
          member_id: member.id,
          credential_type: "qr",
          credential_prefix: qr.credentialPrefix,
          token_hash: qr.tokenHash,
          status: "active",
          issued_by: session.userId,
        },
      });

      await logSecurityEvent(
        {
          organizationId: orgId,
          branchId: member.registration_branch_id,
          actorUserId: session.userId,
          eventType: "qr_credential_issued",
          severity: "info",
          metadata: { memberId: member.id, credentialId: created.id, credentialPrefix: qr.credentialPrefix },
          ...meta,
        },
        { db: tx },
      );

      return {
        credentialId: created.id,
        credentialPrefix: created.credential_prefix,
        rawToken: qr.rawToken,
        issuedAt: created.issued_at.toISOString(),
      };
    });
  });

export const revokeMemberQrCredentialFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberQrActionSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const member = await prisma.members.findFirst({ where: { id: data.memberId, organization_id: orgId } });
    if (!member) throw AppError.notFound("Member");

    await requirePermission(
      session,
      orgId,
      "membership_access.credentials.manage",
      member.registration_branch_id ?? null,
    );

    return prisma.$transaction(async (tx) => {
      const updated = await tx.member_credentials.updateMany({
        where: { organization_id: orgId, member_id: member.id, credential_type: "qr", status: "active" },
        data: {
          status: "revoked",
          revoked_by: session.userId,
          revoked_at: new Date(),
          revocation_reason: data.reason ?? "Revoked by staff",
        },
      });

      if (updated.count === 0) throw AppError.notFound("Active QR credential");

      await logSecurityEvent(
        {
          organizationId: orgId,
          branchId: member.registration_branch_id,
          actorUserId: session.userId,
          eventType: "qr_credential_revoked",
          severity: "medium",
          metadata: { memberId: member.id, reason: data.reason ?? "Revoked by staff" },
          ...meta,
        },
        { db: tx },
      );

      return { ok: true, revokedCount: updated.count };
    });
  });

// -----------------------------------------------------------------------------
// Trainers (professional extension of employees; zero identity duplication)
// -----------------------------------------------------------------------------
export const listTrainersFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listParamsSchema.parse(input ?? {}))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "trainers.view");
    const prisma = getPrisma();

    const rows = await prisma.trainers.findMany({
      where: { organization_id: orgId, ...(data.status ? { status: data.status } : {}) },
      include: {
        employees: {
          select: {
            employee_number: true,
            job_title: true,
            app_users: { select: { full_name: true } },
          },
        },
      },
      orderBy: { created_at: "desc" },
      take: data.pageSize,
    });

    return rows.map((t) => ({
      id: t.id,
      employeeId: t.employee_id,
      employeeNumber: t.employees.employee_number,
      fullName: t.employees.app_users?.full_name ?? "(Pending)",
      specialization: t.specialization,
      experienceYears: t.experience_years,
      status: t.status,
    }));
  });

export const createTrainerFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createTrainerSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "trainers.create");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const employee = await prisma.employees.findFirst({
      where: { id: data.employeeId, organization_id: orgId },
      select: { id: true },
    });
    if (!employee) throw AppError.notFound("Employee in this organization");

    const dup = await prisma.trainers.findUnique({
      where: { organization_id_employee_id: { organization_id: orgId, employee_id: data.employeeId } },
      select: { id: true },
    });
    if (dup) throw AppError.conflict("This employee already has a trainer profile.");

    return prisma.$transaction(async (tx) => {
      const trainer = await tx.trainers.create({
        data: {
          organization_id: orgId,
          employee_id: data.employeeId,
          specialization: data.specialization ?? null,
          experience_years: data.experienceYears ?? null,
          bio: data.bio ?? null,
          certification_details: data.certifications,
          status: "active",
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "trainer.created",
          entityType: "trainer",
          entityId: trainer.id,
          ...meta,
        },
        tx,
      );
      return { id: trainer.id };
    });
  });

export const updateTrainerFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => updateTrainerSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "trainers.update");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    return prisma.$transaction(async (tx) => {
      const existing = await tx.trainers.findFirst({ where: { id: data.trainerId, organization_id: orgId } });
      if (!existing) throw AppError.notFound("Trainer");

      const updated = await tx.trainers.update({
        where: { id: existing.id },
        data: {
          specialization: data.specialization ?? null,
          experience_years: data.experienceYears ?? null,
          bio: data.bio ?? null,
          certification_details: data.certifications,
          status: data.status,
        },
      });
      await logAuditEvent(
        {
          organizationId: orgId,
          actorUserId: session.userId,
          action: "trainer.updated",
          entityType: "trainer",
          entityId: updated.id,
          ...meta,
        },
        tx,
      );
      return { id: updated.id };
    });
  });
