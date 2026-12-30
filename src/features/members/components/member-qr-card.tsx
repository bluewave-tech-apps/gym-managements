import { Printer, QrCode, Copy, Check } from "lucide-react";
import * as React from "react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useI18n } from "@/lib/i18n";

export function MemberQrCardDialog({
  open,
  onOpenChange,
  memberName,
  memberNumber,
  branchName,
  rawToken,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  memberName: string;
  memberNumber: string;
  branchName: string | null;
  rawToken: string;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = React.useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(rawToken);
    setCopied(true);
    toast.success(t("members.qr.tokenCopied"));
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md print:border-0 print:shadow-none">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <QrCode className="size-5" aria-hidden="true" />
            {t("members.qr.card")}
          </DialogTitle>
          <DialogDescription>{t("members.qr.saveNotice")}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-4 rounded-xl border bg-card p-6 text-center print:border-2">
          <div className="rounded-lg bg-white p-3 shadow-xs">
            <QRCodeSVG value={rawToken} size={184} level="M" includeMargin={false} />
          </div>
          <div className="space-y-1">
            <p className="text-lg font-semibold">{memberName}</p>
            <p className="font-mono text-sm text-muted-foreground" dir="ltr">
              {memberNumber}
            </p>
            {branchName ? (
              <p className="text-xs text-muted-foreground">{branchName}</p>
            ) : null}
          </div>
        </div>

        <Alert variant="warning" className="print:hidden">
          <AlertTitle>{t("members.qr.oneTimeDisplay")}</AlertTitle>
          <AlertDescription className="flex items-center justify-between gap-2">
            <span className="truncate font-mono text-xs" dir="ltr">
              {rawToken}
            </span>
            <Button
              variant="outline"
              size="icon-sm"
              onClick={handleCopy}
              aria-label={t("members.qr.copyToken")}
            >
              {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            </Button>
          </AlertDescription>
        </Alert>

        <DialogFooter className="print:hidden">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.close")}
          </Button>
          <Button onClick={() => window.print()}>
            <Printer className="size-4" aria-hidden="true" />
            {t("members.qr.print")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
