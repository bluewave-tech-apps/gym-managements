import { Bell, Menu, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { LocaleToggle } from "@/components/layout/locale-toggle";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { UserMenu } from "@/components/layout/user-menu";
import { setMobileSidebarOpen } from "@/stores/ui-store";

/** Top application bar: mobile nav trigger, breadcrumbs, search stub, theme toggle. */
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

        <Button
          variant="ghost"
          size="icon"
          aria-label="Notifications"
          onClick={() =>
            toast.info("No new notifications", {
              description: "Notifications will appear here.",
            })
          }
        >
          <Bell className="size-5" />
        </Button>

        <LocaleToggle />
        <ThemeToggle />
        <UserMenu />
      </div>
    </header>
  );
}
