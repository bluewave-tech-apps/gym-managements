import { Mail, MessageCircle, Printer, ReceiptText, FileText, Languages } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DocumentLocale, DocumentPaperSize } from "@/features/finance/schemas";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface DocumentToolbarProps {
  paperSize: DocumentPaperSize;
  onPaperSizeChange: (size: DocumentPaperSize) => void;
  docLocale: DocumentLocale;
  onDocLocaleChange: (locale: DocumentLocale) => void;
  onPrint: () => void;
  isPrinting?: boolean;
  onShareWhatsApp: () => void;
  onShareEmail: () => void;
}

const PAPER_SIZES: Array<{ value: DocumentPaperSize; labelKey: string; fallback: string }> = [
  { value: "80mm", labelKey: "finance.doc.size.80mm", fallback: "80mm" },
  { value: "a5", labelKey: "finance.doc.size.a5", fallback: "A5" },
  { value: "a4", labelKey: "finance.doc.size.a4", fallback: "A4" },
];

export function DocumentToolbar({
  paperSize,
  onPaperSizeChange,
  docLocale,
  onDocLocaleChange,
  onPrint,
  isPrinting = false,
  onShareWhatsApp,
  onShareEmail,
}: DocumentToolbarProps) {
  const { t } = useI18n();

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3 shadow-xs print:hidden">
      <div className="flex flex-wrap items-center gap-3">
        {/* Paper size selector */}
        <div
          className="flex items-center gap-1 rounded-md border bg-muted/40 p-1"
          role="group"
          aria-label={t("finance.doc.paperSizeLabel", "Paper Size")}
        >
          {PAPER_SIZES.map((item) => {
            const active = paperSize === item.value;
            return (
              <button
                key={item.value}
                type="button"
                aria-pressed={active}
                onClick={() => onPaperSizeChange(item.value)}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium transition-colors",
                  active
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item.value === "80mm" ? (
                  <ReceiptText className="size-3.5" aria-hidden="true" />
                ) : (
                  <FileText className="size-3.5" aria-hidden="true" />
                )}
                <span>{t(item.labelKey, item.fallback)}</span>
              </button>
            );
          })}
        </div>

        {/* Document language toggle (independent of app UI language) */}
        <div
          className="flex items-center gap-1 rounded-md border bg-muted/40 p-1"
          role="group"
          aria-label={t("finance.doc.languageLabel", "Document Language")}
        >
          <Languages className="mx-1 size-3.5 text-muted-foreground" aria-hidden="true" />
          {(["ar", "en"] as const).map((loc) => {
            const active = docLocale === loc;
            return (
              <button
                key={loc}
                type="button"
                aria-pressed={active}
                onClick={() => onDocLocaleChange(loc)}
                className={cn(
                  "inline-flex h-8 items-center rounded-sm px-2.5 text-xs font-medium transition-colors",
                  active
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {loc === "ar" ? "العربية" : "English"}
              </button>
            );
          })}
        </div>
      </div>

      {/* Print & Share actions */}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={onShareWhatsApp}>
          <MessageCircle className="size-4" aria-hidden="true" />
          {t("finance.doc.sendWhatsApp", "WhatsApp")}
        </Button>
        <Button size="sm" variant="outline" onClick={onShareEmail}>
          <Mail className="size-4" aria-hidden="true" />
          {t("finance.doc.sendEmail", "Email")}
        </Button>
        <Button size="sm" onClick={onPrint} disabled={isPrinting}>
          <Printer className="size-4" aria-hidden="true" />
          {t("finance.doc.printSavePdf", "Print / Save PDF")}
        </Button>
      </div>
    </div>
  );
}
