import * as React from "react";
import { FileCheck2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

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
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    if (!ALLOWED.has(file.type)) {
      toast.error("Allowed formats: JPEG, PNG, WebP, or PDF.");
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error("Proof file must be 10 MB or smaller.");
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
            <span className="truncate font-medium">{value.fileName}</span>
            <span className="text-xs text-muted-foreground shrink-0">
              {(value.sizeBytes / 1024).toFixed(0)} KB
            </span>
          </div>
          <Button type="button" variant="ghost" size="icon-sm" onClick={() => onChange(null)} aria-label="Remove proof">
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
          Upload Transfer Proof {required ? "*" : "(Optional)"}
        </Button>
      )}
      <p className="text-xs text-muted-foreground">
        Stored securely in private storage (JPEG, PNG, WebP, or PDF up to 10 MB; verified server-side).
      </p>
    </div>
  );
}
