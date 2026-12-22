import { LayoutDashboard, type LucideIcon } from "lucide-react";
import { clientEnv } from "@/config/env";

/** Application display name (client-safe configuration). */
export const APP_NAME = clientEnv.VITE_APP_NAME;

/** Single navigation entry in the application shell. */
export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
}

/** Grouped navigation section rendered in the sidebar. */
export interface NavSection {
  label: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    label: "Overview",
    items: [{ label: "Dashboard", to: "/", icon: LayoutDashboard }],
  },
];
