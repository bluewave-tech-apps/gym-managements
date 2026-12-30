import { useQuery } from "@tanstack/react-query";
import { Bell, Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { LocaleToggle } from "@/components/layout/locale-toggle";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { UserMenu } from "@/components/layout/user-menu";
import { SyncStatusIndicator } from "@/components/sync/sync-status";
import { useI18n } from "@/lib/i18n";
import { setMobileSidebarOpen } from "@/stores/ui-store";
import { listNotificationsFn } from "@/server/functions/notifications";

function NotificationBell() {
  const { t } = useI18n();
  const q = useQuery({
    queryKey: ["header", "notifications"],
    queryFn: () => listNotificationsFn({ data: { page: 1, pageSize: 10 } }),
    retry: false,
    staleTime: 60_000,
  });

  const items = q.data?.items ?? [];

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("header.notifications")}
          className="relative size-11 md:size-9"
        >
          <Bell className="size-5 md:size-4.5" aria-hidden="true" />
          {items.length > 0 ? (
            <span
              aria-hidden="true"
              className="bg-brand absolute end-2.5 top-2.5 size-2 rounded-full md:end-1.5 md:top-1.5"
            />
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(20rem,calc(100vw-2rem))] p-0">
        <div className="flex items-center justify-between border-b px-3 py-2.5 text-sm font-medium">
          <span>
            {t("header.notificationsCount")} ({q.data?.totalItems ?? 0})
          </span>
        </div>
        <div className="max-h-72 divide-y overflow-auto">
          {q.isPending ? (
            <div className="space-y-2 p-3" aria-label={t("header.notificationsLoading")}>
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          ) : q.isError ? (
            <div className="space-y-2 p-4 text-center text-xs text-muted-foreground">
              <p>{t("header.notificationsUnavailable")}</p>
              <Button variant="outline" size="sm" onClick={() => void q.refetch()}>
                {t("error.retry")}
              </Button>
            </div>
          ) : items.length === 0 ? (
            <div className="p-4 text-center text-xs text-muted-foreground">
              {t("header.notificationsEmpty")}
            </div>
          ) : (
            items.map((n) => (
              <div key={n.id} className="space-y-0.5 px-3 py-2.5 text-xs">
                <div className="font-medium text-foreground">
                  {n.definitionCode.replace(/[._]/g, " ")}
                </div>
                <div className="tabular-nums text-muted-foreground">
                  {n.createdAt.slice(0, 16).replace("T", " ")} · {n.status}
                </div>
              </div>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Top application bar: mobile nav trigger, breadcrumbs, sync indicator, notifications, toggles (sm+), and user menu. */
export function AppHeader() {
  const { t } = useI18n();

  return (
    <header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/75 sm:px-4 md:px-6 print:hidden">
      <Button
        variant="ghost"
        size="icon"
        className="size-11 shrink-0 lg:hidden"
        onClick={() => setMobileSidebarOpen(true)}
        aria-label={t("a11y.openNavigation")}
      >
        <Menu className="size-5" aria-hidden="true" />
      </Button>

      <div className="min-w-0 flex-1 overflow-hidden">
        <Breadcrumbs />
      </div>

      <div className="ms-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
        <SyncStatusIndicator />
        <NotificationBell />
        <div className="hidden items-center gap-1 sm:flex">
          <LocaleToggle />
          <ThemeToggle />
        </div>
        <UserMenu />
      </div>
    </header>
  );
}
