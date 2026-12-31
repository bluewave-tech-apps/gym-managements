import * as React from "react";
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  FlipHorizontal2,
  Loader2,
  RefreshCw,
  Volume2,
  VolumeX,
  WifiOff,
  X,
  XCircle,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { playScanSound, type ScanSoundTone } from "@/features/access/lib/scan-sound";
import type { AccessDecisionResult } from "@/features/access/types";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  detectCoarsePointer,
  inferDefaultMirror,
  useScannerPrefsStore,
} from "@/stores/scanner-prefs-store";
import { useSyncState } from "@/stores/sync-store";

export interface CameraQrScannerProps {
  onScan: (decodedText: string) => void;
  disabled?: boolean;
  /** True while a scan validation request is currently in flight. */
  isValidating?: boolean;
  /** Latest scan validation result to display inside the modal banner. */
  lastDecision?: AccessDecisionResult | null;
  /** Called when the employee dismisses the in-modal result banner. */
  onClearDecision?: () => void;
  /** Optional handler to check in immediately when auto check-in is disabled. */
  onCheckInNow?: (attemptId: string) => void;
  /** Whether the active employee has permission to record check-ins. */
  canCheckIn?: boolean;
  /** True while the manual Check In Now mutation is in flight. */
  isCheckingIn?: boolean;
  /** Optional handler to check out immediately when member already has an open session. */
  onCheckOutNow?: (attendanceId: string) => void;
  /** Whether the active employee has permission to record check-outs. */
  canCheckOut?: boolean;
  /** True while the manual Check Out Now mutation is in flight. */
  isCheckingOut?: boolean;
  /** Optional localized denial reason resolver passed from the page. */
  resolveDenialText?: (decision: AccessDecisionResult) => string | null;
  /** Pre-submit delay in milliseconds after reading a QR before registering the action. */
  preSubmitDelayMs?: number;
  /** Global cooldown in milliseconds after a scan completes before accepting the next scan. */
  cooldownMs?: number;
}

type ScanPhase = "scanning" | "pending_submit" | "awaiting" | "cooldown";

const TICK_INTERVAL_MS = 100;
const CANCEL_SUPPRESS_MS = 2500;
const AWAITING_FALLBACK_MS = 1000;

interface CameraOption {
  id: string;
  label: string;
}

type CameraStatus = "idle" | "starting" | "live" | "error";

type CameraErrorState =
  | { kind: "unsupported" }
  | { kind: "permission_denied" }
  | { kind: "access_failed" }
  | { kind: "custom"; message: string };

interface Html5QrcodeLike {
  start: (
    cameraIdOrConfig: string | MediaTrackConstraints,
    configuration: {
      fps?: number;
      qrbox?: (viewfinderWidth: number, viewfinderHeight: number) => { width: number; height: number };
      disableFlip?: boolean;
    },
    qrCodeSuccessCallback: (decodedText: string) => void,
    qrCodeErrorCallback: () => void,
  ) => Promise<null>;
  stop: () => Promise<void>;
  clear: () => void;
  getRunningTrackSettings?: () => MediaTrackSettings;
}

function getDecisionTone(decision: AccessDecisionResult): ScanSoundTone {
  if (decision.result === "allowed") return "allowed";
  if (
    decision.decision === "ALREADY_CHECKED_IN" ||
    decision.denialReasonCode === "DUPLICATE_CHECKIN"
  ) {
    return "warning";
  }
  return "denied";
}

function pickInitialCamera(
  cameras: CameraOption[],
  preferredId: string | null,
  isCoarsePointer: boolean,
): { target: string | MediaTrackConstraints; id: string | null; label: string | undefined } {
  if (preferredId) {
    const match = cameras.find((c) => c.id === preferredId);
    if (match) return { target: match.id, id: match.id, label: match.label || undefined };
  }

  if (cameras.length > 0) {
    if (isCoarsePointer) {
      const rear = cameras.find((c) => /\b(back|rear|environment|world)\b/i.test(c.label));
      if (rear) return { target: rear.id, id: rear.id, label: rear.label || undefined };
    } else {
      const front = cameras.find((c) =>
        /\b(front|user|facetime|integrated|webcam|hd camera)\b/i.test(c.label),
      );
      if (front) return { target: front.id, id: front.id, label: front.label || undefined };
      const first = cameras[0]!;
      return { target: first.id, id: first.id, label: first.label || undefined };
    }
  }

  return {
    target: { facingMode: isCoarsePointer ? "environment" : "user" },
    id: null,
    label: undefined,
  };
}

function releaseContainerVideoTracks(containerId: string): void {
  if (typeof document === "undefined") return;
  const el = document.getElementById(containerId);
  if (!el) return;
  const videos = el.querySelectorAll("video");
  for (const video of videos) {
    const stream = video.srcObject;
    if (stream && typeof stream === "object" && "getTracks" in stream) {
      try {
        for (const track of (stream as MediaStream).getTracks()) {
          track.stop();
        }
      } catch {
        // Ignore media track cleanup errors
      }
    }
    video.srcObject = null;
  }
}

async function safelyStopInstance(
  instance: Html5QrcodeLike | null,
  containerId: string,
): Promise<void> {
  if (instance) {
    try {
      await instance.stop();
    } catch {
      // Ignore stop errors if scanner was never started or already stopped
    }
    try {
      instance.clear();
    } catch {
      // Ignore DOM clear errors
    }
  }
  releaseContainerVideoTracks(containerId);
}

/**
 * Modal camera QR scanner built on `html5-qrcode`.
 *
 * - Renders inside a centered Radix Dialog so employees see a large, reflected
 *   live viewfinder right on the main screen without collapsing the page layout.
 * - Dynamically imports `html5-qrcode` so SSR never touches browser camera globals.
 * - Guards against async start/stop race conditions so camera tracks always close.
 * - Supports horizontal preview mirroring (CSS-only; decoding stays unaffected),
 *   camera switching, synthesized audio chimes, visual pulse feedback, and
 *   continuous in-modal decision banners.
 */
export function CameraQrScanner({
  onScan,
  disabled = false,
  isValidating = false,
  lastDecision = null,
  onClearDecision,
  onCheckInNow,
  canCheckIn = false,
  isCheckingIn = false,
  onCheckOutNow,
  canCheckOut = false,
  isCheckingOut = false,
  resolveDenialText,
  preSubmitDelayMs = 1500,
  cooldownMs = 5000,
}: CameraQrScannerProps) {
  const { t } = useI18n();
  const rawId = React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const containerId = `camera-qr-viewport-${rawId}`;
  const connectivity = useSyncState((s) => s.connectivity);

  const preferredCameraId = useScannerPrefsStore((s) => s.preferredCameraId);
  const mirrorOverride = useScannerPrefsStore((s) => s.mirrorOverride);
  const soundEnabled = useScannerPrefsStore((s) => s.soundEnabled);
  const setPreferredCameraId = useScannerPrefsStore((s) => s.setPreferredCameraId);
  const setMirrorOverride = useScannerPrefsStore((s) => s.setMirrorOverride);
  const setSoundEnabled = useScannerPrefsStore((s) => s.setSoundEnabled);

  const [open, setOpen] = React.useState(false);
  const [status, setStatus] = React.useState<CameraStatus>("idle");
  const [cameras, setCameras] = React.useState<CameraOption[]>([]);
  const [activeCameraId, setActiveCameraId] = React.useState<string | null>(null);
  const [activeCameraLabel, setActiveCameraLabel] = React.useState<string | undefined>(undefined);
  const [errorState, setErrorState] = React.useState<CameraErrorState | null>(null);
  const [pulseState, setPulseState] = React.useState<{
    tone: ScanSoundTone;
    seq: number;
  } | null>(null);
  const [scanPhase, setScanPhase] = React.useState<ScanPhase>("scanning");
  const [remainingMs, setRemainingMs] = React.useState(0);

  const scannerRef = React.useRef<Html5QrcodeLike | null>(null);
  const runIdRef = React.useRef(0);
  const rafRef = React.useRef<number | null>(null);
  const pulseTimerRef = React.useRef<number | null>(null);
  const tickTimerRef = React.useRef<number | null>(null);
  const awaitingFallbackRef = React.useRef<number | null>(null);
  const phaseRef = React.useRef<ScanPhase>("scanning");
  const pendingTokenRef = React.useRef<string | null>(null);
  const cancelledTokenRef = React.useRef<{ value: string; until: number } | null>(null);
  const awaitingDecisionKeyRef = React.useRef<string | null>(null);
  const wasValidatingRef = React.useRef(false);
  const lastNotifiedDecisionKeyRef = React.useRef<string | null>(null);
  const onScanRef = React.useRef(onScan);
  const preferredCameraIdRef = React.useRef(preferredCameraId);
  const disabledRef = React.useRef(disabled);
  const isValidatingRef = React.useRef(isValidating);
  const lastDecisionKeyRef = React.useRef<string | null>(null);
  const preSubmitDelayMsRef = React.useRef(preSubmitDelayMs);
  const cooldownMsRef = React.useRef(cooldownMs);

  const currentDecisionKey = lastDecision
    ? `${lastDecision.attemptId}:${lastDecision.evaluatedAt}`
    : null;

  React.useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  React.useEffect(() => {
    preferredCameraIdRef.current = preferredCameraId;
  }, [preferredCameraId]);

  React.useEffect(() => {
    disabledRef.current = disabled;
  }, [disabled]);

  React.useEffect(() => {
    isValidatingRef.current = isValidating;
  }, [isValidating]);

  React.useEffect(() => {
    lastDecisionKeyRef.current = currentDecisionKey;
  }, [currentDecisionKey]);

  React.useEffect(() => {
    preSubmitDelayMsRef.current = preSubmitDelayMs;
  }, [preSubmitDelayMs]);

  React.useEffect(() => {
    cooldownMsRef.current = cooldownMs;
  }, [cooldownMs]);

  const clearScanTimers = React.useCallback(() => {
    if (tickTimerRef.current !== null) {
      window.clearInterval(tickTimerRef.current);
      tickTimerRef.current = null;
    }
    if (awaitingFallbackRef.current !== null) {
      window.clearTimeout(awaitingFallbackRef.current);
      awaitingFallbackRef.current = null;
    }
  }, []);

  const enterScanning = React.useCallback(() => {
    clearScanTimers();
    pendingTokenRef.current = null;
    awaitingDecisionKeyRef.current = null;
    phaseRef.current = "scanning";
    setScanPhase("scanning");
    setRemainingMs(0);
  }, [clearScanTimers]);

  const startCooldown = React.useCallback(() => {
    clearScanTimers();
    pendingTokenRef.current = null;
    awaitingDecisionKeyRef.current = null;
    const duration = Math.max(0, cooldownMsRef.current);
    if (duration <= 0) {
      phaseRef.current = "scanning";
      setScanPhase("scanning");
      setRemainingMs(0);
      return;
    }
    const deadline = Date.now() + duration;
    phaseRef.current = "cooldown";
    setScanPhase("cooldown");
    setRemainingMs(duration);
    tickTimerRef.current = window.setInterval(() => {
      const left = Math.max(0, deadline - Date.now());
      setRemainingMs(left);
      if (left <= 0) {
        clearScanTimers();
        phaseRef.current = "scanning";
        setScanPhase("scanning");
      }
    }, TICK_INTERVAL_MS);
  }, [clearScanTimers]);

  const submitPendingToken = React.useCallback(
    (token: string) => {
      clearScanTimers();
      pendingTokenRef.current = null;
      awaitingDecisionKeyRef.current = lastDecisionKeyRef.current;
      phaseRef.current = "awaiting";
      setScanPhase("awaiting");
      setRemainingMs(0);
      onScanRef.current(token);
      // Fallback for offline queueing or callers that do not toggle `isValidating`
      awaitingFallbackRef.current = window.setTimeout(() => {
        awaitingFallbackRef.current = null;
        if (phaseRef.current === "awaiting" && !isValidatingRef.current) {
          startCooldown();
        }
      }, AWAITING_FALLBACK_MS);
    },
    [clearScanTimers, startCooldown],
  );

  const beginPreSubmitDelay = React.useCallback(
    (token: string) => {
      clearScanTimers();
      const duration = Math.max(0, preSubmitDelayMsRef.current);
      if (duration <= 0) {
        submitPendingToken(token);
        return;
      }
      const deadline = Date.now() + duration;
      pendingTokenRef.current = token;
      phaseRef.current = "pending_submit";
      setScanPhase("pending_submit");
      setRemainingMs(duration);
      tickTimerRef.current = window.setInterval(() => {
        const left = Math.max(0, deadline - Date.now());
        setRemainingMs(left);
        if (left <= 0) {
          const toSubmit = pendingTokenRef.current;
          if (toSubmit) {
            submitPendingToken(toSubmit);
          } else {
            enterScanning();
          }
        }
      }, TICK_INTERVAL_MS);
    },
    [clearScanTimers, enterScanning, submitPendingToken],
  );

  const handleCancelPending = React.useCallback(() => {
    const token = pendingTokenRef.current;
    if (token) {
      cancelledTokenRef.current = { value: token, until: Date.now() + CANCEL_SUPPRESS_MS };
    }
    enterScanning();
  }, [enterScanning]);

  const handleScanNextNow = React.useCallback(() => {
    cancelledTokenRef.current = null;
    enterScanning();
  }, [enterScanning]);

  const isCoarsePointer = React.useMemo(() => detectCoarsePointer(), []);
  const isMirrored = mirrorOverride ?? inferDefaultMirror(activeCameraLabel, isCoarsePointer);

  const stopCamera = React.useCallback(
    async (resetStatus = true) => {
      const stopRunId = ++runIdRef.current;
      if (rafRef.current !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      const instance = scannerRef.current;
      scannerRef.current = null;
      await safelyStopInstance(instance, containerId);
      if (resetStatus && runIdRef.current === stopRunId) {
        setStatus("idle");
      }
    },
    [containerId],
  );

  const startCamera = React.useCallback(
    async (explicitCameraId?: string) => {
      const myRunId = ++runIdRef.current;
      const previous = scannerRef.current;
      scannerRef.current = null;
      if (previous) {
        await safelyStopInstance(previous, containerId);
      } else {
        releaseContainerVideoTracks(containerId);
      }
      if (runIdRef.current !== myRunId) return;

      setErrorState(null);
      setStatus("starting");

      try {
        if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
          if (runIdRef.current === myRunId) {
            setErrorState({ kind: "unsupported" });
            setStatus("error");
          }
          return;
        }

        if (!document.getElementById(containerId)) {
          if (runIdRef.current === myRunId) {
            setErrorState({ kind: "access_failed" });
            setStatus("error");
          }
          return;
        }

        const mod = await import("html5-qrcode");
        if (runIdRef.current !== myRunId) return;

        const Html5Qrcode = mod.Html5Qrcode;
        let enumerated: CameraOption[] = [];
        if (typeof Html5Qrcode.getCameras === "function") {
          try {
            const list = await Html5Qrcode.getCameras();
            enumerated = list.map((d) => ({ id: d.id, label: d.label }));
          } catch {
            // Permission may not yet be granted; fall back to facingMode constraint
          }
        }
        if (runIdRef.current !== myRunId) return;
        if (enumerated.length > 0) {
          setCameras(enumerated);
        }

        const choice = explicitCameraId
          ? {
              target: explicitCameraId,
              id: explicitCameraId,
              label: enumerated.find((c) => c.id === explicitCameraId)?.label || undefined,
            }
          : pickInitialCamera(enumerated, preferredCameraIdRef.current, detectCoarsePointer());

        setActiveCameraId(choice.id);
        setActiveCameraLabel(choice.label);

        const qr = new Html5Qrcode(containerId, { verbose: false }) as unknown as Html5QrcodeLike;
        scannerRef.current = qr;

        await qr.start(
          choice.target,
          {
            fps: 10,
            disableFlip: false,
            qrbox: (vw, vh) => {
              const minDim = Math.max(50, Math.floor(Math.min(vw, vh)));
              const desired = Math.max(160, Math.floor(minDim * 0.72));
              const size = Math.min(desired, minDim);
              return { width: size, height: size };
            },
          },
          (decodedText) => {
            if (runIdRef.current !== myRunId) return;
            if (disabledRef.current || isValidatingRef.current) return;
            if (phaseRef.current !== "scanning") return;
            const clean = decodedText.trim();
            if (!clean) return;
            const suppressed = cancelledTokenRef.current;
            if (suppressed && suppressed.value === clean && Date.now() < suppressed.until) {
              return;
            }
            if (suppressed && Date.now() >= suppressed.until) {
              cancelledTokenRef.current = null;
            }
            beginPreSubmitDelay(clean);
          },
          () => {
            // Per-frame miss is expected when no QR is in view
          },
        );

        if (runIdRef.current !== myRunId) {
          scannerRef.current = null;
          await safelyStopInstance(qr, containerId);
          return;
        }

        setStatus("live");

        // Refresh camera labels after permission has been granted
        if (typeof Html5Qrcode.getCameras === "function") {
          try {
            const refreshed = await Html5Qrcode.getCameras();
            if (runIdRef.current !== myRunId) return;
            if (refreshed.length > 0) {
              const mapped = refreshed.map((d) => ({ id: d.id, label: d.label }));
              setCameras(mapped);
              const settingsDeviceId = qr.getRunningTrackSettings?.().deviceId;
              const resolvedId = settingsDeviceId || choice.id || mapped[0]?.id || null;
              if (resolvedId) {
                setActiveCameraId(resolvedId);
                const found = mapped.find((c) => c.id === resolvedId);
                if (found?.label) {
                  setActiveCameraLabel(found.label);
                }
              }
            }
          } catch {
            // Keep existing camera state if refresh fails
          }
        }
      } catch (err) {
        if (runIdRef.current !== myRunId) return;
        const stale = scannerRef.current;
        scannerRef.current = null;
        await safelyStopInstance(stale, containerId);

        if (err instanceof Error && err.message.trim()) {
          setErrorState(
            /permission|denied|notallowed/i.test(err.message)
              ? { kind: "permission_denied" }
              : { kind: "custom", message: err.message },
          );
        } else {
          setErrorState({ kind: "access_failed" });
        }
        setStatus("error");
      }
    },
    [beginPreSubmitDelay, containerId],
  );

  // Start camera once the Dialog portal renders the visible viewport element;
  // stop cleanly when the modal closes.
  React.useEffect(() => {
    if (!open) {
      cancelledTokenRef.current = null;
      wasValidatingRef.current = false;
      clearScanTimers();
      pendingTokenRef.current = null;
      awaitingDecisionKeyRef.current = null;
      phaseRef.current = "scanning";
      if (scannerRef.current) {
        void stopCamera(true);
      }
      return;
    }

    cancelledTokenRef.current = null;
    wasValidatingRef.current = isValidatingRef.current;
    clearScanTimers();
    pendingTokenRef.current = null;
    awaitingDecisionKeyRef.current = null;
    phaseRef.current = "scanning";
    lastNotifiedDecisionKeyRef.current = lastDecision
      ? `${lastDecision.attemptId}:${lastDecision.evaluatedAt}`
      : null;

    let cancelled = false;
    let timeoutId: number | null = null;
    let framesWaited = 0;

    const scheduleStart = () => {
      if (cancelled) return;
      if (document.getElementById(containerId) || framesWaited >= 10) {
        void startCamera();
        return;
      }
      framesWaited += 1;
      if (typeof requestAnimationFrame === "function") {
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = null;
          scheduleStart();
        });
      } else {
        timeoutId = window.setTimeout(scheduleStart, 16);
      }
    };

    if (typeof requestAnimationFrame === "function") {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        scheduleStart();
      });
    } else {
      timeoutId = window.setTimeout(scheduleStart, 0);
    }

    return () => {
      cancelled = true;
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
      clearScanTimers();
      void stopCamera(true);
    };
    // Intentionally only react to open/close; startCamera/stopCamera are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, startCamera, stopCamera]);

  // Transition awaiting -> cooldown when validation finishes (success, denial, or error)
  React.useEffect(() => {
    const prevValidating = wasValidatingRef.current;
    wasValidatingRef.current = isValidating;
    if (!open) return;

    if (prevValidating && !isValidating && phaseRef.current === "awaiting") {
      startCooldown();
    }
  }, [open, isValidating, startCooldown]);

  // Trigger audio chime + visual border pulse only on NEW decisions while open,
  // and immediately enter cooldown if awaiting that decision.
  React.useEffect(() => {
    if (!open || !lastDecision) return;
    const key = `${lastDecision.attemptId}:${lastDecision.evaluatedAt}`;
    if (lastNotifiedDecisionKeyRef.current === key) return;
    lastNotifiedDecisionKeyRef.current = key;

    if (phaseRef.current === "awaiting" && awaitingDecisionKeyRef.current !== key) {
      startCooldown();
    }

    const tone = getDecisionTone(lastDecision);
    if (soundEnabled) {
      playScanSound(tone);
    }

    setPulseState((prev) => ({ tone, seq: (prev?.seq ?? 0) + 1 }));
    if (pulseTimerRef.current !== null) {
      window.clearTimeout(pulseTimerRef.current);
    }
    pulseTimerRef.current = window.setTimeout(() => {
      setPulseState(null);
      pulseTimerRef.current = null;
    }, 900);
  }, [open, lastDecision, soundEnabled, startCooldown]);

  React.useEffect(() => {
    return () => {
      clearScanTimers();
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
      }
    };
  }, [clearScanTimers]);

  const handleCameraChange = React.useCallback(
    (nextId: string) => {
      setPreferredCameraId(nextId);
      const found = cameras.find((c) => c.id === nextId);
      setActiveCameraId(nextId);
      setActiveCameraLabel(found?.label || undefined);
      void startCamera(nextId);
    },
    [cameras, setPreferredCameraId, startCamera],
  );

  const handleToggleMirror = React.useCallback(() => {
    setMirrorOverride(!isMirrored);
  }, [isMirrored, setMirrorOverride]);

  const handleToggleSound = React.useCallback(() => {
    setSoundEnabled(!soundEnabled);
  }, [soundEnabled, setSoundEnabled]);

  const handleOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      cancelledTokenRef.current = null;
      wasValidatingRef.current = isValidatingRef.current;
      enterScanning();
      setOpen(nextOpen);
      if (!nextOpen) {
        void stopCamera(true);
      }
    },
    [enterScanning, stopCamera],
  );

  const errorMessage = errorState
    ? errorState.kind === "unsupported"
      ? t("access.camera.unsupported")
      : errorState.kind === "permission_denied"
        ? t("access.camera.permissionDenied")
        : errorState.kind === "access_failed"
          ? t("access.camera.accessFailed")
          : errorState.message
    : null;

  const decisionTone = lastDecision ? getDecisionTone(lastDecision) : null;
  const decisionReason = lastDecision
    ? (resolveDenialText?.(lastDecision) ?? lastDecision.denialReasonMessage ?? null)
    : null;

  const pulseStyle = pulseState
    ? ({
        "--pulse-color":
          pulseState.tone === "allowed"
            ? "rgba(16, 185, 129, 0.72)"
            : pulseState.tone === "warning"
              ? "rgba(245, 158, 11, 0.72)"
              : "rgba(239, 68, 68, 0.72)",
      } as React.CSSProperties)
    : undefined;

  return (
    <div className="space-y-3">
      {connectivity !== "online" ? (
        <Alert className="border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200">
          <WifiOff className="size-4" aria-hidden="true" />
          <AlertDescription className="text-xs">
            {t("access.camera.offlineWarningPrefix")}{" "}
            <strong>{t("access.camera.offlineWarningStrong")}</strong>{" "}
            {t("access.camera.offlineWarningSuffix")}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => handleOpenChange(true)}
        >
          <Camera className="size-4" aria-hidden="true" />
          {t("access.camera.start")}
        </Button>
      </div>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="max-h-[92vh] gap-4 overflow-y-auto overscroll-contain sm:max-w-2xl">
          <DialogHeader className="pe-8">
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle className="flex items-center gap-2 text-lg">
                <Camera className="size-5" aria-hidden="true" />
                {t("access.camera.modalTitle")}
              </DialogTitle>
              {status === "live" ? (
                <Badge className="gap-1.5 bg-emerald-600 text-white hover:bg-emerald-600">
                  <span className="size-1.5 rounded-full bg-white animate-pulse" aria-hidden="true" />
                  {t("access.camera.liveBadge")}
                </Badge>
              ) : status === "starting" ? (
                <Badge variant="secondary" className="gap-1.5">
                  <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                  {t("access.camera.startingBadge")}
                </Badge>
              ) : status === "error" ? (
                <Badge variant="destructive">{t("access.camera.errorBadge")}</Badge>
              ) : null}
            </div>
            <DialogDescription>{t("access.camera.modalDescription")}</DialogDescription>
          </DialogHeader>

          {connectivity !== "online" ? (
            <Alert className="border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200">
              <WifiOff className="size-4" aria-hidden="true" />
              <AlertDescription className="text-xs">
                {t("access.camera.offlineWarningPrefix")}{" "}
                <strong>{t("access.camera.offlineWarningStrong")}</strong>{" "}
                {t("access.camera.offlineWarningSuffix")}
              </AlertDescription>
            </Alert>
          ) : null}

          {/* Always-visible viewport container so html5-qrcode measures real dimensions */}
          <div
            key={pulseState ? `pulse-${pulseState.seq}` : "viewport-steady"}
            style={pulseStyle}
            className={cn(
              "relative aspect-[4/3] w-full overflow-hidden rounded-xl border-2 bg-zinc-950 transition-colors sm:aspect-[16/10]",
              pulseState
                ? pulseState.tone === "allowed"
                  ? "camera-outcome-pulse border-emerald-500"
                  : pulseState.tone === "warning"
                    ? "camera-outcome-pulse border-amber-500"
                    : "camera-outcome-pulse border-destructive"
                : status === "live"
                  ? "border-border"
                  : "border-border/60",
            )}
          >
            <div
              id={containerId}
              data-slot="camera-viewport"
              data-mirrored={isMirrored ? "true" : "false"}
              className="h-full w-full"
            />

            {/* Corner-bracket alignment guide & scan line */}
            {status === "live" ? (
              <div
                className="pointer-events-none absolute inset-0 flex items-center justify-center"
                aria-hidden="true"
              >
                <div className="relative aspect-square w-[58%] max-w-[260px]">
                  <span className="absolute top-0 start-0 size-7 rounded-ss-lg border-t-[3px] border-s-[3px] border-white/90 shadow-sm" />
                  <span className="absolute top-0 end-0 size-7 rounded-se-lg border-t-[3px] border-e-[3px] border-white/90 shadow-sm" />
                  <span className="absolute bottom-0 start-0 size-7 rounded-es-lg border-b-[3px] border-s-[3px] border-white/90 shadow-sm" />
                  <span className="absolute bottom-0 end-0 size-7 rounded-ee-lg border-b-[3px] border-e-[3px] border-white/90 shadow-sm" />
                  {scanPhase === "scanning" && !isValidating ? (
                    <div className="camera-scan-line absolute inset-x-3 h-0.5 rounded-full bg-emerald-400/90 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* Pre-submit delay countdown overlay */}
            {status === "live" && scanPhase === "pending_submit" ? (
              <div
                role="status"
                aria-live="polite"
                className="absolute inset-x-3 bottom-3 space-y-2 rounded-lg border border-amber-400/50 bg-black/80 px-3.5 py-2.5 text-white backdrop-blur-xs"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2 text-xs font-medium sm:text-sm">
                    <Loader2 className="size-4 shrink-0 animate-spin text-amber-400" aria-hidden="true" />
                    <span className="truncate">
                      {t("access.camera.pendingSubmit", {
                        seconds: (remainingMs / 1000).toFixed(1),
                      })}
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-7 shrink-0 px-2.5 text-xs"
                    onClick={handleCancelPending}
                  >
                    {t("access.camera.cancelScan")}
                  </Button>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-white/20">
                  <div
                    className="h-full bg-amber-400 transition-[width] duration-100 ease-linear"
                    style={{
                      width: `${
                        preSubmitDelayMs > 0
                          ? Math.min(100, Math.max(0, (1 - remainingMs / preSubmitDelayMs) * 100))
                          : 100
                      }%`,
                    }}
                  />
                </div>
              </div>
            ) : null}

            {/* Global post-scan cooldown overlay */}
            {status === "live" && scanPhase === "cooldown" ? (
              <div
                role="status"
                aria-live="polite"
                className="absolute inset-x-3 bottom-3 space-y-2 rounded-lg border border-white/25 bg-black/80 px-3.5 py-2.5 text-white backdrop-blur-xs"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="truncate text-xs font-medium sm:text-sm">
                    {t("access.camera.cooldown", {
                      seconds: (remainingMs / 1000).toFixed(1),
                    })}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-7 shrink-0 px-2.5 text-xs"
                    onClick={handleScanNextNow}
                  >
                    {t("access.camera.scanNextNow")}
                  </Button>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-white/20">
                  <div
                    className="h-full bg-emerald-400 transition-[width] duration-100 ease-linear"
                    style={{
                      width: `${
                        cooldownMs > 0
                          ? Math.min(100, Math.max(0, (remainingMs / cooldownMs) * 100))
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>
            ) : null}

            {/* Active validating pill */}
            {isValidating ? (
              <div className="pointer-events-none absolute top-3 end-3 flex items-center gap-1.5 rounded-full bg-black/75 px-3 py-1 text-xs font-medium text-white backdrop-blur-xs">
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                {t("access.camera.validatingBadge")}
              </div>
            ) : null}

            {/* Starting overlay */}
            {status === "starting" ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-950/85 text-white">
                <Loader2 className="size-8 animate-spin text-white/80" aria-hidden="true" />
                <p className="text-sm font-medium">{t("access.camera.starting")}</p>
              </div>
            ) : null}

            {/* Error overlay */}
            {status === "error" && errorMessage ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-zinc-950/95 p-6 text-center text-white">
                <div className="flex size-12 items-center justify-center rounded-full bg-destructive/20 text-destructive">
                  <CameraOff className="size-6" aria-hidden="true" />
                </div>
                <div className="max-w-md space-y-1">
                  <p className="text-sm font-medium">{errorMessage}</p>
                  <p className="text-xs text-zinc-400">{t("access.camera.fallbackHint")}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => void startCamera(activeCameraId ?? undefined)}
                >
                  <RefreshCw className="size-4" aria-hidden="true" />
                  {t("access.camera.retry")}
                </Button>
              </div>
            ) : null}
          </div>

          {/* Camera controls toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              {cameras.length > 0 ? (
                <Select
                  value={activeCameraId ?? cameras[0]?.id ?? ""}
                  onValueChange={handleCameraChange}
                  disabled={status === "starting"}
                >
                  <SelectTrigger
                    className="h-9 w-full sm:w-[220px]"
                    aria-label={t("access.camera.selectCamera")}
                  >
                    <SelectValue placeholder={t("access.camera.selectCamera")} />
                  </SelectTrigger>
                  <SelectContent>
                    {cameras.map((cam, idx) => (
                      <SelectItem key={cam.id} value={cam.id}>
                        {cam.label ||
                          t("access.camera.cameraOptionFallback", { index: String(idx + 1) })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}

              <Button
                type="button"
                size="sm"
                variant={isMirrored ? "default" : "outline"}
                aria-pressed={isMirrored}
                title={isMirrored ? t("access.camera.mirrorOn") : t("access.camera.mirrorOff")}
                onClick={handleToggleMirror}
              >
                <FlipHorizontal2 className="size-4" aria-hidden="true" />
                {t("access.camera.mirrorLabel")}
              </Button>

              <Button
                type="button"
                size="sm"
                variant={soundEnabled ? "secondary" : "outline"}
                aria-pressed={soundEnabled}
                title={soundEnabled ? t("access.camera.soundOn") : t("access.camera.soundOff")}
                onClick={handleToggleSound}
              >
                {soundEnabled ? (
                  <Volume2 className="size-4" aria-hidden="true" />
                ) : (
                  <VolumeX className="size-4" aria-hidden="true" />
                )}
                {t("access.camera.soundLabel")}
              </Button>
            </div>

            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => handleOpenChange(false)}
            >
              <CameraOff className="size-4" aria-hidden="true" />
              {t("access.camera.closeAndStop")}
            </Button>
          </div>

          {/* Persistent in-modal scan decision banner */}
          {lastDecision && decisionTone ? (
            <div
              role="status"
              aria-live="polite"
              className={cn(
                "relative flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3.5 pe-10",
                decisionTone === "allowed"
                  ? "border-emerald-500/60 bg-emerald-500/10"
                  : decisionTone === "warning"
                    ? "border-amber-500/60 bg-amber-500/10"
                    : "border-destructive/60 bg-destructive/10",
              )}
            >
              <div className="flex min-w-0 items-start gap-3">
                {lastDecision.member?.photoUrl ? (
                  <img
                    src={lastDecision.member.photoUrl}
                    alt={lastDecision.member.fullName}
                    className="size-11 shrink-0 rounded-full border object-cover"
                  />
                ) : decisionTone === "allowed" ? (
                  <CheckCircle2
                    className="mt-0.5 size-6 shrink-0 text-emerald-600 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                ) : decisionTone === "warning" ? (
                  <AlertTriangle
                    className="mt-0.5 size-6 shrink-0 text-amber-600 dark:text-amber-400"
                    aria-hidden="true"
                  />
                ) : (
                  <XCircle
                    className="mt-0.5 size-6 shrink-0 text-destructive"
                    aria-hidden="true"
                  />
                )}

                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-bold">
                      {lastDecision.result === "allowed"
                        ? lastDecision.actionPerformed === "check_out"
                          ? t("access.scanner.resultCheckedOut")
                          : t("access.scanner.resultAllowed")
                        : lastDecision.decision === "ALREADY_CHECKED_IN" ||
                            lastDecision.denialReasonCode === "DUPLICATE_CHECKIN"
                          ? t("access.scanner.resultAlreadyCheckedIn")
                          : t("access.scanner.resultDenied")}
                    </p>
                    {lastDecision.denialReasonCode ? (
                      <Badge dir="ltr" variant="outline" className="font-mono text-[10px]">
                        {lastDecision.denialReasonCode}
                      </Badge>
                    ) : null}
                  </div>

                  {decisionReason ? (
                    <p className="text-xs font-medium">{decisionReason}</p>
                  ) : null}

                  {lastDecision.member ? (
                    <p className="truncate text-xs text-muted-foreground">
                      <span className="font-semibold text-foreground">
                        {lastDecision.member.fullName}
                      </span>{" "}
                      <span dir="ltr" className="font-mono">
                        ({lastDecision.member.memberNumber})
                      </span>
                      {lastDecision.subscription ? ` · ${lastDecision.subscription.planName}` : ""}
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {t("access.scanner.noMemberMatched")}
                    </p>
                  )}
                </div>
              </div>

              {lastDecision.result === "allowed" &&
              lastDecision.actionPerformed === "validate_only" &&
              !lastDecision.duplicateOpenSession &&
              canCheckIn &&
              onCheckInNow ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={isCheckingIn}
                  onClick={() => onCheckInNow(lastDecision.attemptId)}
                >
                  {isCheckingIn ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : null}
                  {t("access.scanner.checkInNow")}
                </Button>
              ) : null}

              {lastDecision.duplicateOpenSession &&
              lastDecision.openSessionId &&
              canCheckOut &&
              onCheckOutNow ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={isCheckingOut}
                  onClick={() => onCheckOutNow(lastDecision.openSessionId!)}
                >
                  {isCheckingOut ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : null}
                  {t("access.scanner.checkOutNow")}
                </Button>
              ) : null}

              {onClearDecision ? (
                <button
                  type="button"
                  aria-label={t("access.camera.dismissResult")}
                  onClick={onClearDecision}
                  className="absolute top-2.5 end-2.5 rounded-sm p-1 text-muted-foreground opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:outline-hidden"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ) : (
            <p className="text-center text-xs text-muted-foreground">
              {status === "live" ? t("access.camera.activeHint") : null}
            </p>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
