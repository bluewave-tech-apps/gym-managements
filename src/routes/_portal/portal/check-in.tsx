import * as React from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Camera, QrCode, X } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_portal/portal/check-in")({
  head: () => ({ meta: [{ title: `Check In · ${APP_NAME}` }] }),
  component: PortalCheckinHubPage,
});

function extractPublicBranchCode(raw: string): string | null {
  const trimmed = raw.trim();
  const match = trimmed.match(/\/check-in\/branch\/(br_[A-Za-z0-9_-]{9,61})/);
  if (match?.[1]) return match[1];
  if (/^br_[A-Za-z0-9_-]{9,61}$/.test(trimmed)) return trimmed;
  return null;
}

function PortalCheckinHubPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [manualCode, setManualCode] = React.useState("");
  const [scanning, setScanning] = React.useState(false);
  const [scanError, setScanError] = React.useState<string | null>(null);
  const scannerRef = React.useRef<{ stop: () => Promise<void>; clear: () => void } | null>(null);

  const stopScanner = React.useCallback(async () => {
    const inst = scannerRef.current;
    scannerRef.current = null;
    if (inst) {
      try {
        await inst.stop();
      } catch {
        // ignore stop error
      }
      try {
        inst.clear();
      } catch {
        // ignore clear error
      }
    }
    setScanning(false);
  }, []);

  React.useEffect(() => {
    return () => {
      void stopScanner();
    };
  }, [stopScanner]);

  const startScanner = async () => {
    setScanError(null);
    setScanning(true);
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const html5Qr = new Html5Qrcode("portal-branch-qr-reader");
      scannerRef.current = html5Qr;
      await html5Qr.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText) => {
          const code = extractPublicBranchCode(decodedText);
          if (code) {
            void stopScanner();
            void navigate({ to: "/check-in/branch/$publicCode", params: { publicCode: code } });
          } else {
            setScanError(t("checkin.state.invalidQrDesc"));
          }
        },
        () => {},
      );
    } catch {
      setScanning(false);
      setScanError(t("checkin.state.gpsPromptDesc", { branch: APP_NAME }));
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = extractPublicBranchCode(manualCode);
    if (!code) {
      setScanError(t("checkin.state.invalidQrDesc"));
      return;
    }
    void navigate({ to: "/check-in/branch/$publicCode", params: { publicCode: code } });
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight">{t("checkin.hub.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("checkin.hub.subtitle")}</p>
      </div>

      <Card>
        <CardHeader className="text-center">
          <div className="mx-auto mb-2 flex size-14 items-center justify-center rounded-2xl bg-brand/10 text-brand">
            <QrCode className="size-8" aria-hidden="true" />
          </div>
          <CardTitle className="text-base">{t("checkin.title")}</CardTitle>
          <CardDescription>{t("checkin.hub.subtitle")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {scanning ? (
            <div className="space-y-3">
              <div
                id="portal-branch-qr-reader"
                className="overflow-hidden rounded-xl border bg-black"
              />
              <Button variant="outline" onClick={() => void stopScanner()} className="w-full gap-2">
                <X className="size-4" aria-hidden="true" />
                {t("checkin.hub.stopScan")}
              </Button>
            </div>
          ) : (
            <Button onClick={() => void startScanner()} className="h-12 w-full gap-2 text-base">
              <Camera className="size-5" aria-hidden="true" />
              {t("checkin.hub.scanBtn")}
            </Button>
          )}

          {scanError ? (
            <p className="text-center text-xs text-destructive">{scanError}</p>
          ) : null}

          <form onSubmit={handleManualSubmit} className="space-y-2.5 border-t pt-4">
            <Label htmlFor="branch-code-input">{t("checkin.hub.manualLabel")}</Label>
            <div className="flex gap-2">
              <Input
                id="branch-code-input"
                placeholder={t("checkin.hub.manualPlaceholder")}
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                className="h-11"
              />
              <Button type="submit" variant="secondary" className="h-11 px-5">
                {t("checkin.hub.manualSubmit")}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
