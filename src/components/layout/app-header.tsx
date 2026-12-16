import { Link } from "@tanstack/react-router";
import { Bell, LogOut, Menu, Search, Settings } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { useClientSession } from "@/features/auth/hooks";
import { setMobileSidebarOpen } from "@/stores/ui-store";

function initials(name: string): string {
  return name
    .split(" ")
    .map((part) => part.charAt(0))
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/** Top application bar: mobile nav trigger, breadcrumbs, search stub, theme, user menu. */
export function AppHeader() {
  const session = useClientSession();
  const displayName = session.user?.fullName ?? "Guest";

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

      <div className="ml-auto flex items-center gap-1.5">
        <Button
          variant="outline"
          className="hidden h-9 w-56 justify-start gap-2 font-normal text-muted-foreground md:inline-flex lg:w-72"
          onClick={() =>
            toast.info("Global search is planned", {
              description: "A command palette arrives with the search phase.",
            })
          }
        >
          <Search className="size-4" aria-hidden="true" />
          <span className="flex-1 text-left">Search members, invoices…</span>
          <kbd className="pointer-events-none hidden h-5 items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[10px] font-medium select-none lg:inline-flex">
            ⌘K
          </kbd>
        </Button>

        {session.isDevMode ? (
          <Badge variant="secondary" className="hidden sm:inline-flex">
            DEV MODE
          </Badge>
        ) : null}

        <Button
          variant="ghost"
          size="icon"
          aria-label="Notifications"
          onClick={() =>
            toast.info("No new notifications", {
              description: "Notifications arrive with the realtime phase.",
            })
          }
        >
          <Bell className="size-5" />
        </Button>

        <ThemeToggle />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="gap-2 px-2" aria-label="Account menu">
              <Avatar className="size-8">
                <AvatarFallback>{initials(displayName)}</AvatarFallback>
              </Avatar>
              <span className="hidden max-w-32 truncate text-sm font-medium md:inline">
                {displayName}
              </span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>
              <span className="block">{displayName}</span>
              <span className="block text-xs font-normal text-muted-foreground">
                {session.user?.email ?? "No signed-in user"}
              </span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link to="/settings">
                <Settings className="size-4" aria-hidden="true" />
                Settings
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem disabled title="Authentication is deferred to a later phase">
              <LogOut className="size-4" aria-hidden="true" />
              Sign out (auth phase)
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
