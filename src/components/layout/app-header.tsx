import { useQuery } from "@tanstack/react-query";
import { Bell, Menu, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { LocaleToggle } from "@/components/layout/locale-toggle";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { UserMenu } from "@/components/layout/user-menu";
import { SyncStatusIndicator } from "@/components/sync/sync-status";
import { setMobileSidebarOpen } from "@/stores/ui-store";
import { listNotificationsFn } from "@/server/functions/notifications";

function NotificationBell() {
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
        <Button variant="ghost" size="icon" aria-label="Notifications" className="relative">
          <Bell className="size-5" />
          {items.length > 0 ? (
            <span className="bg-primary absolute end-1.5 top-1.5 size-2 rounded-full" />
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="border-b px-3 py-2 text-sm font-medium">
          Notifications ({q.data?.totalItems ?? 0})
        </div>
        <div className="max-h-72 divide-y overflow-auto">
          {items.length === 0 ? (
            <div className="text-muted-foreground p-4 text-center text-xs">
              {q.isError ? "Notifications unavailable for current role." : "No new notifications."}
            </div>
          ) : (
            items.map((n) => (
              <div key={n.id} className="space-y-0.5 px-3 py-2 text-xs">
                <div className="font-medium">{n.definitionCode.replace(/[._]/g, " ")}</div>
                <div className="text-muted-foreground">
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

/** Top application bar: mobile nav trigger, breadcrumbs, search stub, live notification bell, theme toggle. */
export function AppHeader() {
  return (
    <header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/60 md:px-6">
      <Button
        variant="ghost"
        size="icon"
        className="lg:hidden"
        onClick={() => setMobileSidebarOpen(true)}
        aria-label="Open navigation"
      >
        <Menu className="size-5" />
      </Button>

      <div className="min-w-0 flex-1 lg:flex-none">
        <Breadcrumbs />
      </div>

      <div className="ms-auto flex items-center gap-1.5">
        <Button
          variant="outline"
          className="hidden h-9 w-56 justify-start gap-2 font-normal text-muted-foreground md:inline-flex lg:w-72"
          onClick={() =>
            toast.info("Global search is planned", {
              description: "Search arrives once your business data is wired up.",
            })
          }
        >
          <Search className="size-4" aria-hidden="true" />
          <span className="flex-1 text-start">Search…</span>
          <kbd className="pointer-events-none hidden h-5 items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[10px] font-medium select-none lg:inline-flex">
            ⌘K
          </kbd>
        </Button>

        <SyncStatusIndicator />
        <NotificationBell />
        <LocaleToggle />
        <ThemeToggle />
        <UserMenu />
      </div>
    </header>
  );
}
