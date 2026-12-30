import * as React from "react";
import { FileCheck2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber } from "@/lib/i18n-utils";

export interface ProofFilePayload {
  fileName: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
  base64Data: string;
  sizeBytes: number;
}

const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
const MAX_BYTES = 10 * 1024 * 1024;

export function ProofUploader({
  value,
  onChange,
  required = false,
}: {
  value: ProofFilePayload | null;
  onChange: (next: ProofFilePayload | null) => void;
  required?: boolean;
}) {
  const { t, locale } = useI18n();
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    if (!ALLOWED.has(file.type)) {
      toast.error(t("finance.proof.invalidFormat", "Allowed formats: JPEG, PNG, WebP, or PDF."));
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error(t("finance.proof.maxSizeError", "Proof file must be 10 MB or smaller."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const base64Data = result.includes(",") ? (result.split(",").pop() ?? "") : result;
      onChange({
        fileName: file.name,
        mimeType: file.type as ProofFilePayload["mimeType"],
        base64Data,
        sizeBytes: file.size,
      });
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        className="sr-only"
        onChange={(e) => handleFile(e.target.files?.[0])}
      />
      {value ? (
        <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/40 p-3 text-sm">
          <div className="flex items-center gap-2 min-w-0">
            <FileCheck2 className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
            <span dir="ltr" className="truncate font-medium">
              {value.fileName}
            </span>
            <span className="text-xs text-muted-foreground shrink-0">
              {t(
                "finance.common.kbUnit",
                {
                  size: formatLocaleNumber(Math.round(value.sizeBytes / 1024), locale),
                },
                `${Math.round(value.sizeBytes / 1024)} KB`,
              )}
            </span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => onChange(null)}
            aria-label={t("finance.proof.removeAria", "Remove proof")}
          >
            <X className="size-4" />
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          className="w-full justify-center"
          onClick={() => inputRef.current?.click()}
        >
          <Upload className="size-4" aria-hidden="true" />
          {required
            ? t("finance.proof.uploadRequired", "Upload Transfer Proof *")
            : t("finance.proof.uploadOptional", "Upload Transfer Proof (Optional)")}
        </Button>
      )}
      <p className="text-xs text-muted-foreground">
        {t(
          "finance.proof.storageHint",
          "Stored securely in private storage (JPEG, PNG, WebP, or PDF up to 10 MB; verified server-side).",
        )}
      </p>
    </div>
  );
}
