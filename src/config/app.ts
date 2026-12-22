import {
  BarChart3,
  Building2,
  ClipboardCheck,
  CreditCard,
  Dumbbell,
  FileSearch,
  KeyRound,
  LayoutDashboard,
  MapPin,
  Repeat,
  ScanLine,
  Settings,
  Shield,
  ShieldAlert,
  Sparkles,
  UserCheck,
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
  membership_plans: Sparkles,
  subscriptions: Repeat,
  payments: CreditCard,
  membership_access: ScanLine,
  attendance: UserCheck,
  membership_reports: BarChart3,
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
