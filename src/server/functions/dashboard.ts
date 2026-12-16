import { createServerFn } from "@tanstack/react-start";
import { requirePermission } from "@/server/auth/middleware";

/**
 * Dashboard aggregates — MOCK DATA for the foundation shell only.
 * TODO(database phase): replace with Prisma aggregations scoped by the
 * session's data scope (company vs branch) and permission checks.
 */

export interface DashboardStat {
  id: string;
  label: string;
  value: string;
  /**non-sensitive trend hint rendered next to the value */
  delta: string;
  deltaTone: "positive" | "negative" | "neutral";
}

export interface DashboardSummary {
  stats: DashboardStat[];
  weeklyCheckIns: { day: string; checkIns: number }[];
  recentActivity: { id: string; label: string; detail: string; time: string }[];
  /** Branch names available for the (mock) branch switcher. */
  branches: string[];
}

const MOCK_SUMMARY: DashboardSummary = {
  stats: [
    {
      id: "active-members",
      label: "Active members",
      value: "1,284",
      delta: "+4.2%",
      deltaTone: "positive",
    },
    {
      id: "checkins-today",
      label: "Check-ins today",
      value: "312",
      delta: "+18",
      deltaTone: "positive",
    },
    {
      id: "revenue-month",
      label: "Revenue (month)",
      value: "$48,210",
      delta: "+2.8%",
      deltaTone: "positive",
    },
    {
      id: "expiring",
      label: "Expiring in 7 days",
      value: "47",
      delta: "Needs follow-up",
      deltaTone: "neutral",
    },
  ],
  weeklyCheckIns: [
    { day: "Mon", checkIns: 286 },
    { day: "Tue", checkIns: 301 },
    { day: "Wed", checkIns: 274 },
    { day: "Thu", checkIns: 318 },
    { day: "Fri", checkIns: 342 },
    { day: "Sat", checkIns: 258 },
    { day: "Sun", checkIns: 196 },
  ],
  recentActivity: [
    {
      id: "a1",
      label: "New membership activated",
      detail: "Annual plan · Downtown branch",
      time: "5 min ago",
    },
    {
      id: "a2",
      label: "Payment received",
      detail: "Invoice #INV-2041 · $59.00",
      time: "22 min ago",
    },
    {
      id: "a3",
      label: "Trainer session booked",
      detail: "Strength block · Coach Sara",
      time: "48 min ago",
    },
    {
      id: "a4",
      label: "Membership expiring soon",
      detail: "47 members expire this week",
      time: "1 hr ago",
    },
  ],
  branches: ["Downtown", "Northgate", "Riverside"],
};

export const getDashboardSummary = createServerFn()
  .middleware([requirePermission("dashboard.read")])
  .handler(async (): Promise<DashboardSummary> => {
    return structuredClone(MOCK_SUMMARY);
  });
