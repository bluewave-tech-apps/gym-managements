import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  KeyRound,
  Languages,
  LogOut,
  Monitor,
  Moon,
  ShieldCheck,
  Sun,
  UserCircle2,
} from "lucide-react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { sessionQueryOptions } from "@/features/auth/queries";
import { useI18n } from "@/lib/i18n";
import { clearUserCachesOnLogout } from "@/lib/offline/db";
import { syncEngine } from "@/lib/offline/sync-engine";
import { logoutFn } from "@/server/functions/auth";
import { useOrganizationStore } from "@/stores/organization-store";
import { useSyncState } from "@/stores/sync-store";

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export function UserMenu() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { locale, setLocale, t } = useI18n();
  const { setTheme } = useTheme();
  const { data: session } = useQuery(sessionQueryOptions);
  const pendingCount = useSyncState((s) => s.pendingCount + s.failedCount);
  const [confirmLogoutOpen, setConfirmLogoutOpen] = React.useState(false);

  const performLogout = async (preservePendingOutbox: boolean) => {
    try {
      await clearUserCachesOnLogout({
        userId: session?.userId,
        preservePendingOutbox,
      });
    } catch {
      // Proceed with logout even if IndexedDB is restricted
    }
    try {
      if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: "CLEAR_CACHES" });
      }
    } catch {
      // Ignore SW messaging failures
    }
    syncEngine.stop();
    useOrganizationStore.getState().reset();
    queryClient.clear();
    setConfirmLogoutOpen(false);
    toast.success(t("userMenu.signedOut"));
    await navigate({ to: "/login" });
  };

  const logoutMutation = useMutation({
    mutationFn: () => logoutFn(),
    onSuccess: async () => {
      // Security: only preserve pending unsynced ops when explicitly confirmed by user
      await performLogout(false);
    },
    onError: async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await performLogout(pendingCount > 0);
        return;
      }
      toast.error(t("userMenu.signOutError"));
    },
  });

  const handleSignOutClick = () => {
    if (pendingCount > 0) {
      setConfirmLogoutOpen(true);
      return;
    }
    logoutMutation.mutate();
  };

  if (!session) {
    return (
      <Button
        variant="outline"
        size="sm"
        className="min-h-11 md:min-h-9"
        onClick={() => void navigate({ to: "/login" })}
      >
        {t("userMenu.signIn")}
      </Button>
    );
  }

  const activeOrg = session.memberships.find((m) => m.organizationId === session.activeOrganizationId);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className="min-h-11 gap-2 px-2 md:min-h-9"
            aria-label={t("a11y.accountMenu")}
          >
            <Avatar className="size-7">
              <AvatarFallback className="text-xs">
                {getInitials(session.fullName) || "U"}
              </AvatarFallback>
            </Avatar>
            <span className="hidden max-w-32 truncate text-sm font-medium sm:inline">
              {session.fullName}
            </span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel className="font-normal">
            <div className="flex flex-col space-y-1">
              <p className="text-sm font-medium leading-none">{session.fullName}</p>
              <p className="truncate text-xs text-muted-foreground">{session.email}</p>
              {activeOrg ? (
                <p className="truncate text-xs text-muted-foreground">{activeOrg.organizationName}</p>
              ) : null}
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void navigate({ to: "/account/change-password" })}>
            <KeyRound className="size-4" aria-hidden="true" />
            {t("userMenu.changePassword")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void navigate({ to: "/account/mfa/setup" })}>
            <ShieldCheck className="size-4" aria-hidden="true" />
            {t("userMenu.mfaSecurity")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void navigate({ to: "/register-request/status" })}>
            <UserCircle2 className="size-4" aria-hidden="true" />
            {t("userMenu.registrationRequests")}
          </DropdownMenuItem>

          {/* Language & Theme controls surfaced inside menu on mobile (< sm) */}
          <DropdownMenuSeparator className="sm:hidden" />
          <DropdownMenuItem
            className="sm:hidden"
            onSelect={() => setLocale(locale === "en" ? "ar" : "en")}
          >
            <Languages className="size-4" aria-hidden="true" />
            <span className="flex-1">{t("userMenu.language")}</span>
            <span className="text-xs text-muted-foreground">{t("locale.switch")}</span>
          </DropdownMenuItem>
          <DropdownMenuItem className="sm:hidden" onSelect={() => setTheme("light")}>
            <Sun className="size-4" aria-hidden="true" />
            {t("userMenu.theme")}: {t("userMenu.themeLight")}
          </DropdownMenuItem>
          <DropdownMenuItem className="sm:hidden" onSelect={() => setTheme("dark")}>
            <Moon className="size-4" aria-hidden="true" />
            {t("userMenu.theme")}: {t("userMenu.themeDark")}
          </DropdownMenuItem>
          <DropdownMenuItem className="sm:hidden" onSelect={() => setTheme("system")}>
            <Monitor className="size-4" aria-hidden="true" />
            {t("userMenu.theme")}: {t("userMenu.themeSystem")}
          </DropdownMenuItem>

          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={handleSignOutClick}
            disabled={logoutMutation.isPending}
            className="text-destructive focus:text-destructive"
          >
            <LogOut className="size-4" aria-hidden="true" />
            {t("userMenu.signOut")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={confirmLogoutOpen} onOpenChange={setConfirmLogoutOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("userMenu.unsyncedTitle")} ({pendingCount})
            </DialogTitle>
            <DialogDescription>{t("userMenu.unsyncedDescription")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              variant="outline"
              onClick={() => {
                setConfirmLogoutOpen(false);
                void syncEngine.syncNow("pre_logout");
              }}
            >
              {t("userMenu.syncFirst")}
            </Button>
            <Button
              variant="destructive"
              disabled={logoutMutation.isPending}
              onClick={() => logoutMutation.mutate()}
            >
              {t("userMenu.signOutKeepPending")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
