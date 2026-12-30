import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { checkUserPermission, requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent, logSecurityEvent, type AuditChangeInput } from "@/server/lib/audit";
import { enforceRateLimit, RATE_LIMITS } from "@/server/lib/rate-limit";
import { generateInvitationToken, hashInvitationToken } from "@/server/lib/security";
import { generateQrCredential, normalizeNationalId, normalizePhone } from "@/server/memberships/codes";
import { issueMemberQr, revokeQrCredentialById } from "@/server/attendance/qr-credential-service";
import {
  ATTENDANCE_PERM_GROUPS,
  requireAnyAttendancePermission,
} from "@/server/attendance/permissions";
import { allocateNextMemberCode } from "@/server/members/code-generator";
import { evaluateDuplicates } from "@/server/members/duplicates";
import { maskEmail, maskPhone } from "@/server/members/masking";
import {
  assertCanAccessMember,
  buildMemberScopeWhere,
  hasAnyOrgPermission,
  resolveMemberBranchScope,
} from "@/server/members/scope";
import {
  assertValidStatusTransition,
  type MemberStatus,
} from "@/server/members/status";
import {
  createPrivateSignedUrl,
  MEMBER_AVATAR_BUCKET,
} from "@/server/supabase/storage";
import type { Prisma } from "@/server/db/generated/prisma/client";
import {
  extendedMemberSearchSchema,
  updateMembershipSettingsSchema,
} from "@/features/members/schemas-extended";
import { isoDateToUtcDate, toIsoDateString } from "@/server/memberships/dates";
import { listParamsSchema } from "@/features/organization/schemas";
import {
  createTrainerSchema,
  memberProfileQuerySchema,
  memberQrActionSchema,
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
  currentSubscriptionStatus: string | null;
  tags: Array<{ id: string; code: string; nameEn: string; nameAr: string; color: string }>;
  profileImagePath: string | null;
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
      autoGenerateMemberCode: s.auto_generate_member_code,
      memberCodeFormat: s.member_code_format,
      requireDateOfBirth: s.require_date_of_birth,
      requireProfilePhoto: s.require_profile_photo,
      duplicateDetectionEnabled: s.duplicate_detection_enabled,
      allowSharedPhones: s.allow_shared_phones,
      guardianRequiredForMinors: s.guardian_required_for_minors,
      minorAgeThreshold: s.minor_age_threshold,
      medicalProfileEnabled: s.medical_profile_enabled,
      memberAgreementRequired: s.member_agreement_required,
      privacyConsentRequired: s.privacy_consent_required,
      enableMemberTags: s.enable_member_tags,
      enableMemberNotes: s.enable_member_notes,
      enableImport: s.enable_import,
      enableExport: s.enable_export,
      enableMemberMerge: s.enable_member_merge,
      defaultCountryCode: s.default_country_code,
    };
  });

type MutableMembershipSettingKey = Exclude<
  keyof z.output<typeof updateMembershipSettingsSchema>,
  "organizationId"
>;

const MEMBERSHIP_SETTING_COLUMN_MAP = {
  requireNationalId: "require_national_id",
  requireVerifiedAccountForActiveMember: "require_verified_account_for_active_member",
  duplicatePhonePolicy: "duplicate_phone_policy",
  duplicateNationalIdPolicy: "duplicate_national_id_policy",
  multiBranchAccessMode: "multi_branch_access_mode",
  defaultTaxRatePercent: "default_tax_rate_percent",
  maxAutoDiscountPercent: "max_auto_discount_percent",
  expiringSoonDays: "expiring_soon_days",
  qrAutoIssueOnMemberCreate: "qr_auto_issue_on_member_create",
  memberCodePrefix: "member_code_prefix",
  subscriptionCodePrefix: "subscription_code_prefix",
  paymentCodePrefix: "payment_code_prefix",
  refundCodePrefix: "refund_code_prefix",
  autoGenerateMemberCode: "auto_generate_member_code",
  memberCodeFormat: "member_code_format",
  requireDateOfBirth: "require_date_of_birth",
  requireProfilePhoto: "require_profile_photo",
  duplicateDetectionEnabled: "duplicate_detection_enabled",
  allowSharedPhones: "allow_shared_phones",
  guardianRequiredForMinors: "guardian_required_for_minors",
  minorAgeThreshold: "minor_age_threshold",
  medicalProfileEnabled: "medical_profile_enabled",
  memberAgreementRequired: "member_agreement_required",
  privacyConsentRequired: "privacy_consent_required",
  enableMemberTags: "enable_member_tags",
  enableMemberNotes: "enable_member_notes",
  enableImport: "enable_import",
  enableExport: "enable_export",
  enableMemberMerge: "enable_member_merge",
  defaultCountryCode: "default_country_code",
} as const satisfies Record<MutableMembershipSettingKey, string>;

const DECIMAL_SETTING_COLUMNS = new Set<string>([
  "default_tax_rate_percent",
  "max_auto_discount_percent",
]);

function normalizeSettingValue(column: string, value: unknown): unknown {
  if (value === undefined || value === null) return value;
  if (DECIMAL_SETTING_COLUMNS.has(column)) return Number(value);
  return value;
}

export const updateMembershipSettingsFn = createServerFn({ method: "POST" })
  .validator((input: z.input<typeof updateMembershipSettingsSchema>) =>
    updateMembershipSettingsSchema.parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "settings.manage");
    const prisma = getPrisma();
    const meta = getRequestMeta();

    return prisma.$transaction(async (tx) => {
      const existing = await tx.membership_settings.findUnique({
        where: { organization_id: orgId },
      });

      const patch: Record<string, unknown> = {};
      const changes: AuditChangeInput[] = [];
      const existingRecord = existing as Record<string, unknown> | null;

      for (const key of Object.keys(MEMBERSHIP_SETTING_COLUMN_MAP) as MutableMembershipSettingKey[]) {
        const nextRaw = data[key];
        if (nextRaw === undefined) continue;
        const column = MEMBERSHIP_SETTING_COLUMN_MAP[key];
        patch[column] = nextRaw;

        const prevValue = existingRecord
          ? normalizeSettingValue(column, existingRecord[column])
          : null;
        const nextValue = normalizeSettingValue(column, nextRaw);
        if (!Object.is(prevValue, nextValue)) {
          changes.push({
            fieldName: column,
            oldValue: prevValue,
            newValue: nextValue,
          });
        }
      }

      const updateData = patch as Prisma.membership_settingsUncheckedUpdateInput;
      const updated = await tx.membership_settings.upsert({
        where: { organization_id: orgId },
        create: {
          organization_id: orgId,
          ...(patch as Omit<Prisma.membership_settingsUncheckedCreateInput, "organization_id">),
          updated_by: session.userId,
        },
        update: {
          ...updateData,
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
          changes,
          ...meta,
        },
        tx,
      );

      return { organizationId: updated.organization_id };
    });
  });

export const listMembersFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => extendedMemberSearchSchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PaginatedResult<MemberRow>> => {
    const session = await requireActiveSession();
    enforceRateLimit(`member_search:${session.userId}`, RATE_LIMITS.memberSearch);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const scope = await resolveMemberBranchScope(session, orgId, data.branchId ?? null);

    const [canViewSensitive, canViewSubs] = await Promise.all([
      session.isPlatformAdmin ||
        hasAnyOrgPermission(session, orgId, "members.view_sensitive"),
      session.isPlatformAdmin ||
        hasAnyOrgPermission(session, orgId, "subscriptions.view"),
    ]);

    const prisma = getPrisma();
    const q = data.query?.trim();
    const andFilters: Prisma.membersWhereInput[] = [buildMemberScopeWhere(orgId, scope)];
    if (data.status) andFilters.push({ status: data.status });
    if (data.gender) andFilters.push({ gender: data.gender });
    if (data.tagIds && data.tagIds.length > 0) {
      andFilters.push({
        member_tag_assignments: { some: { organization_id: orgId, tag_id: { in: data.tagIds } } },
      });
    }
    if (data.registeredFrom || data.registeredTo) {
      andFilters.push({
        created_at: {
          ...(data.registeredFrom ? { gte: new Date(`${data.registeredFrom}T00:00:00Z`) } : {}),
          ...(data.registeredTo ? { lte: new Date(`${data.registeredTo}T23:59:59Z`) } : {}),
        },
      });
    }
    if (data.dobFrom || data.dobTo) {
      andFilters.push({
        date_of_birth: {
          ...(data.dobFrom ? { gte: isoDateToUtcDate(data.dobFrom) } : {}),
          ...(data.dobTo ? { lte: isoDateToUtcDate(data.dobTo) } : {}),
        },
      });
    }
    if (canViewSubs && data.subscriptionStatus && data.subscriptionStatus !== "any") {
      if (data.subscriptionStatus === "none") {
        andFilters.push({ membership_subscriptions: { none: { organization_id: orgId } } });
      } else {
        andFilters.push({
          membership_subscriptions: {
            some: { organization_id: orgId, status: data.subscriptionStatus },
          },
        });
      }
    }
    if (q) {
      // Prevent sensitive-field inference leaks: only search email/national_id when authorized
      const searchOr: Prisma.membersWhereInput[] = [
        { member_number: { contains: q, mode: "insensitive" } },
        { first_name: { contains: q, mode: "insensitive" } },
        { last_name: { contains: q, mode: "insensitive" } },
        { app_users_members_user_idToapp_users: { full_name: { contains: q, mode: "insensitive" } } },
      ];
      if (canViewSensitive) {
        searchOr.push(
          { primary_phone: { contains: q, mode: "insensitive" } },
          { email: { contains: q, mode: "insensitive" } },
          { national_id: { contains: q, mode: "insensitive" } },
        );
      }
      andFilters.push({ OR: searchOr });
    }

    const where: Prisma.membersWhereInput = { AND: andFilters };
    const orderBy: Prisma.membersOrderByWithRelationInput = { [data.sortBy]: data.sortDir };

    const [totalItems, rows] = await Promise.all([
      prisma.members.count({ where }),
      prisma.members.findMany({
        where,
        include: {
          branches: { select: { id: true, name: true } },
          app_users_members_user_idToapp_users: { select: { full_name: true, email: true } },
          member_tag_assignments: {
            include: {
              member_tags: { select: { id: true, code: true, name_en: true, name_ar: true, color: true } },
            },
          },
          ...(canViewSubs
            ? {
                membership_subscriptions: {
                  where: { organization_id: orgId },
                  select: { status: true },
                  orderBy: { created_at: "desc" as const },
                  take: 1,
                },
              }
            : {}),
        },
        orderBy,
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((m) => {
        const regBranch = m.branches;
        const latestSub =
          "membership_subscriptions" in m && Array.isArray(m.membership_subscriptions)
            ? (m.membership_subscriptions[0] as { status: string } | undefined)
            : undefined;
        const rawEmail = m.email ?? m.app_users_members_user_idToapp_users?.email ?? null;
        return {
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
          primaryPhone: canViewSensitive ? m.primary_phone : maskPhone(m.primary_phone),
          email: canViewSensitive ? rawEmail : maskEmail(rawEmail),
          status: m.status,
          hasAuthAccount: Boolean(m.user_id),
          registrationBranchId: m.registration_branch_id,
          registrationBranchName: regBranch?.name ?? null,
          emergencyContactName: canViewSensitive ? m.emergency_contact_name : null,
          emergencyContactPhone: canViewSensitive ? m.emergency_contact_phone : null,
          currentSubscriptionStatus: canViewSubs ? (latestSub?.status ?? "none") : null,
          tags: m.member_tag_assignments.map((a) => ({
            id: a.member_tags.id,
            code: a.member_tags.code,
            nameEn: a.member_tags.name_en,
            nameAr: a.member_tags.name_ar,
            color: a.member_tags.color,
          })),
          profileImagePath: m.profile_image_path,
          joinedAt: m.joined_at?.toISOString() ?? null,
          createdAt: m.created_at.toISOString(),
        };
      }),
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
    await assertCanAccessMember(session, orgId, data.memberId);
    const prisma = getPrisma();

    const member = await prisma.members.findFirst({
      where: { id: data.memberId, organization_id: orgId },
      include: {
        branches: { select: { id: true, name: true, timezone: true } },
        branches_members_organization_id_preferred_branch_idTobranches: {
          select: { id: true, name: true },
        },
        geo_countries: { select: { id: true, iso_code: true, name_en: true, name_ar: true } },
        app_users_members_user_idToapp_users: { select: { id: true, full_name: true, email: true } },
        member_tag_assignments: {
          include: {
            member_tags: { select: { id: true, code: true, name_en: true, name_ar: true, color: true } },
          },
        },
        member_credentials: {
          where: { status: "active", credential_type: "qr" },
          select: { id: true, credential_prefix: true, issued_at: true, status: true },
          take: 1,
        },
      },
    });
    if (!member) throw AppError.notFound("Member");

    const regBranch = member.branches;
    const prefBranch = member.branches_members_organization_id_preferred_branch_idTobranches;

    const [
      canViewSensitive,
      canViewPayments,
      canViewAttendance,
      canViewSubs,
      canViewMedical,
      canUpdateMedical,
      canViewDocuments,
      canUploadDocuments,
      canViewNotes,
      canManageNotes,
      canManageTags,
      canViewHistory,
      canManageContacts,
      canManageGuardians,
    ] = await Promise.all([
      session.isPlatformAdmin || hasAnyOrgPermission(session, orgId, "members.view_sensitive"),
      session.isPlatformAdmin || checkUserPermission(session.userId, orgId, "payments.view", member.registration_branch_id).then((r) => r.allowed),
      session.isPlatformAdmin || checkUserPermission(session.userId, orgId, "attendance.view", member.registration_branch_id).then((r) => r.allowed),
      session.isPlatformAdmin || checkUserPermission(session.userId, orgId, "subscriptions.view", member.registration_branch_id).then((r) => r.allowed),
      session.isPlatformAdmin || hasAnyOrgPermission(session, orgId, "members.view_medical"),
      session.isPlatformAdmin || hasAnyOrgPermission(session, orgId, "members.update_medical"),
      session.isPlatformAdmin || hasAnyOrgPermission(session, orgId, "members.view_documents"),
      session.isPlatformAdmin || hasAnyOrgPermission(session, orgId, "members.upload_documents"),
      session.isPlatformAdmin || hasAnyOrgPermission(session, orgId, "members.view_notes"),
      session.isPlatformAdmin || hasAnyOrgPermission(session, orgId, "members.manage_notes"),
      session.isPlatformAdmin || hasAnyOrgPermission(session, orgId, "members.manage_tags"),
      session.isPlatformAdmin ||
        Promise.all([
          hasAnyOrgPermission(session, orgId, "members.view_history"),
          checkUserPermission(session.userId, orgId, "audit.view").then((r) => r.allowed),
        ]).then(([a, b]) => a || b),
      session.isPlatformAdmin || hasAnyOrgPermission(session, orgId, "members.manage_contacts"),
      session.isPlatformAdmin || hasAnyOrgPermission(session, orgId, "members.manage_guardians"),
    ]);

    const [subscriptions, payments, attendance, auditLogs, signedAvatarUrl] = await Promise.all([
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
      canViewHistory
        ? prisma.audit_logs.findMany({
            where: { organization_id: orgId, entity_type: "member", entity_id: member.id },
            include: { app_users: { select: { full_name: true } } },
            orderBy: { created_at: "desc" },
            take: 30,
          })
        : Promise.resolve([]),
      createPrivateSignedUrl(MEMBER_AVATAR_BUCKET, member.profile_image_path, 600),
    ]);

    const activeSubscription =
      subscriptions.find((s) => s.status === "active" || s.status === "frozen") ??
      subscriptions.find((s) => s.status === "scheduled") ??
      null;
    const rawEmail = member.email ?? member.app_users_members_user_idToapp_users?.email ?? null;

    return {
      member: {
        id: member.id,
        memberNumber: member.member_number,
        firstName: member.first_name,
        middleName: member.middle_name,
        lastName: member.last_name,
        fullName: buildDisplayName(
          member.first_name,
          member.last_name,
          member.app_users_members_user_idToapp_users?.full_name,
          member.member_number,
        ),
        primaryPhone: canViewSensitive ? member.primary_phone : maskPhone(member.primary_phone),
        alternativePhone: canViewSensitive ? member.alternative_phone : null,
        email: canViewSensitive ? rawEmail : maskEmail(rawEmail),
        nationalId: canViewSensitive ? member.national_id : null,
        nationalityCountryId: member.nationality_country_id,
        nationalityNameEn: member.geo_countries?.name_en ?? null,
        nationalityNameAr: member.geo_countries?.name_ar ?? null,
        address: canViewSensitive ? member.address : null,
        dateOfBirth: member.date_of_birth ? toIsoDateString(member.date_of_birth) : null,
        gender: member.gender,
        preferredContactMethod: member.preferred_contact_method,
        emergencyContactName: canViewSensitive ? member.emergency_contact_name : null,
        emergencyContactPhone: canViewSensitive ? member.emergency_contact_phone : null,
        notes: canViewNotes ? member.notes : null,
        profileImagePath: member.profile_image_path,
        signedAvatarUrl,
        status: member.status,
        statusReason: member.status_reason,
        mergedIntoMemberId: member.merged_into_member_id,
        hasAuthAccount: Boolean(member.user_id),
        registrationBranchId: member.registration_branch_id,
        registrationBranchName: regBranch?.name ?? null,
        preferredBranchId: member.preferred_branch_id,
        preferredBranchName: prefBranch?.name ?? null,
        joinedAt: member.joined_at?.toISOString() ?? null,
        archivedAt: member.archived_at?.toISOString() ?? null,
        createdAt: member.created_at.toISOString(),
        tags: member.member_tag_assignments.map((a) => ({
          id: a.member_tags.id,
          code: a.member_tags.code,
          nameEn: a.member_tags.name_en,
          nameAr: a.member_tags.name_ar,
          color: a.member_tags.color,
        })),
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
        canViewMedical,
        canUpdateMedical,
        canViewDocuments,
        canUploadDocuments,
        canViewNotes,
        canManageNotes,
        canManageTags,
        canViewHistory,
        canManageContacts,
        canManageGuardians,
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

    const manualMemberNumber = data.memberNumber?.trim() || null;

    if (manualMemberNumber) {
      const dupNum = await prisma.members.findUnique({
        where: { organization_id_member_number: { organization_id: orgId, member_number: manualMemberNumber } },
        select: { id: true },
      });
      if (dupNum) throw AppError.conflict(`Member code '${manualMemberNumber}' already exists.`);
    }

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
      const memberNumber = manualMemberNumber ?? (await allocateNextMemberCode(tx, orgId));
      const member = await tx.members.create({
        data: {
          organization_id: orgId,
          registration_branch_id: data.registrationBranchId,
          preferred_branch_id: data.registrationBranchId,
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

      await tx.member_status_history.create({
        data: {
          organization_id: orgId,
          member_id: member.id,
          old_status: null,
          new_status: initialStatus,
          reason: "Initial member registration",
          changed_by: session.userId,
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
    const nextEmail = data.email !== undefined ? data.email : existing.email;

    const settings = await getOrgMembershipSettings(orgId);
    if (settings.require_national_id && !nextNationalId) {
      throw AppError.validation("National ID is required by organization policy.");
    }

    // Duplicate detection on update (previously missing!)
    if (nextPhone || nextNationalId || nextEmail) {
      const candidates = await prisma.members.findMany({
        where: {
          organization_id: orgId,
          id: { not: existing.id },
          status: { not: "archived" },
          OR: [
            ...(nextNationalId ? [{ national_id: nextNationalId }] : []),
            ...(nextPhone ? [{ primary_phone: nextPhone }] : []),
            ...(nextEmail ? [{ email: { equals: nextEmail, mode: "insensitive" as const } }] : []),
          ],
        },
        select: {
          id: true,
          member_number: true,
          first_name: true,
          last_name: true,
          primary_phone: true,
          email: true,
          national_id: true,
          date_of_birth: true,
          status: true,
        },
        take: 10,
      });
      const dupEval = evaluateDuplicates(
        {
          excludeMemberId: existing.id,
          firstName: data.firstName ?? existing.first_name,
          lastName: data.lastName ?? existing.last_name,
          primaryPhone: nextPhone,
          email: nextEmail,
          nationalId: nextNationalId,
        },
        candidates.map((c) => ({
          id: c.id,
          memberNumber: c.member_number,
          firstName: c.first_name,
          lastName: c.last_name,
          primaryPhone: c.primary_phone,
          email: c.email,
          nationalId: c.national_id,
          dateOfBirth: c.date_of_birth ? toIsoDateString(c.date_of_birth) : null,
          status: c.status,
        })),
        {
          duplicateDetectionEnabled: settings.duplicate_detection_enabled,
          allowSharedPhones: settings.allow_shared_phones,
          duplicatePhonePolicy: settings.duplicate_phone_policy as "allow" | "warn" | "block",
          duplicateNationalIdPolicy: settings.duplicate_national_id_policy as "allow" | "warn" | "block",
        },
      );
      if (dupEval.hasBlockingMatch && !data.confirmDuplicateOverride) {
        throw AppError.conflict(dupEval.matches[0]?.message ?? "Duplicate member detected.");
      }
      if (dupEval.hasBlockingMatch && data.confirmDuplicateOverride) {
        if (
          !session.isPlatformAdmin &&
          !(await hasAnyOrgPermission(session, orgId, "members.override_duplicate"))
        ) {
          throw AppError.forbidden("Overriding a duplicate match requires members.override_duplicate permission.");
        }
      }
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.members.update({
        where: { id: existing.id },
        data: {
          first_name: data.firstName ?? existing.first_name,
          last_name: data.lastName ?? existing.last_name,
          primary_phone: nextPhone,
          alternative_phone: nextAltPhone,
          email: nextEmail,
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

      const trackedPairs: Array<[string, unknown, unknown]> = [
        ["first_name", existing.first_name, updated.first_name],
        ["last_name", existing.last_name, updated.last_name],
        ["primary_phone", existing.primary_phone, updated.primary_phone],
        ["alternative_phone", existing.alternative_phone, updated.alternative_phone],
        ["email", existing.email, updated.email],
        ["national_id", existing.national_id, updated.national_id],
        ["address", existing.address, updated.address],
        ["gender", existing.gender, updated.gender],
        ["date_of_birth", existing.date_of_birth?.toISOString() ?? null, updated.date_of_birth?.toISOString() ?? null],
        ["emergency_contact_name", existing.emergency_contact_name, updated.emergency_contact_name],
        ["emergency_contact_phone", existing.emergency_contact_phone, updated.emergency_contact_phone],
        ["notes", existing.notes, updated.notes],
        ["profile_image_path", existing.profile_image_path, updated.profile_image_path],
      ];
      const changes = trackedPairs
        .filter(([, oldVal, newVal]) => oldVal !== newVal)
        .map(([fieldName, oldValue, newValue]) => ({ fieldName, oldValue, newValue }));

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

    // Enforce explicit member status transition state machine
    const rule = assertValidStatusTransition(
      existing.status as MemberStatus,
      data.status as MemberStatus,
      data.reason,
    );

    const hasPerm =
      session.isPlatformAdmin ||
      (await checkUserPermission(session.userId, orgId, rule.permission, existing.registration_branch_id ?? null)).allowed ||
      (rule.fallbackPermission
        ? (await checkUserPermission(session.userId, orgId, rule.fallbackPermission, existing.registration_branch_id ?? null)).allowed
        : false);
    if (!hasPerm) {
      throw AppError.forbidden(`Missing required permission: ${rule.permission}`);
    }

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
      await tx.member_status_history.create({
        data: {
          organization_id: orgId,
          member_id: existing.id,
          old_status: existing.status,
          new_status: data.status,
          reason: data.reason,
          changed_by: session.userId,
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

    const member = await prisma.members.findFirst({ where: { id: data.memberId, organization_id: orgId } });
    if (!member) throw AppError.notFound("Member");

    await requireAnyAttendancePermission(
      session,
      orgId,
      ATTENDANCE_PERM_GROUPS.qrGenerate,
      member.registration_branch_id ?? null,
    );

    const issued = await issueMemberQr({
      organizationId: orgId,
      memberId: member.id,
      credentialMode: "static",
      actorUserId: session.userId,
      reason: data.reason,
      requestMeta: getRequestMeta(),
    });
    return {
      credentialId: issued.credentialId,
      credentialPrefix: issued.credentialPrefix,
      rawToken: issued.rawToken,
      issuedAt: issued.issuedAt,
    };
  });

export const revokeMemberQrCredentialFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => memberQrActionSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();

    const member = await prisma.members.findFirst({ where: { id: data.memberId, organization_id: orgId } });
    if (!member) throw AppError.notFound("Member");

    await requireAnyAttendancePermission(
      session,
      orgId,
      ATTENDANCE_PERM_GROUPS.qrRevoke,
      member.registration_branch_id ?? null,
    );

    const activeCred = await prisma.member_credentials.findFirst({
      where: { organization_id: orgId, member_id: member.id, credential_type: "qr", credential_mode: "static", status: "active" },
      select: { id: true },
    });
    if (!activeCred) throw AppError.notFound("Active QR credential");

    await revokeQrCredentialById({
      organizationId: orgId,
      credentialId: activeCred.id,
      actorUserId: session.userId,
      reason: data.reason,
      requestMeta: getRequestMeta(),
    });

    return { ok: true, revokedCount: 1 };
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
