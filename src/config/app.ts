import {
  CalendarCheck2,
  CreditCard,
  Dumbbell,
  LayoutDashboard,
  Settings,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import { clientEnv } from "@/config/env";

/** Application display name (client-safe configuration). */
export const APP_NAME = clientEnv.VITE_APP_NAME;

/**
 * Primary navigation structure for the application shell.
 *
 * `permission` is a UX hint for the sidebar only. Authorization is always
 * enforced on the server (server functions/middleware); hiding a nav item
 * is NOT authorization. Items without a matching permission are hidden for
 * convenience; in dev mode (no session) every item renders.
 */
export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  permission?: string;
  /** Show a "Foundation" badge for scaffold/demo surfaces in this phase. */
  badge?: string;
  /**
   * False renders a disabled placeholder (module arrives in a later phase).
   * Placeholder items are not links — their routes do not exist yet and
   * TanStack Router's typed links must never point at missing routes.
   */
  enabled?: boolean;
}

export interface NavSection {
  label: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    label: "Overview",
    items: [{ label: "Dashboard", to: "/", icon: LayoutDashboard, permission: "dashboard.read" }],
  },
  {
    label: "Operations",
    items: [
      {
        label: "Members",
        to: "/members",
        icon: Users,
        permission: "members.read",
        badge: "Preview",
      },
      {
        label: "Subscriptions",
        to: "/subscriptions",
        icon: CreditCard,
        permission: "subscriptions.read",
        enabled: false,
      },
      {
        label: "Attendance",
        to: "/attendance",
        icon: CalendarCheck2,
        permission: "attendance.read",
        enabled: false,
      },
      {
        label: "Trainers",
        to: "/trainers",
        icon: Dumbbell,
        permission: "trainers.read",
        enabled: false,
      },
      {
        label: "Employees",
        to: "/employees",
        icon: UserRound,
        permission: "employees.read",
        enabled: false,
      },
    ],
  },
  {
    label: "System",
    items: [{ label: "Settings", to: "/settings", icon: Settings, permission: "settings.read" }],
  },
];
