import * as React from "react";
import { Camera, CameraOff, Loader2, WifiOff } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useSyncState } from "@/stores/sync-store";

interface CameraQrScannerProps {
  onScan: (decodedText: string) => void;
  disabled?: boolean;
  /** Cooldown in milliseconds before the same QR value can fire again. */
  cooldownMs?: number;
}

/**
 * Cross-browser camera QR scanner built on `html5-qrcode`.
 * Dynamically imported so SSR never touches browser camera globals.
 * Includes built-in duplicate-frame cooldown to prevent request storms.
 */
export function CameraQrScanner({
  onScan,
  disabled = false,
  cooldownMs = 3500,
}: CameraQrScannerProps) {
  const containerId = React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [active, setActive] = React.useState(false);
  const [starting, setStarting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const connectivity = useSyncState((s) => s.connectivity);
  const scannerRef = React.useRef<{ stop: () => Promise<void>; clear: () => void } | null>(null);
  const lastScanRef = React.useRef<{ value: string; at: number }>({ value: "", at: 0 });
  const onScanRef = React.useRef(onScan);
  React.useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  const stopCamera = React.useCallback(async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;
    if (instance) {
      try {
        await instance.stop();
      } catch {
        // Ignore stop errors if camera was already stopped
      }
      try {
        instance.clear();
      } catch {
        // Ignore DOM clear errors
      }
    }
    setActive(false);
    setStarting(false);
  }, []);

  const startCamera = React.useCallback(async () => {
    if (active || starting || disabled) return;
    setError(null);
    setStarting(true);

    try {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera access is not supported in this browser or requires HTTPS/localhost.");
      }

      const mod = await import("html5-qrcode");
      const Html5Qrcode = mod.Html5Qrcode;
      const qr = new Html5Qrcode(containerId, { verbose: false });
      scannerRef.current = qr;

      await qr.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 220, height: 220 }, aspectRatio: 1 },
        (decodedText) => {
          const clean = decodedText.trim();
          if (!clean) return;
          const now = Date.now();
          if (
            lastScanRef.current.value === clean &&
            now - lastScanRef.current.at < cooldownMs
          ) {
            return;
          }
          lastScanRef.current = { value: clean, at: now };
          onScanRef.current(clean);
        },
        () => {
          // Per-frame miss is expected when no QR is in view
        },
      );

      setActive(true);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Unable to access camera. Check browser permissions.";
      setError(
        /permission|denied|notallowed/i.test(msg)
          ? "Camera permission was denied. Allow camera access in browser settings or use a USB scanner."
          : msg,
      );
      await stopCamera();
    } finally {
      setStarting(false);
    }
  }, [active, starting, disabled, containerId, cooldownMs, stopCamera]);

  React.useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, [stopCamera]);

  return (
    <div className="space-y-3">
      {connectivity !== "online" ? (
        <Alert className="border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200">
          <WifiOff className="size-4" aria-hidden="true" />
          <AlertDescription className="text-xs">
            Offline mode: scans are saved locally as <strong>provisional</strong> and are NOT
            guaranteed authorization for physical entry until verified by the server.
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {!active ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={starting || disabled}
            onClick={() => void startCamera()}
          >
            {starting ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Camera className="size-4" aria-hidden="true" />
            )}
            {starting ? "Starting Camera…" : "Start Camera Scanner"}
          </Button>
        ) : (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={() => void stopCamera()}
          >
            <CameraOff className="size-4" aria-hidden="true" />
            Stop Camera
          </Button>
        )}
        {active ? (
          <span className="text-xs text-emerald-600 font-medium">
            Camera active — hold QR steady inside the frame
          </span>
        ) : null}
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertDescription className="space-y-1 text-xs">
            <p>{error}</p>
            <p className="opacity-90">
              Fallback: enter the member code or token manually below, or use a USB barcode/QR
              scanner.
            </p>
          </AlertDescription>
        </Alert>
      ) : null}

      <div
        id={containerId}
        className={
          active
            ? "overflow-hidden rounded-lg border bg-black/90 max-w-sm"
            : "hidden"
        }
      />
    </div>
  );
}
