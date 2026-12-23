import type { Prisma } from "@/server/db/generated/prisma/client";
import type { BookingImpactPolicy } from "./types";

export interface SessionBookingSummary {
  sessionId: string;
  confirmedCount: number;
  pendingCount: number;
  waitlistCount: number;
  activeMemberIds: string[];
  waitlistedMemberIds: string[];
  hasActiveBookings: boolean;
}

/**
 * Decoupled read-only port for inspecting Class Booking impact.
 * Class Scheduling NEVER mutates `class_bookings`, `class_cancellations`, or refunds directly.
 * Downstream cancellation/confirmation execution consumes `integration_outbox_events`.
 */
export async function getSessionBookingSummary(
  db: Prisma.TransactionClient,
  organizationId: string,
  sessionId: string,
): Promise<SessionBookingSummary> {
  const bookings = await db.class_bookings.findMany({
    where: {
      organization_id: organizationId,
      session_id: sessionId,
      status: { in: ["pending", "confirmed", "waitlisted"] },
    },
    select: {
      member_id: true,
      status: true,
    },
  });

  const confirmedMembers = new Set<string>();
  const waitlistedMembers = new Set<string>();
  let confirmedCount = 0;
  let pendingCount = 0;
  let waitlistCount = 0;

  for (const b of bookings) {
    if (b.status === "confirmed") {
      confirmedCount += 1;
      confirmedMembers.add(b.member_id);
    } else if (b.status === "pending") {
      pendingCount += 1;
      confirmedMembers.add(b.member_id);
    } else if (b.status === "waitlisted") {
      waitlistCount += 1;
      waitlistedMembers.add(b.member_id);
    }
  }

  return {
    sessionId,
    confirmedCount,
    pendingCount,
    waitlistCount,
    activeMemberIds: Array.from(confirmedMembers),
    waitlistedMemberIds: Array.from(waitlistedMembers),
    hasActiveBookings: confirmedCount + pendingCount > 0,
  };
}

export function buildBookingImpactMetadata(
  summary: SessionBookingSummary,
  policy: BookingImpactPolicy,
  notifyWaitlist: boolean,
): {
  policy: BookingImpactPolicy;
  affectedBookingCount: number;
  waitlistCount: number;
  notifyMemberIds: string[];
  requiresBookingModuleAction: boolean;
} {
  const memberSet = new Set<string>(summary.activeMemberIds);
  if (notifyWaitlist) {
    for (const id of summary.waitlistedMemberIds) memberSet.add(id);
  }
  return {
    policy,
    affectedBookingCount: summary.confirmedCount + summary.pendingCount,
    waitlistCount: summary.waitlistCount,
    notifyMemberIds: Array.from(memberSet),
    requiresBookingModuleAction:
      summary.hasActiveBookings &&
      (policy === "CANCEL_AND_NOTIFY" || policy === "REQUIRE_CONFIRMATION"),
  };
}
