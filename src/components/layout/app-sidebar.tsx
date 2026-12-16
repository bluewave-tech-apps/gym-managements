import { Link, useRouterState } from "@tanstack/react-router";
import {
  Building2,
  ChevronsUpDown,
  Dumbbell,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { APP_NAME, NAV_SECTIONS, type NavItem } from "@/config/app";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useClientSession, useHasPermission } from "@/features/auth/hooks";
import { setMobileSidebarOpen, setSidebarCollapsed, useUiState } from "@/stores/ui-store";
import { cn } from "@/lib/utils";

const MOCK_BRANCHES = ["Downtown", "Northgate", "Riverside"] as const;

function initials(name: string): string {
  return name
    .split(" ")
    .map((part) => part.charAt(0))
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/** Single nav entry. Disabled/placeholder and permission-hidden variants included. */
function NavLink({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const hasPermission = useHasPermission(item.permission ?? "");
  const Icon = item.icon;
  const enabled = item.enabled !== false;

  // UX-only filtering: the server still enforces permissions.
  if (item.permission && !hasPermission) return null;

  const active = enabled && pathname === item.to;
  const className = cn(
    "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors",
    active && "bg-sidebar-accent text-sidebar-accent-foreground font-medium",
    !enabled && "cursor-not-allowed opacity-50 hover:bg-transparent",
    collapsed && "justify-center px-0",
  );

  const inner = (
    <>
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      {!collapsed ? (
        <>
          <span className="flex-1 truncate">{item.label}</span>
          {item.badge ? (
            <Badge variant="secondary" className="text-[10px]">
              {item.badge}
            </Badge>
          ) : null}
          {!enabled ? (
            <Badge variant="outline" className="text-[10px]">
              Soon
            </Badge>
          ) : null}
        </>
      ) : null}
    </>
  );

  if (!enabled) {
    const content = (
      <span
        className={className}
        aria-disabled="true"
        title={`${item.label} arrives in a later phase`}
      >
        {inner}
      </span>
    );
    return collapsed ? (
      <Tooltip>
        <TooltipTrigger asChild>{content}</TooltipTrigger>
        <TooltipContent side="right">{item.label} (soon)</TooltipContent>
      </Tooltip>
    ) : (
      content
    );
  }

  const link = (
    <Link
      to={item.to as "/"}
      className={className}
      onClick={() => setMobileSidebarOpen(false)}
      aria-current={active ? "page" : undefined}
    >
      {inner}
    </Link>
  );

  return collapsed ? (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{item.label}</TooltipContent>
    </Tooltip>
  ) : (
    link
  );
}

function SidebarBody({ collapsed }: { collapsed: boolean }) {
  const session = useClientSession();
  const visibleSections = NAV_SECTIONS.map((section) => ({
    ...section,
    // Sections whose every item is permission-hidden collapse away entirely.
    items: section.items,
  })).filter((section) => section.items.length > 0);

  return (
    <div className="flex h-full flex-col">
      {/* Brand */}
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

      {/* Branch switcher (mock — real scoping arrives with the auth/database phases) */}
      <div className={cn("px-3 py-2", collapsed && "px-2")}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              className={cn("w-full justify-between", collapsed && "justify-center px-0")}
              aria-label="Switch branch (mock)"
            >
              <span className="flex items-center gap-2">
                <Building2 className="size-4 shrink-0" aria-hidden="true" />
                {!collapsed ? <span>Downtown</span> : null}
              </span>
              {!collapsed ? (
                <ChevronsUpDown className="size-4 text-muted-foreground" aria-hidden="true" />
              ) : null}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-48">
            {MOCK_BRANCHES.map((branch) => (
              <DropdownMenuItem
                key={branch}
                onClick={() =>
                  toast.info(`${branch} selected`, {
                    description: "Branch switching is a mock in the foundation phase.",
                  })
                }
              >
                {branch}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <Separator className="mx-3 my-2 w-auto" />

      {/* Navigation — plain scrollable div (Radix ScrollArea measures the
          scrollbar on the client, which breaks SSR hydration matching). */}
      <div className="flex-1 overflow-y-auto px-3">
        <nav aria-label="Primary" className="space-y-4 pb-4">
          {visibleSections.map((section) => (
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
                  <li key={item.label}>
                    <NavLink item={item} collapsed={collapsed} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>

      {/* Footer: collapse toggle (desktop) + user/dev-mode */}
      <div className="space-y-2 px-3 pb-3">
        {session.isDevMode ? (
          <div
            className={cn(
              "flex items-center gap-2 rounded-md border px-2 py-1.5 text-xs text-muted-foreground",
              collapsed && "justify-center px-0",
            )}
            title="Running with AUTH_DEV_MODE — no real authentication yet"
          >
            <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
            {!collapsed ? <span>Dev mode · auth deferred</span> : null}
          </div>
        ) : null}
        <div className="flex items-center gap-1">
          <div
            className={cn(
              "flex min-w-0 flex-1 items-center gap-2 px-1",
              collapsed && "justify-center",
            )}
          >
            <Avatar className="size-8 shrink-0">
              <AvatarFallback>{initials(session.user?.fullName ?? "Dev Admin")}</AvatarFallback>
            </Avatar>
            {!collapsed ? (
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">
                  {session.user?.fullName ?? "Guest"}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {session.user?.email ?? "dev mode"}
                </span>
              </span>
            ) : null}
          </div>
          {!collapsed ? (
            <Button
              variant="ghost"
              size="icon-sm"
              className="hidden shrink-0 lg:inline-flex"
              onClick={() => setSidebarCollapsed(true)}
              aria-label="Collapse sidebar"
            >
              <PanelLeftClose className="size-4" />
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon-sm"
              className="hidden shrink-0 lg:inline-flex"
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
 * Application sidebar: fixed icon rail / expanded panel on desktop,
 * slide-over Sheet on mobile. State lives in TanStack Store (`ui-store`).
 */
export function AppSidebar() {
  const { sidebarCollapsed, mobileSidebarOpen } = useUiState();

  return (
    <>
      <aside
        className={cn(
          "sticky top-0 hidden h-svh shrink-0 border-r bg-sidebar text-sidebar-foreground transition-[width] duration-200 lg:block",
          sidebarCollapsed ? "w-16" : "w-64",
        )}
      >
        <SidebarBody collapsed={sidebarCollapsed} />
      </aside>

      <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
        <SheetContent side="left" className="w-72 bg-sidebar p-0 text-sidebar-foreground">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SheetDescription className="sr-only">Main navigation for {APP_NAME}</SheetDescription>
          <SidebarBody collapsed={false} />
        </SheetContent>
      </Sheet>
    </>
  );
}
