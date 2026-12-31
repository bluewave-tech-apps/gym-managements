import * as React from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  ChevronDown,
  Dumbbell,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { APP_NAME, MODULE_ICONS, type NavItem } from "@/config/app";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  filterNavSections,
  resolveActiveNavRoute,
  type FilterableNavSection,
} from "@/components/layout/app-sidebar-utils";
import { useAuthorization } from "@/hooks/use-permission";
import type { AllowedNavScreen } from "@/server/functions/rbac";
import { setMobileSidebarOpen, setSidebarCollapsed, useUiState } from "@/stores/ui-store";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

function NavLink({
  item,
  collapsed,
  active,
}: {
  item: NavItem;
  collapsed: boolean;
  active: boolean;
}) {
  const { dir } = useI18n();
  const Icon = item.icon;

  const className = cn(
    "relative flex min-h-11 items-center gap-2.5 rounded-md border-s-2 border-transparent px-2.5 py-2 text-sm text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground lg:min-h-9 lg:py-1.5",
    active &&
      "border-brand bg-brand/8 font-medium text-brand hover:bg-brand/12 hover:text-brand",
    collapsed && "justify-center border-s-0 px-0",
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
  "/employees/new",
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
  "/access/branch-qr",
  "/access/self-check-in",
  "/access/self-check-in/logs",
  "/attendance",
  "/attendance/corrections",
  "/attendance/audit",
  "/portal",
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

function groupScreens(
  screens: AllowedNavScreen[],
  t: (key: string, fallback?: string) => string,
): FilterableNavSection<NavItem>[] {
  const byModule = new Map<string, FilterableNavSection<NavItem>>();
  for (const s of screens) {
    if (!IMPLEMENTED_ROUTES.has(s.route)) continue;
    const existing = byModule.get(s.moduleCode) ?? {
      key: s.moduleCode,
      label: t(`nav.module.${s.moduleCode}`, s.moduleName),
      items: [],
    };
    const fallbackLabel = t(`nav.route.${s.route}`, s.name);
    existing.items.push({
      label: t(`nav.screen.${s.code}`, fallbackLabel),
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
  const { t } = useI18n();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [filterQuery, setFilterQuery] = React.useState("");

  const sections = React.useMemo<FilterableNavSection<NavItem>[]>(() => {
    const grouped = groupScreens(auth.screens, t);
    const hasSyncScreen = grouped.some((g) => g.items.some((i) => i.to === "/sync"));
    return [
      {
        key: "overview",
        label: t("nav.overview"),
        items: [
          { label: t("nav.dashboard"), to: "/", icon: LayoutDashboard },
          ...(!hasSyncScreen
            ? [{ label: t("sidebar.syncCenter"), to: "/sync", icon: RefreshCw }]
            : []),
        ],
      },
      ...grouped,
    ];
  }, [auth.screens, t]);

  const allRoutes = React.useMemo(
    () => sections.flatMap((section) => section.items.map((item) => item.to)),
    [sections],
  );
  const activeRoute = React.useMemo(
    () => resolveActiveNavRoute(pathname, allRoutes),
    [pathname, allRoutes],
  );
  const activeSectionKey = React.useMemo(() => {
    if (!activeRoute) return "overview";
    return (
      sections.find((s) => s.items.some((item) => item.to === activeRoute))?.key ?? "overview"
    );
  }, [sections, activeRoute]);

  const [openKeys, setOpenKeys] = React.useState<Set<string>>(() => new Set(["overview"]));
  const [collapsedActiveKey, setCollapsedActiveKey] = React.useState<string | null>(null);

  const isSectionOpen = (key: string): boolean => {
    if (key === activeSectionKey) {
      return collapsedActiveKey !== key;
    }
    return openKeys.has(key);
  };

  const toggleSection = (key: string) => {
    if (key === activeSectionKey) {
      setCollapsedActiveKey((prev) => (prev === key ? null : key));
      return;
    }
    setOpenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const isFiltering = !collapsed && filterQuery.trim().length > 0;
  const visibleSections = React.useMemo(
    () => (collapsed ? sections : filterNavSections(sections, filterQuery)),
    [collapsed, sections, filterQuery],
  );

  return (
    <div className="flex h-full flex-col">
      <div
        className={cn("flex items-center gap-2.5 px-3 pt-4 pb-2", collapsed && "justify-center px-0")}
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <Dumbbell className="size-5" aria-hidden="true" />
        </span>
        {!collapsed ? (
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">{APP_NAME}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {t("app.subtitle")}
            </span>
          </span>
        ) : null}
      </div>

      {!collapsed ? (
        <div className="px-3 pt-2 pb-1">
          <div className="relative">
            <Search
              className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder={t("sidebar.filterPlaceholder")}
              aria-label={t("sidebar.filterPlaceholder")}
              className="h-9 bg-background ps-8 pe-8 text-xs lg:h-8"
            />
            {filterQuery ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute end-0.5 top-1/2 size-7 -translate-y-1/2"
                onClick={() => setFilterQuery("")}
                aria-label={t("sidebar.clearFilter")}
              >
                <X className="size-3.5" aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      <Separator className="mx-3 my-2 w-auto" />

      <div className="flex-1 overflow-y-auto px-3">
        <nav aria-label={t("a11y.primaryNav")} className="space-y-3 pb-4">
          {visibleSections.length === 0 ? (
            <EmptyState
              icon={Search}
              title={t("sidebar.filterEmpty")}
              description={t("sidebar.filterEmptyDescription")}
              className="py-6"
              action={
                <Button variant="outline" size="sm" onClick={() => setFilterQuery("")}>
                  {t("sidebar.clearFilter")}
                </Button>
              }
            />
          ) : (
            visibleSections.map((section) => {
              const isExpanded = collapsed || isFiltering || isSectionOpen(section.key);
              const listId = `sidebar-section-${section.key}`;

              return (
                <div key={section.key}>
                  {!collapsed ? (
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-controls={listId}
                      onClick={() => toggleSection(section.key)}
                      className="flex min-h-9 w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-start text-[11px] font-semibold tracking-wider text-muted-foreground uppercase transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-foreground lg:min-h-7"
                    >
                      <span className="truncate">{section.label}</span>
                      <ChevronDown
                        className={cn(
                          "size-3.5 shrink-0 transition-transform duration-150",
                          !isExpanded && "-rotate-90 rtl:rotate-90",
                        )}
                        aria-hidden="true"
                      />
                    </button>
                  ) : (
                    <Separator className="mx-2 mb-2 w-auto" />
                  )}

                  {isExpanded ? (
                    <ul id={listId} className="mt-0.5 space-y-0.5">
                      {section.items.map((item) => (
                        <li key={item.to}>
                          <NavLink
                            item={item}
                            collapsed={collapsed}
                            active={item.to === activeRoute}
                          />
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              );
            })
          )}
        </nav>
      </div>

      <div className="border-t border-sidebar-border px-3 py-2.5">
        <div className="flex items-center">
          {!collapsed ? (
            <Button
              variant="ghost"
              size="icon"
              className="ms-auto hidden size-9 shrink-0 lg:inline-flex"
              onClick={() => setSidebarCollapsed(true)}
              aria-label={t("sidebar.collapse")}
            >
              <PanelLeftClose className="size-4 rtl:rotate-180" aria-hidden="true" />
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              className="mx-auto hidden size-9 shrink-0 lg:inline-flex"
              onClick={() => setSidebarCollapsed(false)}
              aria-label={t("sidebar.expand")}
            >
              <PanelLeftOpen className="size-4 rtl:rotate-180" aria-hidden="true" />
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
  const { dir, t } = useI18n();

  return (
    <>
      <aside
        className={cn(
          "sticky top-0 hidden h-svh shrink-0 border-e border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 lg:block print:hidden",
          sidebarCollapsed ? "w-16" : "w-64",
        )}
      >
        <SidebarBody collapsed={sidebarCollapsed} />
      </aside>

      <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
        <SheetContent
          side={dir === "rtl" ? "right" : "left"}
          className="w-[min(19rem,88vw)] bg-sidebar p-0 text-sidebar-foreground"
        >
          <SheetTitle className="sr-only">{t("sidebar.sheetTitle")}</SheetTitle>
          <SheetDescription className="sr-only">
            {t("sidebar.sheetDescription")} — {APP_NAME}
          </SheetDescription>
          <SidebarBody collapsed={false} />
        </SheetContent>
      </Sheet>
    </>
  );
}
