import { QRCodeSVG } from "qrcode.react";
import { cn } from "@/lib/utils";

export function DocumentQr({
  value,
  size = 76,
  caption,
  className,
}: {
  value: string;
  size?: number;
  caption?: string;
  className?: string;
}) {
  return (
    <div className={cn("inline-flex flex-col items-center gap-1 print-break-avoid", className)}>
      <div className="rounded-sm border border-neutral-900 bg-white p-1.5">
        <QRCodeSVG
          value={value}
          size={size}
          level="M"
          bgColor="#ffffff"
          fgColor="#000000"
          marginSize={0}
        />
      </div>
      {caption ? (
        <span className="max-w-36 text-center text-[9px] leading-tight text-neutral-700">
          {caption}
        </span>
      ) : null}
    </div>
  );
}
