import {
  initPwaClientEnvironment,
  pwaStore,
  setDeferredInstallPrompt,
  setWaitingServiceWorker,
  type BeforeInstallPromptEvent,
} from "@/stores/pwa-store";

type SyncTriggerCallback = () => void;

let registered = false;
let refreshing = false;

/**
 * Registers the production Service Worker and wires safe lifecycle listeners:
 * - Detects new versions without forcing reload over unsynced outbox items.
 * - Forwards Background Sync `TRIGGER_SYNC_OUTBOX` messages to the active Sync Engine.
 * - Captures Android/Desktop `beforeinstallprompt` cleanly.
 */
export function registerServiceWorker(onSyncTrigger?: SyncTriggerCallback): () => void {
  if (typeof window === "undefined") return () => {};
  initPwaClientEnvironment();

  const onBeforeInstall = (event: Event) => {
    const { isStandalone, installDismissed } = pwaStore.state;
    if (isStandalone || installDismissed) return;
    event.preventDefault();
    setDeferredInstallPrompt(event as BeforeInstallPromptEvent);
  };

  const onAppInstalled = () => {
    setDeferredInstallPrompt(null);
    pwaStore.setState((s) => ({ ...s, isStandalone: true }));
  };

  const onSwMessage = (event: MessageEvent) => {
    const data = event.data as { type?: string } | undefined;
    if (data?.type === "TRIGGER_SYNC_OUTBOX") {
      onSyncTrigger?.();
    }
  };

  window.addEventListener("beforeinstallprompt", onBeforeInstall);
  window.addEventListener("appinstalled", onAppInstalled);

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", onSwMessage);
  }

  // Register SW in production builds (or when explicitly enabled via localStorage flag in dev).
  const allowInDev = (() => {
    try {
      return window.localStorage.getItem("gym_enable_dev_sw") === "1";
    } catch {
      return false;
    }
  })();

  if (
    !registered &&
    "serviceWorker" in navigator &&
    (import.meta.env.PROD || allowInDev)
  ) {
    registered = true;

    const onControllerChange = () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((registration) => {
        pwaStore.setState((s) => ({ ...s, swRegistrationReady: true }));

        if (registration.waiting) {
          setWaitingServiceWorker(registration.waiting);
        }

        registration.addEventListener("updatefound", () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) {
              setWaitingServiceWorker(installing);
            }
          });
        });

        // Periodically check for app updates while open (every 30 minutes)
        window.setInterval(() => {
          if (navigator.onLine) {
            void registration.update().catch(() => {});
          }
        }, 30 * 60 * 1000);
      })
      .catch((err) => {
        console.warn("[pwa] Service worker registration failed:", err);
      });
  }

  return () => {
    window.removeEventListener("beforeinstallprompt", onBeforeInstall);
    window.removeEventListener("appinstalled", onAppInstalled);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.removeEventListener("message", onSwMessage);
    }
  };
}

/**
 * Best-effort Background Sync registration (gracefully no-ops on iOS Safari and
 * browsers without SyncManager support; foreground fallback handles syncing).
 */
export async function requestBackgroundSync(tag = "gym-sync-outbox"): Promise<boolean> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return false;
  try {
    const registration = await navigator.serviceWorker.ready;
    const syncManager = (
      registration as ServiceWorkerRegistration & {
        sync?: { register: (t: string) => Promise<void> };
      }
    ).sync;
    if (!syncManager?.register) return false;
    await syncManager.register(tag);
    return true;
  } catch {
    return false;
  }
}
