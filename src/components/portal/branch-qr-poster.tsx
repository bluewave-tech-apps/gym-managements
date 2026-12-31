import * as React from "react";
import { QRCodeSVG } from "qrcode.react";
import { Download, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type PosterPreset = "a4" | "a5" | "square" | "tent";

interface BranchQrPosterProps {
  branchName: string;
  organizationName: string;
  publicCode: string;
  checkinUrl: string;
  version: number;
}

const PRESET_CONFIG: Record<
  PosterPreset,
  { qrSize: number; cardClass: string; showSteps: boolean }
> = {
  a4: {
    qrSize: 240,
    cardClass: "max-w-[420px] p-8 aspect-[210/297]",
    showSteps: true,
  },
  a5: {
    qrSize: 190,
    cardClass: "max-w-[340px] p-6 aspect-[148/210]",
    showSteps: true,
  },
  square: {
    qrSize: 210,
    cardClass: "max-w-[320px] p-6 aspect-square",
    showSteps: false,
  },
  tent: {
    qrSize: 170,
    cardClass: "max-w-[380px] p-5 aspect-[4/3]",
    showSteps: true,
  },
};

export function BranchQrPoster({
  branchName,
  organizationName,
  publicCode,
  checkinUrl,
  version,
}: BranchQrPosterProps) {
  const { t } = useI18n();
  const [preset, setPreset] = React.useState<PosterPreset>("a4");
  const svgContainerRef = React.useRef<HTMLDivElement | null>(null);
  const cfg = PRESET_CONFIG[preset];

  const handleDownloadSvg = () => {
    const svg = svgContainerRef.current?.querySelector("svg");
    if (!svg) return;
    const serializer = new XMLSerializer();
    const raw = serializer.serializeToString(svg);
    const blob = new Blob([raw], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `branch-qr-${publicCode}-${preset}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPng = () => {
    const svg = svgContainerRef.current?.querySelector("svg");
    if (!svg) return;
    const serializer = new XMLSerializer();
    const raw = serializer.serializeToString(svg);
    const img = new Image();
    const svgBlob = new Blob([raw], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);
    img.onload = () => {
      const size = 1024;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, size, size);
        ctx.drawImage(img, 64, 64, size - 128, size - 128);
        const pngUrl = canvas.toDataURL("image/png");
        const a = document.createElement("a");
        a.href = pngUrl;
        a.download = `branch-qr-${publicCode}-${preset}.png`;
        a.click();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Tabs value={preset} onValueChange={(v) => setPreset(v as PosterPreset)}>
          <TabsList>
            <TabsTrigger value="a4">{t("admin.bqr.preset.a4")}</TabsTrigger>
            <TabsTrigger value="a5">{t("admin.bqr.preset.a5")}</TabsTrigger>
            <TabsTrigger value="square">{t("admin.bqr.preset.square")}</TabsTrigger>
            <TabsTrigger value="tent">{t("admin.bqr.preset.tent")}</TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={handleDownloadSvg} className="gap-1.5">
            <Download className="size-3.5" aria-hidden="true" />
            {t("admin.bqr.downloadSvg")}
          </Button>
          <Button size="sm" variant="outline" onClick={handleDownloadPng} className="gap-1.5">
            <Download className="size-3.5" aria-hidden="true" />
            {t("admin.bqr.downloadPng")}
          </Button>
          <Button size="sm" onClick={() => window.print()} className="gap-1.5">
            <Printer className="size-3.5" aria-hidden="true" />
            {t("admin.bqr.printNow")}
          </Button>
        </div>
      </div>

      {/* Printable bilingual poster frame */}
      <div className="flex justify-center rounded-xl border bg-muted/40 p-6 print:border-0 print:bg-white print:p-0">
        <div
          className={cn(
            "flex w-full flex-col items-center justify-between rounded-2xl border-2 border-foreground/15 bg-white text-center text-slate-900 shadow-sm print:shadow-none",
            cfg.cardClass,
          )}
        >
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">
              {organizationName}
            </p>
            <h2 className="text-xl font-bold text-slate-900">{branchName}</h2>
            <p className="text-base font-semibold text-primary">
              {t("admin.bqr.posterHeading")} · امسح لتسجيل الدخول
            </p>
            <p className="text-xs text-slate-500">{t("admin.bqr.posterSubheading")}</p>
          </div>

          <div
            ref={svgContainerRef}
            className="my-3 rounded-2xl border-2 border-slate-200 bg-white p-4 shadow-inner"
          >
            <QRCodeSVG
              value={checkinUrl}
              size={cfg.qrSize}
              level="H"
              includeMargin={false}
              bgColor="#FFFFFF"
              fgColor="#0F172A"
            />
          </div>

          <div className="space-y-1.5">
            {cfg.showSteps ? (
              <p className="text-[11px] font-medium text-slate-600">
                {t("admin.bqr.posterSteps")}
              </p>
            ) : null}
            <p className="font-mono text-[10px] text-slate-400">
              {publicCode} · v{version}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
