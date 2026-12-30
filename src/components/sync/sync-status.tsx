import { Link } from "@tanstack/react-router";
import { AlertTriangle, CheckCircle2, CloudOff, Loader2, RefreshCw, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { syncEngine } from "@/lib/offline/sync-engine";
import { getAttentionCount, useSyncState } from "@/stores/sync-store";
import { cn } from "@/lib/utils";

/**
 * Compact header indicator showing real-time connectivity, pending queue count,
 * sync progress, and attention warnings. Navigates directly to `/sync`.
 */
export function SyncStatusIndicator() {
  const state = useSyncState();
  const { t } = useI18n();
  const attention = getAttentionCount(state);

  const variant = state.sessionExpired
    ? "danger"
    : state.connectivity !== "online"
      ? "offline"
      : state.isSyncing
        ? "syncing"
        : attention > 0
          ? "warning"
          : state.pendingCount > 0
            ? "pending"
            : "online";

  const label =
    variant === "danger"
      ? t("sync.status.sessionExpired")
      : variant === "offline"
        ? t("sync.badge.offline")
        : variant === "syncing"
          ? t("sync.badge.syncing")
          : variant === "warning"
            ? `${attention} ${attention === 1 ? t("sync.badge.alert") : t("sync.badge.alerts")}`
            : variant === "pending"
              ? `${state.pendingCount} ${t("sync.badge.pending")}`
              : t("sync.badge.online");

  const badgeClass = cn(
    "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors whitespace-nowrap sm:min-h-8 sm:min-w-0",
    variant === "online" && "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
    variant === "offline" && "border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200",
    variant === "syncing" && "border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-300",
    variant === "pending" && "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200",
    variant === "warning" && "border-orange-500/40 bg-orange-500/10 text-orange-800 dark:text-orange-200",
    variant === "danger" && "border-destructive/40 bg-destructive/10 text-destructive",
  );

  return (
    <Link to="/sync" className={badgeClass} aria-label={`${t("sync.badge.ariaPrefix")}: ${label}`}>
      {variant === "offline" ? (
        <CloudOff className="size-3.5 shrink-0" aria-hidden="true" />
      ) : variant === "syncing" ? (
        <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
      ) : variant === "danger" ? (
        <ShieldAlert className="size-3.5 shrink-0" aria-hidden="true" />
      ) : variant === "warning" ? (
        <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
      ) : variant === "pending" ? (
        <RefreshCw className="size-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
      )}
      <span className="hidden sm:inline">{label}</span>
      {state.pendingCount > 0 || attention > 0 ? (
        <span className="inline-flex min-w-4 items-center justify-center rounded-full bg-current/15 px-1 text-[10px] font-semibold tabular-nums sm:hidden">
          {state.pendingCount + attention}
        </span>
      ) : null}
    </Link>
  );
}

/**
 * Full-width contextual banner rendered only when user action or awareness is needed
 * (offline, server unreachable, session expired, or unresolved conflicts/reviews).
 */
export function SyncStatusBanner() {
  const state = useSyncState();
  const { t } = useI18n();
  const attention = getAttentionCount(state);

  const showBanner =
    state.sessionExpired ||
    state.connectivity !== "online" ||
    attention > 0;

  if (!showBanner) return null;

  const isDanger = state.sessionExpired;
  const isOffline = state.connectivity !== "online";

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-xs md:px-6 print:hidden",
        isDanger
          ? "border-destructive/30 bg-destructive/10 text-destructive"
          : isOffline
            ? "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200"
            : "border-orange-500/30 bg-orange-500/10 text-orange-900 dark:text-orange-200",
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        {isDanger ? (
          <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
        ) : isOffline ? (
          <CloudOff className="size-4 shrink-0" aria-hidden="true" />
        ) : (
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
        )}
        <span className="font-medium">
          {isDanger
            ? t("sync.status.sessionExpired")
            : state.connectivity === "offline"
              ? t("sync.status.offline")
              : state.connectivity === "server_unreachable"
                ? t("sync.status.unreachable")
                : `${t("sync.status.attention")} (${attention})`}
        </span>
        {state.pendingCount > 0 ? (
          <span className="tabular-nums opacity-80">
            · {state.pendingCount} {t("sync.badge.pending")}
          </span>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {isDanger ? (
          <Button asChild size="sm" variant="destructive" className="min-h-9 text-xs sm:min-h-7">
            <Link to="/login">{t("userMenu.signIn")}</Link>
          </Button>
        ) : (
          <>
            {state.connectivity === "online" ? (
              <Button
                size="sm"
                variant="outline"
                className="min-h-9 text-xs sm:min-h-7"
                disabled={state.isSyncing}
                onClick={() => void syncEngine.syncNow("banner_manual")}
              >
                {state.isSyncing ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                )}
                {t("sync.action.syncNow")}
              </Button>
            ) : null}
            <Button asChild size="sm" variant="ghost" className="min-h-9 text-xs sm:min-h-7">
              <Link to="/sync">{t("sync.badge.openCenter")}</Link>
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
