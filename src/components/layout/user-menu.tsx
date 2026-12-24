import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { KeyRound, LogOut, ShieldCheck, UserCircle2 } from "lucide-react";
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
import { clearUserCachesOnLogout } from "@/lib/offline/db";
import { syncEngine } from "@/lib/offline/sync-engine";
import { logoutFn } from "@/server/functions/auth";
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
    queryClient.clear();
    setConfirmLogoutOpen(false);
    toast.success("Signed out");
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
      toast.error("Unable to sign out right now.");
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
      <Button variant="outline" size="sm" onClick={() => void navigate({ to: "/login" })}>
        Sign in
      </Button>
    );
  }

  const activeOrg = session.memberships.find((m) => m.organizationId === session.activeOrganizationId);

  return (
    <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-9 gap-2 px-2" aria-label="Account menu">
          <Avatar className="size-7">
            <AvatarFallback className="text-xs">{getInitials(session.fullName) || "U"}</AvatarFallback>
          </Avatar>
          <span className="hidden max-w-32 truncate text-sm font-medium sm:inline">
            {session.fullName}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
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
          Change password
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void navigate({ to: "/account/mfa/setup" })}>
          <ShieldCheck className="size-4" aria-hidden="true" />
          MFA security
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void navigate({ to: "/register-request/status" })}>
          <UserCircle2 className="size-4" aria-hidden="true" />
          Registration requests
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={handleSignOutClick}
          disabled={logoutMutation.isPending}
          className="text-destructive focus:text-destructive"
        >
          <LogOut className="size-4" aria-hidden="true" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>

    <Dialog open={confirmLogoutOpen} onOpenChange={setConfirmLogoutOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Unsynced offline operations</DialogTitle>
          <DialogDescription>
            You have {pendingCount} unsynced local operation{pendingCount === 1 ? "" : "s"} on this
            device. You can synchronize now, or sign out and keep them safely stored locally until
            you sign back in. Read-only cached records will be cleared immediately.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:justify-end">
          <Button
            variant="outline"
            onClick={() => {
              setConfirmLogoutOpen(false);
              void syncEngine.syncNow("pre_logout");
            }}
          >
            Sync now first
          </Button>
          <Button
            variant="destructive"
            disabled={logoutMutation.isPending}
            onClick={() => logoutMutation.mutate()}
          >
            Sign out &amp; keep pending ops
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>
  );
}
