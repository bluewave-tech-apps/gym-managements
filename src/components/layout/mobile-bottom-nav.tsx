import { Link, useRouterState } from "@tanstack/react-router";
import { CalendarDays, LayoutDashboard, RefreshCw, ScanLine, Users } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { getAttentionCount, useSyncState } from "@/stores/sync-store";
import { cn } from "@/lib/utils";

/**
 * Compact sticky bottom navigation bar for smartphones (`< md`).
 * Respects iOS safe-area insets and provides 44px+ touch targets for the
 * top 5 gym-floor workflows; full route hierarchy stays in the Sheet drawer.
 */
export function MobileBottomNav() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const syncState = useSyncState();
  const { t } = useI18n();
  const badgeCount = syncState.pendingCount + getAttentionCount(syncState);

  const items = [
    { to: "/", label: t("mobileNav.home"), icon: LayoutDashboard, exact: true },
    { to: "/members", label: t("mobileNav.members"), icon: Users, exact: false },
    { to: "/access", label: t("mobileNav.scan"), icon: ScanLine, exact: false, emphasize: true },
    { to: "/scheduling", label: t("mobileNav.schedule"), icon: CalendarDays, exact: false },
    { to: "/sync", label: t("mobileNav.sync"), icon: RefreshCw, exact: false, badge: badgeCount },
  ];

  return (
    <nav
      aria-label="Mobile quick navigation"
      className="bg-background/95 supports-[backdrop-filter]:bg-background/85 fixed inset-x-0 bottom-0 z-40 border-t backdrop-blur md:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
    >
      <ul className="grid grid-cols-5">
        {items.map((item) => {
          const Icon = item.icon;
          const active = item.exact
            ? pathname === item.to
            : pathname === item.to || pathname.startsWith(`${item.to}/`);

          return (
            <li key={item.to}>
              <Link
                to={item.to as "/"}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium transition-colors",
                  active ? "text-primary" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span
                  className={cn(
                    "relative flex items-center justify-center rounded-full",
                    item.emphasize
                      ? active
                        ? "bg-primary text-primary-foreground size-9 shadow-sm"
                        : "bg-primary/10 text-primary size-9"
                      : "size-6",
                  )}
                >
                  <Icon className={item.emphasize ? "size-4.5" : "size-5"} aria-hidden="true" />
                  {typeof item.badge === "number" && item.badge > 0 ? (
                    <span className="bg-destructive text-destructive-foreground absolute -end-2 -top-1 inline-flex min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold">
                      {item.badge > 99 ? "99+" : item.badge}
                    </span>
                  ) : null}
                </span>
                <span className="truncate">{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
