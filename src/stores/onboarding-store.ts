import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";

const STORAGE_KEY = "gym.onboarding.v1";

/**
 * Per-user client onboarding state persisted in localStorage.
 * Keyed by `userId` so staff sharing a front-desk workstation have
 * independent tour progress and dismissal preferences.
 */
export interface OnboardingState {
  completedByUser: Record<string, string[]>;
  dismissedByUser: Record<string, string[]>;
  neverAutoShowByUser: Record<string, boolean>;
}

export interface OnboardingActions {
  markTourCompleted: (userId: string, tourId: string) => void;
  markTourDismissed: (userId: string, tourId: string) => void;
  setNeverAutoShow: (userId: string, value: boolean) => void;
  resetTour: (userId: string, tourId: string) => void;
  resetTours: (userId: string, tourIds: string[]) => void;
  resetUser: (userId: string) => void;
}

export type OnboardingStore = OnboardingState & OnboardingActions;

const INITIAL_STATE: OnboardingState = {
  completedByUser: {},
  dismissedByUser: {},
  neverAutoShowByUser: {},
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
      // Ignore quota / privacy mode errors
    }
  },
  removeItem: (name) => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.removeItem(name);
    } catch {
      // Ignore privacy mode errors
    }
  },
};

function addUnique(list: string[] | undefined, value: string): string[] {
  const base = list ?? [];
  return base.includes(value) ? base : [...base, value];
}

export function shouldAutoStartTour(
  state: OnboardingState,
  userId: string,
  tourId: string,
): boolean {
  if (!userId) return false;
  if (state.neverAutoShowByUser[userId]) return false;
  if (state.completedByUser[userId]?.includes(tourId)) return false;
  if (state.dismissedByUser[userId]?.includes(tourId)) return false;
  return true;
}

export const useOnboardingStore = create<OnboardingStore>()(
  persist(
    (set) => ({
      ...INITIAL_STATE,
      markTourCompleted: (userId, tourId) =>
        set((state) => ({
          completedByUser: {
            ...state.completedByUser,
            [userId]: addUnique(state.completedByUser[userId], tourId),
          },
        })),
      markTourDismissed: (userId, tourId) =>
        set((state) => ({
          dismissedByUser: {
            ...state.dismissedByUser,
            [userId]: addUnique(state.dismissedByUser[userId], tourId),
          },
        })),
      setNeverAutoShow: (userId, value) =>
        set((state) => ({
          neverAutoShowByUser: {
            ...state.neverAutoShowByUser,
            [userId]: value,
          },
        })),
      resetTour: (userId, tourId) =>
        set((state) => ({
          completedByUser: {
            ...state.completedByUser,
            [userId]: (state.completedByUser[userId] ?? []).filter((id) => id !== tourId),
          },
          dismissedByUser: {
            ...state.dismissedByUser,
            [userId]: (state.dismissedByUser[userId] ?? []).filter((id) => id !== tourId),
          },
        })),
      resetTours: (userId, tourIds) => {
        const removeSet = new Set(tourIds);
        set((state) => ({
          completedByUser: {
            ...state.completedByUser,
            [userId]: (state.completedByUser[userId] ?? []).filter((id) => !removeSet.has(id)),
          },
          dismissedByUser: {
            ...state.dismissedByUser,
            [userId]: (state.dismissedByUser[userId] ?? []).filter((id) => !removeSet.has(id)),
          },
          neverAutoShowByUser: {
            ...state.neverAutoShowByUser,
            [userId]: false,
          },
        }));
      },
      resetUser: (userId) =>
        set((state) => {
          const nextCompleted = { ...state.completedByUser };
          const nextDismissed = { ...state.dismissedByUser };
          const nextNever = { ...state.neverAutoShowByUser };
          delete nextCompleted[userId];
          delete nextDismissed[userId];
          delete nextNever[userId];
          return {
            completedByUser: nextCompleted,
            dismissedByUser: nextDismissed,
            neverAutoShowByUser: nextNever,
          };
        }),
    }),
    {
      name: STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => safeStorage),
      partialize: (state) => ({
        completedByUser: state.completedByUser,
        dismissedByUser: state.dismissedByUser,
        neverAutoShowByUser: state.neverAutoShowByUser,
      }),
    },
  ),
);
