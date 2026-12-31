import * as React from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { Calendar, Dumbbell, Home, LogOut, QrCode, User, WifiOff } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { APP_NAME } from "@/config/app";
import { LocaleToggle } from "@/components/layout/locale-toggle";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { logoutFn } from "@/server/functions/auth";
import { cn } from "@/lib/utils";

interface PortalShellProps {
  children: React.ReactNode;
  showStaffLink?: boolean;
}

export function PortalShell({ children, showStaffLink = false }: PortalShellProps) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [isOnline, setIsOnline] = React.useState(true);

  React.useEffect(() => {
    setIsOnline(navigator.onLine);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const navItems = [
    { to: "/portal", label: t("portal.nav.home"), icon: Home, exact: true },
    { to: "/portal/check-in", label: t("portal.nav.checkIn"), icon: QrCode, exact: false },
    { to: "/my-training", label: t("portal.nav.training"), icon: Dumbbell, exact: false },
    { to: "/portal#classes", label: t("portal.nav.classes"), icon: Calendar, exact: false },
    { to: "/portal#profile", label: t("portal.nav.more"), icon: User, exact: false },
  ] as const;

  const handleLogout = async () => {
    await logoutFn();
    await queryClient.clear();
    window.location.href = "/portal/login";
  };

  return (
    <div className="min-h-dvh bg-background text-foreground">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
          <Link to="/portal" className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-xl bg-brand text-brand-foreground shadow-sm">
              <Dumbbell className="size-4" aria-hidden="true" />
            </div>
            <div className="leading-tight">
              <p className="text-sm font-semibold tracking-tight">{APP_NAME}</p>
              <p className="text-[11px] text-muted-foreground">{t("portal.brand.subtitle")}</p>
            </div>
          </Link>

          <div className="flex items-center gap-1">
            {showStaffLink ? (
              <Button variant="ghost" size="sm" asChild className="hidden sm:inline-flex">
                <Link to="/">{t("portal.nav.openStaff")}</Link>
              </Button>
            ) : null}
            <LocaleToggle />
            <ThemeToggle />
            <Button
              variant="ghost"
              size="icon"
              onClick={handleLogout}
              aria-label="Sign out"
              className="size-9"
            >
              <LogOut className="size-4" />
            </Button>
          </div>
        </div>
        {!isOnline ? (
          <div className="border-t bg-amber-500/10 px-4 py-1.5 text-center text-xs font-medium text-amber-700 dark:text-amber-300">
            <span className="inline-flex items-center gap-1.5">
              <WifiOff className="size-3.5" aria-hidden="true" />
              {t("portal.offline.banner")}
            </span>
          </div>
        ) : null}
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-3xl px-4 pb-24 pt-5 sm:pb-12">{children}</main>

      {/* Sticky Mobile Bottom Navigation */}
      <nav
        aria-label="Member portal navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] sm:hidden"
      >
        <div className="mx-auto grid h-16 max-w-3xl grid-cols-5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = item.exact
              ? pathname === item.to
              : !item.to.includes("#") && pathname.startsWith(item.to);
            return (
              <Link
                key={item.label}
                to={item.to as "/portal"}
                className={cn(
                  "flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors",
                  active ? "text-brand" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span
                  className={cn(
                    "flex size-8 items-center justify-center rounded-full transition-colors",
                    active && "bg-brand/12",
                  )}
                >
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
