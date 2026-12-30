import { Download, RefreshCw, Share, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import {
  applyServiceWorkerUpdate,
  dismissInstallPrompt,
  triggerInstallPrompt,
  usePwaState,
} from "@/stores/pwa-store";
import { useSyncState } from "@/stores/sync-store";

/**
 * Safe application update banner.
 * Explicitly displays pending offline operation count and guarantees that
 * IndexedDB records are preserved across the Service Worker update.
 */
export function PwaUpdateBanner() {
  const { updateAvailable, updating } = usePwaState();
  const pendingCount = useSyncState((s) => s.pendingCount);
  const { t } = useI18n();

  if (!updateAvailable) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-primary/30 bg-primary/5 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-xs md:px-6 print:hidden"
    >
      <div className="flex min-w-0 items-center gap-2">
        <RefreshCw className="text-primary size-4 shrink-0" aria-hidden="true" />
        <span className="font-medium">{t("pwa.updateAvailable")}</span>
        {pendingCount > 0 ? (
          <span className="text-muted-foreground">
            {t("pwa.updatePendingPreserved")} ({pendingCount})
          </span>
        ) : null}
      </div>
      <Button
        size="sm"
        className="h-7 text-xs"
        disabled={updating}
        onClick={() => applyServiceWorkerUpdate()}
      >
        {updating ? t("pwa.updating") : t("pwa.updateNow")}
      </Button>
    </div>
  );
}

/**
 * Respectful PWA install prompt (Android/Desktop `beforeinstallprompt` + iOS Safari guidance).
 * Honors dismissal cooldown persisted in localStorage so users aren't nagged repeatedly.
 */
export function PwaInstallPrompt() {
  const { isStandalone, isIosDevice, installPromptAvailable, installDismissed } = usePwaState();
  const { t } = useI18n();

  if (isStandalone || installDismissed) return null;
  if (!installPromptAvailable && !isIosDevice) return null;

  return (
    <div
      role="region"
      aria-label={t("pwa.installTitle")}
      className="bg-muted/60 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-xs md:px-6 print:hidden"
    >
      <div className="flex min-w-0 items-center gap-2">
        {installPromptAvailable ? (
          <>
            <Download className="text-primary size-4 shrink-0" aria-hidden="true" />
            <span>{t("pwa.installDescription")}</span>
          </>
        ) : (
          <>
            <Share className="text-primary size-4 shrink-0" aria-hidden="true" />
            <span>{t("pwa.iosInstallHint")}</span>
          </>
        )}
      </div>
      <div className="flex items-center gap-1.5">
        {installPromptAvailable ? (
          <Button
            size="sm"
            variant="default"
            className="h-7 text-xs"
            onClick={() => void triggerInstallPrompt()}
          >
            {t("pwa.installButton")}
          </Button>
        ) : null}
        <Button
          size="icon"
          variant="ghost"
          className="size-7"
          aria-label={t("pwa.dismiss")}
          onClick={() => dismissInstallPrompt()}
        >
          <X className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}
