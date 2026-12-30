import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";

const STORAGE_KEY = "gym.scanner-prefs.v1";

export interface ScannerPrefsState {
  /** Last manually selected camera device ID. */
  preferredCameraId: string | null;
  /** Explicit mirror override: `null` uses auto-detection from camera label/device type. */
  mirrorOverride: boolean | null;
  /** Whether scan outcome audio chimes are enabled. */
  soundEnabled: boolean;
}

export interface ScannerPrefsActions {
  setPreferredCameraId: (cameraId: string | null) => void;
  setMirrorOverride: (mirrored: boolean | null) => void;
  setSoundEnabled: (enabled: boolean) => void;
  reset: () => void;
}

export type ScannerPrefsStore = ScannerPrefsState & ScannerPrefsActions;

const INITIAL_STATE: ScannerPrefsState = {
  preferredCameraId: null,
  mirrorOverride: null,
  soundEnabled: true,
};

const safeStorage: StateStorage = {
  getItem: (name) => {
    if (typeof window === "undefined") return null;
    try {
      return window.localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(name, value);
    } catch {
      // Ignore quota / privacy mode storage errors
    }
  },
  removeItem: (name) => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.removeItem(name);
    } catch {
      // Ignore privacy mode storage errors
    }
  },
};

/**
 * Infer whether the camera preview should be horizontally mirrored ("reflected")
 * by default. Rear/environment cameras stay un-mirrored; front webcams mirror
 * so aligning a QR code on the main screen feels natural.
 */
export function inferDefaultMirror(
  cameraLabel: string | undefined,
  isCoarsePointer: boolean,
): boolean {
  if (cameraLabel) {
    if (/\b(back|rear|environment|world|main camera)\b/i.test(cameraLabel)) {
      return false;
    }
    if (/\b(front|user|facetime|integrated|webcam|hd camera)\b/i.test(cameraLabel)) {
      return true;
    }
  }
  return !isCoarsePointer;
}

/**
 * Detect whether the primary pointing device is coarse (touch phone/tablet).
 */
export function detectCoarsePointer(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(pointer: coarse)").matches;
}

/**
 * Persisted Zustand store for front-desk camera QR scanner preferences.
 */
export const useScannerPrefsStore = create<ScannerPrefsStore>()(
  persist(
    (set) => ({
      ...INITIAL_STATE,
      setPreferredCameraId: (preferredCameraId) => set({ preferredCameraId }),
      setMirrorOverride: (mirrorOverride) => set({ mirrorOverride }),
      setSoundEnabled: (soundEnabled) => set({ soundEnabled }),
      reset: () => set(INITIAL_STATE),
    }),
    {
      name: STORAGE_KEY,
      storage: createJSONStorage(() => safeStorage),
      partialize: (state) => ({
        preferredCameraId: state.preferredCameraId,
        mirrorOverride: state.mirrorOverride,
        soundEnabled: state.soundEnabled,
      }),
    },
  ),
);
