import {
  Banknote,
  BarChart3,
  BookOpen,
  Building,
  Building2,
  CalendarDays,
  ClipboardCheck,
  CreditCard,
  Dumbbell,
  FileSearch,
  FileText,
  KeyRound,
  Layers,
  LayoutDashboard,
  MapPin,
  Percent,
  QrCode,
  RefreshCw,
  Repeat,
  RotateCcw,
  ScanLine,
  Settings,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Ticket,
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
  invoices: FileText,
  refunds: RotateCcw,
  cash_management: Banknote,
  discounts: Percent,
  financial_settings: SlidersHorizontal,
  membership_access: ScanLine,
  attendance: UserCheck,
  membership_reports: BarChart3,
  trainers: Dumbbell,
  training_programs: Layers,
  classes: BookOpen,
  class_scheduling: CalendarDays,
  class_bookings: Ticket,
  facilities: Building,
  roles: Shield,
  permissions: KeyRound,
  approvals: ClipboardCheck,
  audit: FileSearch,
  security: ShieldAlert,
  settings: Settings,
  sync: RefreshCw,
  member_portal: QrCode,
};

export const NAV_SECTIONS: NavSection[] = [
  {
    label: "Overview",
    items: [{ label: "Dashboard", to: "/", icon: LayoutDashboard }],
  },
];
