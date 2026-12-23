import { createServerFn } from "@tanstack/react-start";
import type { Prisma } from "@/server/db/generated/prisma/client";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent, logSecurityEvent } from "@/server/lib/audit";
import { enforceRateLimit, RATE_LIMITS } from "@/server/lib/rate-limit";
import { isoDateToUtcDate, todayInTimezone, toIsoDateString } from "@/server/memberships/dates";
import {
  evaluateGuestPassRedemption,
  generateGuestPassToken,
  hashGuestPassToken,
  isLikelyGuestPassToken,
} from "@/server/memberships/guest-passes";
import {
  issueGuestPassSchema,
  listGuestPassesSchema,
  revokeGuestPassSchema,
  verifyGuestPassSchema,
} from "@/features/subscriptions/schemas-extended";
import type { PaginatedResult } from "@/types/api";

export const listGuestPassesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listGuestPassesSchema.parse(input ?? {}))
  .handler(async ({ data }): Promise<PaginatedResult<{
    id: string;
    subscriptionId: string;
    subscriptionNumber: string;
    guestName: string;
    guestPhone: string | null;
    passCodePrefix: string;
    validFrom: string;
    validUntilExclusive: string;
    status: string;
    usedAt: string | null;
    usedBranchName: string | null;
    createdAt: string;
  }>> => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "guest_passes.view");

    const prisma = getPrisma();
    const where: Prisma.subscription_guest_passesWhereInput = {
      organization_id: orgId,
      ...(data.subscriptionId ? { subscription_id: data.subscriptionId } : {}),
      ...(data.status ? { status: data.status } : {}),
    };

    const [totalItems, rows] = await Promise.all([
      prisma.subscription_guest_passes.count({ where }),
      prisma.subscription_guest_passes.findMany({
        where,
        include: {
          membership_subscriptions: { select: { subscription_number: true } },
          branches: { select: { name: true } },
        },
        orderBy: { created_at: "desc" },
        skip: (data.page - 1) * data.pageSize,
        take: data.pageSize,
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    return {
      items: rows.map((p) => ({
        id: p.id,
        subscriptionId: p.subscription_id,
        subscriptionNumber: p.membership_subscriptions.subscription_number,
        guestName: p.guest_name,
        guestPhone: p.guest_phone,
        passCodePrefix: p.pass_code_prefix,
        validFrom: toIsoDateString(p.valid_from),
        validUntilExclusive: toIsoDateString(p.valid_until_exclusive),
        status: p.status,
        usedAt: p.used_at?.toISOString() ?? null,
        usedBranchName: p.branches?.name ?? null,
        createdAt: p.created_at.toISOString(),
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

export const issueGuestPassFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => issueGuestPassSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const sub = await prisma.membership_subscriptions.findFirst({
      where: { id: data.subscriptionId, organization_id: orgId },
      select: { id: true, branch_id: true, member_id: true, subscription_number: true, status: true },
    });
    if (!sub) throw AppError.notFound("Subscription");
    if (sub.status !== "active") {
      throw AppError.validation(`Guest passes require an active subscription (current: '${sub.status}').`);
    }

    await requirePermission(session, orgId, "guest_passes.create", sub.branch_id);

    if (data.validUntilExclusive <= data.validFrom) {
      throw AppError.validation("validUntilExclusive must be after validFrom.");
    }

    const entitlement = data.entitlementId
      ? await prisma.subscription_entitlements.findFirst({
          where: { id: data.entitlementId, organization_id: orgId, subscription_id: sub.id },
        })
      : await prisma.subscription_entitlements.findFirst({
          where: {
            organization_id: orgId,
            subscription_id: sub.id,
            entitlement_code_snapshot: "guest_passes",
          },
        });
    if (!entitlement) {
      throw AppError.validation("This subscription does not include a guest passes entitlement.");
    }

    const token = generateGuestPassToken();

    return prisma.$transaction(async (tx) => {
      // Reserve 1 guest pass credit atomically before issuing
      await tx.$queryRaw`
        SELECT * FROM app_security.apply_entitlement_operation(
          ${orgId}::uuid,
          ${entitlement.id}::uuid,
          ${sub.branch_id}::uuid,
          'reserve'::text,
          1::integer,
          'guest_pass'::text,
          'subscription_guest_pass'::text,
          ${sub.id}::uuid,
          ${'guest_pass_reserve:' + data.idempotencyKey}::text,
          ${data.validFrom}::date,
          ${session.userId}::uuid,
          ${'Reserved for guest pass: ' + data.guestName}::text,
          NULL::text,
          NULL::uuid,
          NULL::timestamptz,
          NULL::uuid,
          NULL::integer
        )
      `;

      const pass = await tx.subscription_guest_passes.create({
        data: {
          organization_id: orgId,
          subscription_id: sub.id,
          entitlement_id: entitlement.id,
          guest_member_id: data.guestMemberId ?? null,
          guest_name: data.guestName,
          guest_phone: data.guestPhone ?? null,
          pass_code_prefix: token.passCodePrefix,
          pass_code_hash: token.tokenHash,
          valid_from: isoDateToUtcDate(data.validFrom),
          valid_until_exclusive: isoDateToUtcDate(data.validUntilExclusive),
          status: "issued",
          issued_by: session.userId,
          idempotency_key: data.idempotencyKey,
        },
      });

      await tx.notifications.createMany({
        data: [
          {
            organization_id: orgId,
            branch_id: sub.branch_id,
            definition_code: "guest_pass.issued",
            member_id: sub.member_id,
            entity_type: "guest_pass",
            entity_id: pass.id,
            channel: "in_app",
            payload: { guest_name: data.guestName, subscription_number: sub.subscription_number },
            dedupe_key: `guest_pass.issued:${pass.id}`,
          },
        ],
        skipDuplicates: true,
      });

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: sub.branch_id,
          actorUserId: session.userId,
          action: "guest_pass.issued",
          entityType: "subscription_guest_pass",
          entityId: pass.id,
          ...meta,
        },
        tx,
      );

      // Raw code returned ONCE — only SHA-256 hash stored in DB
      return {
        id: pass.id,
        rawPassCode: token.rawToken,
        passCodePrefix: pass.pass_code_prefix,
        validFrom: data.validFrom,
        validUntilExclusive: data.validUntilExclusive,
      };
    });
  });

export const verifyAndConsumeGuestPassFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => verifyGuestPassSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    enforceRateLimit(`guest_pass:${session.userId}`, RATE_LIMITS.guestPassVerify);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "guest_passes.consume", data.branchId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const branch = await prisma.branches.findFirst({
      where: { id: data.branchId, organization_id: orgId, status: "active" },
      select: { id: true, name: true, timezone: true },
    });
    if (!branch) throw AppError.notFound("Active branch");

    if (!isLikelyGuestPassToken(data.passCode)) {
      await logSecurityEvent({
        organizationId: orgId,
        branchId: branch.id,
        actorUserId: session.userId,
        eventType: "guest_pass_invalid_attempt",
        severity: "medium",
        metadata: { reason: "invalid_format" },
        ...meta,
      });
      return { allowed: false, code: "guest_pass_invalid", reason: "Invalid guest pass format." };
    }

    const tokenHash = hashGuestPassToken(data.passCode);
    const branchToday = todayInTimezone(branch.timezone);

    return prisma.$transaction(async (tx) => {
      const pass = await tx.subscription_guest_passes.findFirst({
        where: { organization_id: orgId, pass_code_hash: tokenHash },
        include: {
          membership_subscriptions: { select: { id: true, status: true, member_id: true, subscription_number: true } },
        },
      });

      if (!pass) {
        await logSecurityEvent(
          {
            organizationId: orgId,
            branchId: branch.id,
            actorUserId: session.userId,
            eventType: "guest_pass_invalid_attempt",
            severity: "high",
            metadata: { reason: "not_found" },
            ...meta,
          },
          { db: tx },
        );
        return { allowed: false, code: "guest_pass_invalid", reason: "Guest pass not found." };
      }

      const branchAccess = await tx.subscription_branch_access.findUnique({
        where: {
          subscription_id_branch_id: {
            subscription_id: pass.subscription_id,
            branch_id: branch.id,
          },
        },
      });

      const branchAllowed = branchAccess
        ? branchAccess.access_type === "allowed" &&
          branchToday >= toIsoDateString(branchAccess.valid_from) &&
          branchToday < toIsoDateString(branchAccess.valid_until_exclusive)
        : false;

      const check = evaluateGuestPassRedemption({
        passStatus: pass.status,
        validFrom: toIsoDateString(pass.valid_from),
        validUntilExclusive: toIsoDateString(pass.valid_until_exclusive),
        branchToday,
        subscriptionStatus: pass.membership_subscriptions.status,
        branchAccessAllowed: branchAllowed,
      });

      if (!check.allowed) {
        if (check.code === "guest_pass_already_used") {
          await logSecurityEvent(
            {
              organizationId: orgId,
              branchId: branch.id,
              actorUserId: session.userId,
              eventType: "guest_pass_replay_attempt",
              severity: "high",
              metadata: { guestPassId: pass.id },
              ...meta,
            },
            { db: tx },
          );
        }
        return { allowed: false, code: check.code ?? "denied", reason: check.reason ?? "Guest pass denied." };
      }

      if (data.consume) {
        // Atomic single-use guard prevents concurrent replay
        const updatedCount = await tx.subscription_guest_passes.updateMany({
          where: { id: pass.id, status: "issued" },
          data: {
            status: "used",
            used_at: new Date(),
            used_branch_id: branch.id,
            processed_by: session.userId,
          },
        });
        if (updatedCount.count === 0) {
          return {
            allowed: false,
            code: "guest_pass_already_used",
            reason: "This guest pass has already been redeemed.",
          };
        }

        await tx.$queryRaw`
          SELECT * FROM app_security.apply_entitlement_operation(
            ${orgId}::uuid,
            ${pass.entitlement_id}::uuid,
            ${branch.id}::uuid,
            'consume'::text,
            1::integer,
            'guest_pass'::text,
            'subscription_guest_pass'::text,
            ${pass.id}::uuid,
            ${'guest_pass_consume:' + pass.id}::text,
            ${branchToday}::date,
            ${session.userId}::uuid,
            ${'Guest pass redeemed: ' + pass.guest_name}::text,
            NULL::text,
            NULL::uuid,
            NULL::timestamptz,
            NULL::uuid,
            0::integer
          )
        `;

        await tx.notifications.createMany({
          data: [
            {
              organization_id: orgId,
              branch_id: branch.id,
              definition_code: "guest_pass.consumed",
              member_id: pass.membership_subscriptions.member_id,
              entity_type: "guest_pass",
              entity_id: pass.id,
              channel: "in_app",
              payload: { guest_name: pass.guest_name, branch_name: branch.name },
              dedupe_key: `guest_pass.consumed:${pass.id}`,
            },
          ],
          skipDuplicates: true,
        });

        await logAuditEvent(
          {
            organizationId: orgId,
            branchId: branch.id,
            actorUserId: session.userId,
            action: "guest_pass.consumed",
            entityType: "subscription_guest_pass",
            entityId: pass.id,
            ...meta,
          },
          tx,
        );
      }

      return {
        allowed: true,
        code: "ok",
        reason: null,
        guestPassId: pass.id,
        guestName: pass.guest_name,
        subscriptionNumber: pass.membership_subscriptions.subscription_number,
      };
    });
  });

export const revokeGuestPassFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => revokeGuestPassSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const pass = await prisma.subscription_guest_passes.findFirst({
      where: { id: data.guestPassId, organization_id: orgId },
      include: { membership_subscriptions: { select: { branch_id: true } } },
    });
    if (!pass) throw AppError.notFound("Guest pass");
    if (pass.status !== "issued") {
      throw AppError.validation(`Only issued guest passes can be revoked (current: '${pass.status}').`);
    }

    await requirePermission(session, orgId, "guest_passes.revoke", pass.membership_subscriptions.branch_id);

    return prisma.$transaction(async (tx) => {
      await tx.subscription_guest_passes.update({
        where: { id: pass.id },
        data: {
          status: "revoked",
          revoked_by: session.userId,
          revoked_at: new Date(),
          revoke_reason: data.reason,
        },
      });

      await tx.$queryRaw`
        SELECT * FROM app_security.apply_entitlement_operation(
          ${orgId}::uuid,
          ${pass.entitlement_id}::uuid,
          ${pass.membership_subscriptions.branch_id}::uuid,
          'release'::text,
          1::integer,
          'guest_pass'::text,
          'subscription_guest_pass'::text,
          ${pass.id}::uuid,
          ${'guest_pass_revoke_release:' + pass.id}::text,
          NULL::date,
          ${session.userId}::uuid,
          ${'Released on revoke: ' + data.reason}::text,
          NULL::text,
          NULL::uuid,
          NULL::timestamptz,
          NULL::uuid,
          NULL::integer
        )
      `;

      await logAuditEvent(
        {
          organizationId: orgId,
          branchId: pass.membership_subscriptions.branch_id,
          actorUserId: session.userId,
          action: "guest_pass.revoked",
          entityType: "subscription_guest_pass",
          entityId: pass.id,
          ...meta,
        },
        tx,
      );
      return { id: pass.id, status: "revoked" };
    });
  });
