import { Store, useStore } from "@tanstack/react-store";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt: () => Promise<void>;
}

export interface PwaState {
  isStandalone: boolean;
  isIosDevice: boolean;
  installPromptAvailable: boolean;
  installDismissed: boolean;
  updateAvailable: boolean;
  swRegistrationReady: boolean;
  updating: boolean;
}

const INSTALL_DISMISSED_KEY = "gym_pwa_install_dismissed_until";
const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

function readInstallDismissed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.localStorage.getItem(INSTALL_DISMISSED_KEY);
    if (!raw) return false;
    const until = Number(raw);
    return Number.isFinite(until) && until > Date.now();
  } catch {
    return false;
  }
}

export const pwaStore = new Store<PwaState>({
  isStandalone: false,
  isIosDevice: false,
  installPromptAvailable: false,
  installDismissed: false,
  updateAvailable: false,
  swRegistrationReady: false,
  updating: false,
});

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let waitingWorker: ServiceWorker | null = null;

export function usePwaState<TSelected = PwaState>(selector?: (state: PwaState) => TSelected): TSelected {
  return useStore(pwaStore, (state) =>
    selector ? selector(state) : (state as unknown as TSelected),
  );
}

export function initPwaClientEnvironment(): void {
  if (typeof window === "undefined") return;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const isStandalone =
    window.matchMedia?.("(display-mode: standalone)").matches === true || nav.standalone === true;
  const ua = nav.userAgent || "";
  const isIosDevice = /iPad|iPhone|iPod/.test(ua) && !("MSStream" in window);

  pwaStore.setState((s) => ({
    ...s,
    isStandalone,
    isIosDevice,
    installDismissed: readInstallDismissed(),
  }));
}

export function setDeferredInstallPrompt(event: BeforeInstallPromptEvent | null): void {
  deferredPrompt = event;
  pwaStore.setState((s) => ({
    ...s,
    installPromptAvailable: Boolean(event),
  }));
}

export function dismissInstallPrompt(): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(INSTALL_DISMISSED_KEY, String(Date.now() + DISMISS_COOLDOWN_MS));
    } catch {
      // Ignore storage errors
    }
  }
  pwaStore.setState((s) => ({ ...s, installDismissed: true }));
}

export async function triggerInstallPrompt(): Promise<"accepted" | "dismissed" | "unavailable"> {
  if (!deferredPrompt) return "unavailable";
  await deferredPrompt.prompt();
  const choice = await deferredPrompt.userChoice;
  deferredPrompt = null;
  pwaStore.setState((s) => ({
    ...s,
    installPromptAvailable: false,
    isStandalone: choice.outcome === "accepted" ? true : s.isStandalone,
  }));
  if (choice.outcome === "dismissed") {
    dismissInstallPrompt();
  }
  return choice.outcome;
}

export function setWaitingServiceWorker(worker: ServiceWorker | null): void {
  waitingWorker = worker;
  pwaStore.setState((s) => ({
    ...s,
    updateAvailable: Boolean(worker),
  }));
}

export function applyServiceWorkerUpdate(): void {
  if (!waitingWorker) return;
  pwaStore.setState((s) => ({ ...s, updating: true }));
  waitingWorker.postMessage({ type: "SKIP_WAITING" });
}
