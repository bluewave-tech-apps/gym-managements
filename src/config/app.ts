import {
  Building2,
  ClipboardCheck,
  Dumbbell,
  FileSearch,
  KeyRound,
  LayoutDashboard,
  MapPin,
  Settings,
  Shield,
  ShieldAlert,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";
import { clientEnv } from "@/config/env";

/** Application display name (client-safe configuration). */
export const APP_NAME = clientEnv.VITE_APP_NAME;

/** Single navigation entry in the application shell. */
export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  moduleCode?: string;
}

/** Grouped navigation section rendered in the sidebar. */
export interface NavSection {
  label: string;
  items: NavItem[];
}

export const MODULE_ICONS: Record<string, LucideIcon> = {
  organization: Building2,
  branches: MapPin,
  employees: UserCog,
  members: Users,
  trainers: Dumbbell,
  roles: Shield,
  permissions: KeyRound,
  approvals: ClipboardCheck,
  audit: FileSearch,
  security: ShieldAlert,
  settings: Settings,
};

export const NAV_SECTIONS: NavSection[] = [
  {
    label: "Overview",
    items: [{ label: "Dashboard", to: "/", icon: LayoutDashboard }],
  },
];
