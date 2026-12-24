import { Link, useRouterState } from "@tanstack/react-router";
import { Dumbbell, LayoutDashboard, PanelLeftClose, PanelLeftOpen, RefreshCw } from "lucide-react";
import { APP_NAME, MODULE_ICONS, type NavItem } from "@/config/app";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuthorization } from "@/hooks/use-permission";
import type { AllowedNavScreen } from "@/server/functions/rbac";
import { setMobileSidebarOpen, setSidebarCollapsed, useUiState } from "@/stores/ui-store";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

function NavLink({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const Icon = item.icon;
  const active = pathname === item.to;

  const className = cn(
    "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors",
    active && "bg-sidebar-accent text-sidebar-accent-foreground font-medium",
    collapsed && "justify-center px-0",
  );

  const link = (
    <Link
      to={item.to as "/"}
      className={className}
      onClick={() => setMobileSidebarOpen(false)}
      aria-current={active ? "page" : undefined}
    >
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      {!collapsed ? <span className="flex-1 truncate">{item.label}</span> : null}
    </Link>
  );

  const { dir } = useI18n();
  return collapsed ? (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side={dir === "rtl" ? "left" : "right"}>{item.label}</TooltipContent>
    </Tooltip>
  ) : (
    link
  );
}

const IMPLEMENTED_ROUTES = new Set([
  "/",
  "/organization",
  "/branches",
  "/employees",
  "/employees/invitations",
  "/employees/requests",
  "/members",
  "/members/dashboard",
  "/members/new",
  "/members/duplicates",
  "/members/import",
  "/members/tags",
  "/members/settings",
  "/membership-plans",
  "/membership-plans/new",
  "/subscriptions",
  "/subscriptions/new",
  "/payments",
  "/payments/overview",
  "/payments/new",
  "/payments/verifications",
  "/invoices",
  "/receipts",
  "/refunds",
  "/refunds/approvals",
  "/cash/registers",
  "/cash/shifts",
  "/cash/reconciliation",
  "/discounts",
  "/reports/financial",
  "/settings/financial",
  "/settings/financial-integrations",
  "/access",
  "/access/points",
  "/access/devices",
  "/access/logs",
  "/access/policies",
  "/attendance",
  "/attendance/corrections",
  "/reports/memberships",
  "/trainers",
  "/trainers/new",
  "/training-programs",
  "/training-programs/new",
  "/training-programs/dashboard",
  "/training-programs/goals",
  "/training-programs/reports",
  "/training-programs/audit",
  "/settings/training-programs",
  "/exercises",
  "/exercises/new",
  "/exercises/catalogs",
  "/assessments",
  "/assessments/new",
  "/program-assignments",
  "/program-assignments/new",
  "/workouts",
  "/workouts/reviews",
  "/my-training",
  "/my-training/progress",
  "/classes",
  "/classes/new",
  "/facilities",
  "/facilities/new",
  "/facilities/equipment",
  "/facilities/maintenance",
  "/scheduling",
  "/scheduling/dashboard",
  "/scheduling/list",
  "/scheduling/new",
  "/scheduling/series",
  "/scheduling/trainers",
  "/scheduling/facilities",
  "/scheduling/conflicts",
  "/scheduling/exceptions",
  "/scheduling/history",
  "/scheduling/settings",
  "/rbac/roles",
  "/rbac/permissions",
  "/rbac/matrix",
  "/rbac/overrides",
  "/rbac/effective",
  "/approvals",
  "/approvals/policies",
  "/audit",
  "/audit/permissions",
  "/security/events",
  "/security/suspicious",
  "/settings/organization",
  "/sync",
]);

function groupScreens(screens: AllowedNavScreen[]): Array<{ label: string; items: NavItem[] }> {
  const byModule = new Map<string, { label: string; items: NavItem[] }>();
  for (const s of screens) {
    if (!IMPLEMENTED_ROUTES.has(s.route)) continue;
    const existing = byModule.get(s.moduleCode) ?? { label: s.moduleName, items: [] };
    existing.items.push({
      label: s.name,
      to: s.route,
      icon: MODULE_ICONS[s.moduleCode] ?? LayoutDashboard,
      moduleCode: s.moduleCode,
    });
    byModule.set(s.moduleCode, existing);
  }
  return Array.from(byModule.values());
}

function SidebarBody({ collapsed }: { collapsed: boolean }) {
  const auth = useAuthorization();

  const grouped = groupScreens(auth.screens);
  const hasSyncScreen = grouped.some((g) => g.items.some((i) => i.to === "/sync"));
  const sections = [
    {
      label: "Overview",
      items: [
        { label: "Dashboard", to: "/", icon: LayoutDashboard },
        ...(!hasSyncScreen ? [{ label: "Sync Center", to: "/sync", icon: RefreshCw }] : []),
      ],
    },
    ...grouped,
  ];

  return (
    <div className="flex h-full flex-col">
      <div
        className={cn("flex items-center gap-2 px-3 pt-4 pb-2", collapsed && "justify-center px-0")}
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <Dumbbell className="size-5" aria-hidden="true" />
        </span>
        {!collapsed ? (
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">{APP_NAME}</span>
            <span className="block text-xs text-muted-foreground">Gym operations</span>
          </span>
        ) : null}
      </div>

      <Separator className="mx-3 my-2 w-auto" />

      <div className="flex-1 overflow-y-auto px-3">
        <nav aria-label="Primary" className="space-y-4 pb-4">
          {sections.map((section) => (
            <div key={section.label}>
              {!collapsed ? (
                <p className="px-2 pb-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  {section.label}
                </p>
              ) : (
                <Separator className="mx-2 mb-2 w-auto" />
              )}
              <ul className="space-y-0.5">
                {section.items.map((item) => (
                  <li key={item.to}>
                    <NavLink item={item} collapsed={collapsed} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>

      <div className="space-y-2 px-3 pb-3">
        <div className="flex items-center gap-1">
          {!collapsed ? (
            <Button
              variant="ghost"
              size="icon-sm"
              className="ms-auto hidden shrink-0 lg:inline-flex"
              onClick={() => setSidebarCollapsed(true)}
              aria-label="Collapse sidebar"
            >
              <PanelLeftClose className="size-4" />
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon-sm"
              className="mx-auto hidden shrink-0 lg:inline-flex"
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Expand sidebar"
            >
              <PanelLeftOpen className="size-4" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Permission-aware application sidebar: menus render strictly from the
 * authenticated user's effective screen permissions (`getMyNavigationFn`).
 */
export function AppSidebar() {
  const { sidebarCollapsed, mobileSidebarOpen } = useUiState();
  const { dir } = useI18n();

  return (
    <>
      <aside
        className={cn(
          "sticky top-0 hidden h-svh shrink-0 border-e bg-sidebar text-sidebar-foreground transition-[width] duration-200 lg:block",
          sidebarCollapsed ? "w-16" : "w-64",
        )}
      >
        <SidebarBody collapsed={sidebarCollapsed} />
      </aside>

      <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
        <SheetContent
          side={dir === "rtl" ? "right" : "left"}
          className="w-72 bg-sidebar p-0 text-sidebar-foreground"
        >
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SheetDescription className="sr-only">Main navigation for {APP_NAME}</SheetDescription>
          <SidebarBody collapsed={false} />
        </SheetContent>
      </Sheet>
    </>
  );
}
