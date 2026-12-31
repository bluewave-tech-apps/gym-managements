import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { Driver } from "driver.js";
import { createTourRunner } from "@/components/onboarding/tour-engine";
import type { TourDefinition } from "@/components/onboarding/tour-types";
import { sessionQueryOptions } from "@/features/auth/queries";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import type { MessageKey } from "@/lib/i18n/index";
import { shouldAutoStartTour, useOnboardingStore } from "@/stores/onboarding-store";

type SilentDriver = Driver & { destroySilently?: () => void };

export interface UseModuleTourOptions {
  definition: TourDefinition;
  /** Wait until page data/skeletons finish rendering before auto-starting. */
  ready?: boolean;
  /** Delay before auto-launching on first visit (ms). */
  autoStartDelayMs?: number;
}

export function useModuleTour({
  definition,
  ready = true,
  autoStartDelayMs = 500,
}: UseModuleTourOptions) {
  const { locale, dir, t } = useI18n();
  const navigate = useNavigate();
  const auth = useAuthorization();
  const sessionQ = useQuery(sessionQueryOptions);
  const userId = sessionQ.data?.userId ?? "anonymous";

  const markTourCompleted = useOnboardingStore((s) => s.markTourCompleted);
  const markTourDismissed = useOnboardingStore((s) => s.markTourDismissed);
  const setNeverAutoShow = useOnboardingStore((s) => s.setNeverAutoShow);
  const neverAutoShow = useOnboardingStore((s) => Boolean(s.neverAutoShowByUser[userId]));

  const driverRef = React.useRef<SilentDriver | null>(null);
  const activeIndexRef = React.useRef<number>(0);
  const isAutoLaunchRef = React.useRef<boolean>(false);
  const autoTriedRef = React.useRef<boolean>(false);
  const prevLocaleRef = React.useRef(locale);
  const [isRunning, setIsRunning] = React.useState(false);

  const stopSilently = React.useCallback(() => {
    const current = driverRef.current;
    driverRef.current = null;
    if (current) {
      if (current.destroySilently) current.destroySilently();
      else current.destroy();
    }
    setIsRunning(false);
  }, []);

  const canAccessFinishCta = React.useMemo(() => {
    if (!definition.finishCta?.permission) return Boolean(definition.finishCta);
    return auth.hasPermission(definition.finishCta.permission);
  }, [auth, definition.finishCta]);

  const startTour = React.useCallback(
    (options?: { startIndex?: number; autoLaunch?: boolean }) => {
      if (typeof window === "undefined") return;
      stopSilently();

      const autoLaunch = options?.autoLaunch ?? false;
      isAutoLaunchRef.current = autoLaunch;
      const startIndex = options?.startIndex ?? 0;
      activeIndexRef.current = startIndex;

      const runner = createTourRunner({
        definition,
        locale,
        dir,
        t: (key: MessageKey, params) => t(key, params),
        isAutoLaunch: autoLaunch,
        neverAutoShow: useOnboardingStore.getState().neverAutoShowByUser[userId] ?? false,
        onNeverAutoShowChange: (value) => setNeverAutoShow(userId, value),
        canAccessFinishCta,
        onNavigateCta: (to) => void navigate({ to }),
        startIndex,
        onStepChange: (index) => {
          activeIndexRef.current = index;
        },
        onComplete: () => {
          markTourCompleted(userId, definition.id);
        },
        onDismiss: () => {
          markTourDismissed(userId, definition.id);
        },
        onEnd: () => {
          driverRef.current = null;
          setIsRunning(false);
        },
      });

      if (runner) {
        driverRef.current = runner as SilentDriver;
        setIsRunning(true);
      }
    },
    [
      canAccessFinishCta,
      definition,
      dir,
      locale,
      markTourCompleted,
      markTourDismissed,
      navigate,
      setNeverAutoShow,
      stopSilently,
      t,
      userId,
    ],
  );

  // Auto-launch once per user when enabled and page content is ready
  React.useEffect(() => {
    if (!definition.autoStart || !ready || autoTriedRef.current) return;
    if (sessionQ.isLoading) return;

    const shouldStart = shouldAutoStartTour(useOnboardingStore.getState(), userId, definition.id);
    autoTriedRef.current = true;
    if (!shouldStart) return;

    const timer = window.setTimeout(() => {
      startTour({ startIndex: 0, autoLaunch: true });
    }, autoStartDelayMs);

    return () => window.clearTimeout(timer);
  }, [autoStartDelayMs, definition.autoStart, definition.id, ready, sessionQ.isLoading, startTour, userId]);

  // Smoothly restart on the same step if the user toggles locale mid-tour
  React.useEffect(() => {
    if (prevLocaleRef.current === locale) return;
    prevLocaleRef.current = locale;
    if (!driverRef.current) return;

    const resumeIndex = activeIndexRef.current;
    const wasAuto = isAutoLaunchRef.current;
    const timer = window.setTimeout(() => {
      startTour({ startIndex: resumeIndex, autoLaunch: wasAuto });
    }, 50);

    return () => window.clearTimeout(timer);
  }, [locale, startTour]);

  // Always clean up active overlay on unmount
  React.useEffect(() => {
    return () => {
      stopSilently();
    };
  }, [stopSilently]);

  return {
    startTour,
    stopTour: stopSilently,
    isRunning,
    userId,
    neverAutoShow,
  };
}
