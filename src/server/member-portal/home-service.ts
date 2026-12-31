import { getPrisma } from "@/server/db/client";
import { createPrivateSignedUrl, MEMBER_AVATAR_BUCKET } from "@/server/supabase/storage";
import { todayInTimezone, toIsoDateString } from "@/server/memberships/dates";
import type { ActiveMemberContext } from "./context";

export interface MemberPortalHomeDto {
  member: {
    fullName: string;
    firstName: string;
    memberNumber: string;
    status: string;
    avatarUrl: string | null;
    currentBranchName: string | null;
    currentBranchId: string | null;
    joinedAt: string;
  };
  organization: {
    name: string;
    currencyCode: string;
  };
  subscription: {
    id: string;
    subscriptionNumber: string;
    planName: string;
    status: string;
    paymentStatus: string;
    startDate: string;
    endDate: string;
    totalDays: number;
    remainingDays: number;
    progressPercent: number;
    freezesUsed: number;
    freezesAllowed: number | null;
    guestPassesUsed: number;
    guestPassesAllowed: number | null;
  } | null;
  openSession: {
    id: string;
    branchName: string;
    checkInAt: string;
  } | null;
  stats: {
    totalVisits: number;
    monthVisits: number;
    activeProgramProgressPercent: number | null;
    workoutsCompleted: number;
  };
  todayClasses: Array<{
    sessionId: string;
    className: string;
    branchName: string;
    startsAt: string;
    endsAt: string;
    trainerName: string | null;
    capacity: number;
    bookedCount: number;
  }>;
  activeProgram: {
    assignmentId: string;
    title: string;
    trainerName: string | null;
    status: string;
    progressPercent: number;
  } | null;
  recentCheckins: Array<{
    id: string;
    branchName: string;
    checkInAt: string;
    checkOutAt: string | null;
    entryMethod: string;
    status: string;
  }>;
}

export async function getMemberPortalHome(ctx: ActiveMemberContext): Promise<MemberPortalHomeDto> {
  const prisma = getPrisma();
  const orgId = ctx.organizationId;
  const memberId = ctx.member.id;
  const now = new Date();

  const [org, prefs, homeBranch, activeSub, openSession, totalVisits, monthVisits, recentCheckins, activeProgram, workoutsCompleted] =
    await Promise.all([
      prisma.organizations.findUnique({
        where: { id: orgId },
        select: { name: true, currency_code: true },
      }),
      prisma.member_portal_preferences.findUnique({
        where: { organization_id_member_id: { organization_id: orgId, member_id: memberId } },
        select: { preferred_display_branch_id: true },
      }),
      (ctx.member.preferredBranchId ?? ctx.member.registrationBranchId)
        ? prisma.branches.findFirst({
            where: {
              id: (ctx.member.preferredBranchId ?? ctx.member.registrationBranchId)!,
              organization_id: orgId,
            },
            select: { id: true, name: true, timezone: true },
          })
        : Promise.resolve(null),
      prisma.membership_subscriptions.findFirst({
        where: {
          organization_id: orgId,
          member_id: memberId,
          status: { in: ["active", "frozen", "scheduled"] },
        },
        include: {
          membership_plans: { select: { name: true } },
          membership_freezes: {
            where: { status: { in: ["active", "completed", "approved"] } },
            select: { id: true },
          },
          subscription_guest_passes: {
            select: { id: true },
          },
          subscription_benefit_snapshots: {
            select: { benefit_code: true, is_enabled: true, config_value: true },
          },
        },
        orderBy: [{ status: "asc" }, { end_date: "desc" }],
      }),
      prisma.attendance_records.findFirst({
        where: { organization_id: orgId, member_id: memberId, status: "open", check_out_at: null },
        include: { branches: { select: { name: true } } },
        orderBy: { check_in_at: "desc" },
      }),
      prisma.attendance_records.count({
        where: {
          organization_id: orgId,
          member_id: memberId,
          status: { in: ["open", "completed", "auto_closed"] },
        },
      }),
      prisma.attendance_records.count({
        where: {
          organization_id: orgId,
          member_id: memberId,
          status: { in: ["open", "completed", "auto_closed"] },
          check_in_at: { gte: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)) },
        },
      }),
      prisma.attendance_records.findMany({
        where: {
          organization_id: orgId,
          member_id: memberId,
          status: { in: ["open", "completed", "auto_closed"] },
        },
        include: { branches: { select: { name: true } } },
        orderBy: { check_in_at: "desc" },
        take: 5,
      }),
      prisma.member_training_programs.findFirst({
        where: { organization_id: orgId, member_id: memberId, status: "active" },
        orderBy: { created_at: "desc" },
        select: {
          id: true,
          program_name: true,
          status: true,
          duration_weeks: true,
          days_per_week: true,
          member_program_trainers: {
            take: 1,
            select: {
              trainers: {
                select: {
                  employees: { select: { first_name: true, last_name: true } },
                },
              },
            },
          },
        },
      }),
      prisma.member_workout_sessions.count({
        where: { organization_id: orgId, member_id: memberId, status: "completed" },
      }),
    ]);

  // Display branch resolution (preference > home branch)
  const displayBranchId = prefs?.preferred_display_branch_id ?? homeBranch?.id ?? null;
  const displayBranch =
    displayBranchId && displayBranchId !== homeBranch?.id
      ? await prisma.branches.findFirst({
          where: { id: displayBranchId, organization_id: orgId, status: "active" },
          select: { id: true, name: true, timezone: true },
        })
      : homeBranch;

  const startOfDayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const endOfDayUtc = new Date(startOfDayUtc.getTime() + 86_400_000);

  const todaySessions = await prisma.class_sessions.findMany({
    where: {
      organization_id: orgId,
      status: { in: ["scheduled", "published"] },
      starts_at: { gte: startOfDayUtc, lt: endOfDayUtc },
      ...(displayBranch ? { branch_id: displayBranch.id } : {}),
    },
    include: {
      classes: { select: { name: true } },
      branches: { select: { name: true } },
      class_session_trainers: {
        where: { role: "lead" },
        take: 1,
        include: {
          trainers: {
            select: {
              employees: { select: { first_name: true, last_name: true } },
            },
          },
        },
      },
      class_bookings: {
        where: { status: { in: ["confirmed", "checked_in"] } },
        select: { id: true },
      },
    },
    orderBy: { starts_at: "asc" },
    take: 4,
  }).catch(() => []);

  let avatarUrl: string | null = null;
  if (ctx.member.profileImagePath) {
    try {
      avatarUrl = await createPrivateSignedUrl(MEMBER_AVATAR_BUCKET, ctx.member.profileImagePath, 300);
    } catch {
      avatarUrl = null;
    }
  }

  let subDto: MemberPortalHomeDto["subscription"] = null;
  if (activeSub) {
    const startIso = toIsoDateString(activeSub.start_date);
    const endIso = toIsoDateString(activeSub.end_date);
    const todayIso = todayInTimezone(displayBranch?.timezone || "UTC", now);
    const startMs = new Date(`${startIso}T00:00:00Z`).getTime();
    const endMs = new Date(`${endIso}T00:00:00Z`).getTime();
    const todayMs = new Date(`${todayIso}T00:00:00Z`).getTime();
    const totalDays = Math.max(1, Math.ceil((endMs - startMs) / 86_400_000));
    const remainingDays = Math.max(0, Math.ceil((endMs - todayMs) / 86_400_000));
    const elapsedDays = Math.max(0, Math.min(totalDays, totalDays - remainingDays));

    const extractLimit = (code: string): number | null => {
      const snap = activeSub.subscription_benefit_snapshots.find((b) => b.benefit_code === code);
      if (!snap || !snap.is_enabled || !snap.config_value || typeof snap.config_value !== "object") {
        return null;
      }
      const v = (snap.config_value as Record<string, unknown>).value;
      return typeof v === "number" && Number.isFinite(v) ? Math.floor(v) : null;
    };

    subDto = {
      id: activeSub.id,
      subscriptionNumber: activeSub.subscription_number,
      planName: activeSub.membership_plans.name,
      status: activeSub.status,
      paymentStatus: activeSub.payment_status,
      startDate: startIso,
      endDate: endIso,
      totalDays,
      remainingDays,
      progressPercent: Math.round((elapsedDays / totalDays) * 100),
      freezesUsed: activeSub.membership_freezes.length,
      freezesAllowed: extractLimit("freeze_count") ?? extractLimit("max_freezes"),
      guestPassesUsed: activeSub.subscription_guest_passes.length,
      guestPassesAllowed: extractLimit("guest_passes") ?? extractLimit("guest_pass_count"),
    };
  }

  return {
    member: {
      fullName: ctx.member.fullName,
      firstName: ctx.member.firstName,
      memberNumber: ctx.member.memberNumber,
      status: ctx.member.status,
      avatarUrl,
      currentBranchName: displayBranch?.name ?? null,
      currentBranchId: displayBranch?.id ?? null,
      joinedAt: ctx.member.joinedAt.toISOString(),
    },
    organization: {
      name: org?.name ?? "",
      currencyCode: org?.currency_code ?? "EGP",
    },
    subscription: subDto,
    openSession: openSession
      ? {
          id: openSession.id,
          branchName: openSession.branches.name,
          checkInAt: openSession.check_in_at.toISOString(),
        }
      : null,
    stats: {
      totalVisits,
      monthVisits,
      activeProgramProgressPercent: activeProgram
        ? Math.min(
            100,
            Math.round(
              (workoutsCompleted /
                Math.max(1, (activeProgram.duration_weeks ?? 4) * (activeProgram.days_per_week ?? 3))) *
                100,
            ),
          )
        : null,
      workoutsCompleted,
    },
    todayClasses: todaySessions.map((s) => {
      const emp = s.class_session_trainers[0]?.trainers.employees;
      return {
        sessionId: s.id,
        className: s.classes.name,
        branchName: s.branches.name,
        startsAt: s.starts_at.toISOString(),
        endsAt: s.ends_at.toISOString(),
        trainerName: emp ? `${emp.first_name} ${emp.last_name}`.trim() : null,
        capacity: s.capacity,
        bookedCount: s.class_bookings.length,
      };
    }),
    activeProgram: activeProgram
      ? (() => {
          const emp = activeProgram.member_program_trainers[0]?.trainers.employees;
          const plannedSessions = Math.max(
            1,
            (activeProgram.duration_weeks ?? 4) * (activeProgram.days_per_week ?? 3),
          );
          return {
            assignmentId: activeProgram.id,
            title: activeProgram.program_name,
            trainerName: emp ? `${emp.first_name} ${emp.last_name}`.trim() : null,
            status: activeProgram.status,
            progressPercent: Math.min(100, Math.round((workoutsCompleted / plannedSessions) * 100)),
          };
        })()
      : null,
    recentCheckins: recentCheckins.map((r) => ({
      id: r.id,
      branchName: r.branches.name,
      checkInAt: r.check_in_at.toISOString(),
      checkOutAt: r.check_out_at?.toISOString() ?? null,
      entryMethod: r.entry_method,
      status: r.status,
    })),
  };
}
