import * as React from "react";
import { useMutation } from "@tanstack/react-query";
import { Check, Copy, ExternalLink, Loader2, Mail, MessageCircle, Send } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  buildWhatsAppShareMessage,
  buildWhatsAppUrl,
  formatDocumentDate,
  formatDocumentMoney,
  localizeDocumentStatus,
  localizePaymentMethod,
  normalizeWhatsAppPhone,
  type PrintableInvoiceData,
  type PrintableMemberContacts,
  type PrintableReceiptData,
} from "@/features/finance/document-format";
import type { DocumentLocale, DocumentShareScope } from "@/features/finance/schemas";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { cn } from "@/lib/utils";
import { sendFinancialDocumentEmailFn } from "@/server/functions/finance-communications";

export interface SendDocumentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialChannel: "email" | "whatsapp";
  sourceType: "invoice" | "receipt";
  documentId: string;
  defaultLocale: DocumentLocale;
  memberContacts: PrintableMemberContacts;
  invoice?: PrintableInvoiceData | null;
  receipt?: PrintableReceiptData | null;
  /** Whether a linked receipt exists when sourceType === "invoice" */
  hasLinkedReceipt?: boolean;
  /** Whether a linked invoice exists when sourceType === "receipt" */
  hasLinkedInvoice?: boolean;
}

function buildFallbackWhatsAppSummary(params: {
  scope: DocumentShareScope;
  locale: DocumentLocale;
  invoice?: PrintableInvoiceData | null;
  receipt?: PrintableReceiptData | null;
  customNote?: string;
}): string {
  const { scope, locale, invoice, receipt, customNote } = params;
  // When only one full object is loaded on the client page (e.g. receipt summary on invoice page),
  // enrich the WhatsApp preview seamlessly with the linked summary numbers.
  if (invoice && !receipt && (scope === "receipt" || scope === "both")) {
    const isAr = locale === "ar";
    const base =
      scope === "both"
        ? buildWhatsAppShareMessage({ scope: "invoice", locale, invoice, customNote: undefined })
        : `*${invoice.seller.legalName || invoice.seller.organizationName}*\n──────────────\n${
            isAr ? `مرحبًا *${invoice.buyer.fullName}* (${invoice.buyer.memberNumber})،` : `Hello *${invoice.buyer.fullName}* (${invoice.buyer.memberNumber}),`
          }`;
    const linked = invoice.receipt;
    const extra: string[] = [];
    if (linked) {
      extra.push("");
      extra.push(isAr ? `🧾 *إيصال دفع:* ${linked.receiptNumber}` : `🧾 *Payment Receipt:* ${linked.receiptNumber}`);
      extra.push(
        isAr
          ? `• *المبلغ المستلم:* *${formatDocumentMoney(linked.amount ?? invoice.totalAmount, invoice.currencyCode, locale)}*`
          : `• *Amount Received:* *${formatDocumentMoney(linked.amount ?? invoice.totalAmount, invoice.currencyCode, locale)}*`,
      );
      extra.push(
        isAr
          ? `• طريقة الدفع: ${localizePaymentMethod(invoice.payment.methodCode, invoice.payment.methodName, locale)}`
          : `• Method: ${localizePaymentMethod(invoice.payment.methodCode, invoice.payment.methodName, locale)}`,
      );
      extra.push(
        isAr
          ? `• رقم الدفعة: ${invoice.payment.paymentNumber}`
          : `• Payment #: ${invoice.payment.paymentNumber}`,
      );
      extra.push(
        isAr
          ? `• الفاتورة المرتبطة: ${invoice.invoiceNumber}`
          : `• Related Invoice: ${invoice.invoiceNumber}`,
      );
    }
    if (customNote?.trim()) {
      extra.push("");
      extra.push(isAr ? `📝 *ملاحظة:* ${customNote.trim()}` : `📝 *Note:* ${customNote.trim()}`);
    }
    return [base, ...extra].join("\n");
  }

  if (receipt && !invoice && (scope === "invoice" || scope === "both")) {
    const isAr = locale === "ar";
    const base =
      scope === "both"
        ? buildWhatsAppShareMessage({ scope: "receipt", locale, receipt, customNote: undefined })
        : `*${receipt.seller.legalName || receipt.seller.organizationName}*\n──────────────\n${
            isAr ? `مرحبًا *${receipt.buyer.fullName}* (${receipt.buyer.memberNumber})،` : `Hello *${receipt.buyer.fullName}* (${receipt.buyer.memberNumber}),`
          }`;
    const inv = receipt.invoice;
    const extra: string[] = [];
    extra.push("");
    extra.push(isAr ? `📄 *فاتورة رسمية:* ${inv.invoiceNumber}` : `📄 *Official Invoice:* ${inv.invoiceNumber}`);
    if (inv.issueDate) {
      extra.push(
        isAr
          ? `• التاريخ: ${formatDocumentDate(inv.issueDate, locale, true)}`
          : `• Date: ${formatDocumentDate(inv.issueDate, locale, true)}`,
      );
    }
    if (inv.status) {
      extra.push(
        isAr
          ? `• الحالة: ${localizeDocumentStatus(inv.status, locale)}`
          : `• Status: ${localizeDocumentStatus(inv.status, locale)}`,
      );
    }
    if (inv.totalAmount) {
      extra.push(
        isAr
          ? `• *الإجمالي:* *${formatDocumentMoney(inv.totalAmount, inv.currencyCode ?? receipt.currencyCode, locale)}*`
          : `• *Total:* *${formatDocumentMoney(inv.totalAmount, inv.currencyCode ?? receipt.currencyCode, locale)}*`,
      );
    }
    if (customNote?.trim()) {
      extra.push("");
      extra.push(isAr ? `📝 *ملاحظة:* ${customNote.trim()}` : `📝 *Note:* ${customNote.trim()}`);
    }
    return [base, ...extra].join("\n");
  }

  return buildWhatsAppShareMessage({ scope, locale, invoice, receipt, customNote });
}

export function SendDocumentDialog({
  open,
  onOpenChange,
  initialChannel,
  sourceType,
  documentId,
  defaultLocale,
  memberContacts,
  invoice,
  receipt,
  hasLinkedReceipt = false,
  hasLinkedInvoice = false,
}: SendDocumentDialogProps) {
  const { t, locale: uiLocale } = useI18n();
  const [channel, setChannel] = React.useState<"email" | "whatsapp">(initialChannel);
  const [scope, setScope] = React.useState<DocumentShareScope>(sourceType);
  const [docLocale, setDocLocale] = React.useState<DocumentLocale>(defaultLocale);
  const [toEmail, setToEmail] = React.useState(memberContacts.email ?? "");
  const [phone, setPhone] = React.useState(
    memberContacts.whatsappPhone ?? memberContacts.primaryPhone ?? "",
  );
  const [customNote, setCustomNote] = React.useState("");
  const [copied, setCopied] = React.useState(false);

  const canSendInvoice = sourceType === "invoice" || hasLinkedInvoice;
  const canSendReceipt = sourceType === "receipt" || hasLinkedReceipt;
  const canSendBoth = canSendInvoice && canSendReceipt;

  React.useEffect(() => {
    if (open) {
      setChannel(initialChannel);
      setScope(sourceType);
      setDocLocale(defaultLocale);
      setToEmail(memberContacts.email ?? "");
      setPhone(memberContacts.whatsappPhone ?? memberContacts.primaryPhone ?? "");
      setCustomNote("");
      setCopied(false);
    }
  }, [
    open,
    initialChannel,
    sourceType,
    defaultLocale,
    memberContacts.email,
    memberContacts.whatsappPhone,
    memberContacts.primaryPhone,
  ]);

  const emailMutation = useMutation({
    mutationFn: () =>
      sendFinancialDocumentEmailFn({
        data: {
          sourceType,
          documentId,
          scope,
          toEmail: toEmail.trim(),
          locale: docLocale,
          ...(customNote.trim() ? { customNote: customNote.trim() } : {}),
        },
      }),
    onSuccess: () => {
      toast.success(
        t("finance.doc.share.emailSentToast", "Document email sent successfully."),
      );
      onOpenChange(false);
    },
    onError: (err) => {
      toast.error(getLocalizedErrorMessage(err, uiLocale));
    },
  });

  const whatsAppMessage = React.useMemo(
    () =>
      buildFallbackWhatsAppSummary({
        scope,
        locale: docLocale,
        invoice,
        receipt,
        customNote,
      }),
    [scope, docLocale, invoice, receipt, customNote],
  );

  const normalizedPhone = normalizeWhatsAppPhone(phone);
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail.trim());

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(whatsAppMessage);
      setCopied(true);
      toast.success(t("finance.doc.share.copiedToast", "Message copied to clipboard."));
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t("finance.doc.share.copyFailed", "Unable to copy message."));
    }
  };

  const handleOpenWhatsApp = () => {
    const url = buildWhatsAppUrl(phone, whatsAppMessage);
    if (!url) {
      toast.error(
        t("finance.doc.share.invalidPhone", "Enter a valid phone number with country code."),
      );
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const scopeOptions: Array<{ value: DocumentShareScope; label: string; enabled: boolean }> = [
    {
      value: "invoice",
      label: t("finance.doc.share.scope.invoice", "Invoice only"),
      enabled: canSendInvoice,
    },
    {
      value: "receipt",
      label: t("finance.doc.share.scope.receipt", "Receipt only"),
      enabled: canSendReceipt,
    },
    {
      value: "both",
      label: t("finance.doc.share.scope.both", "Invoice + Receipt"),
      enabled: canSendBoth,
    },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg print:hidden">
        <DialogHeader>
          <DialogTitle>
            {t("finance.doc.share.dialogTitle", "Send Document Details")}
          </DialogTitle>
          <DialogDescription>
            {t(
              "finance.doc.share.dialogDescription",
              "Share the invoice, payment receipt, or both via Email or WhatsApp.",
            )}
          </DialogDescription>
        </DialogHeader>

        {/* Shared options: Scope + Document Language */}
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>{t("finance.doc.share.whatToSend", "What to send")}</Label>
            <div className="grid grid-cols-3 gap-2">
              {scopeOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={!opt.enabled}
                  onClick={() => setScope(opt.value)}
                  className={cn(
                    "rounded-md border px-2 py-2 text-xs font-medium transition-colors",
                    scope === opt.value
                      ? "border-primary bg-primary text-primary-foreground"
                      : "bg-background hover:bg-muted",
                    !opt.enabled && "cursor-not-allowed opacity-40 hover:bg-background",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>{t("finance.doc.languageLabel", "Document Language")}</Label>
            <div className="grid grid-cols-2 gap-2">
              {(["ar", "en"] as const).map((loc) => (
                <button
                  key={loc}
                  type="button"
                  onClick={() => setDocLocale(loc)}
                  className={cn(
                    "rounded-md border px-3 py-1.5 text-xs font-medium transition-colors",
                    docLocale === loc
                      ? "border-primary bg-primary/10 text-primary"
                      : "bg-background hover:bg-muted",
                  )}
                >
                  {loc === "ar" ? "العربية (Arabic)" : "English"}
                </button>
              ))}
            </div>
          </div>
        </div>

        <Tabs
          value={channel}
          onValueChange={(v) => setChannel(v as "email" | "whatsapp")}
          className="mt-1"
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="email" className="gap-1.5">
              <Mail className="size-3.5" aria-hidden="true" />
              {t("finance.doc.sendEmail", "Email")}
            </TabsTrigger>
            <TabsTrigger value="whatsapp" className="gap-1.5">
              <MessageCircle className="size-3.5" aria-hidden="true" />
              {t("finance.doc.sendWhatsApp", "WhatsApp")}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="email" className="space-y-3 pt-2">
            <div className="space-y-1.5">
              <Label htmlFor="share-email-input">
                {t("finance.doc.share.recipientEmail", "Recipient Email *")}
              </Label>
              <Input
                id="share-email-input"
                type="email"
                dir="ltr"
                placeholder="member@example.com"
                value={toEmail}
                onChange={(e) => setToEmail(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="share-email-note">
                {t("finance.doc.share.customNote", "Optional Note")}
              </Label>
              <Textarea
                id="share-email-note"
                rows={2}
                maxLength={500}
                placeholder={t(
                  "finance.doc.share.customNotePlaceholder",
                  "Thank you for your membership!",
                )}
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
              />
            </div>

            <DialogFooter className="gap-2 pt-2">
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                {t("finance.common.cancel", "Cancel")}
              </Button>
              <Button
                disabled={!emailValid || emailMutation.isPending}
                onClick={() => emailMutation.mutate()}
              >
                {emailMutation.isPending ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="size-4" aria-hidden="true" />
                )}
                {t("finance.doc.share.sendEmailBtn", "Send Email")}
              </Button>
            </DialogFooter>
          </TabsContent>

          <TabsContent value="whatsapp" className="space-y-3 pt-2">
            <div className="space-y-1.5">
              <Label htmlFor="share-wa-phone">
                {t("finance.doc.share.whatsappPhone", "WhatsApp Phone *")}
              </Label>
              <Input
                id="share-wa-phone"
                type="tel"
                dir="ltr"
                placeholder="+2011XXXXXXXX"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
              {normalizedPhone ? (
                <p className="text-[11px] text-muted-foreground" dir="ltr">
                  wa.me/{normalizedPhone}
                </p>
              ) : phone.trim() ? (
                <p className="text-[11px] text-destructive">
                  {t("finance.doc.share.invalidPhone", "Enter a valid phone number with country code.")}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="share-wa-note">
                {t("finance.doc.share.customNote", "Optional Note")}
              </Label>
              <Textarea
                id="share-wa-note"
                rows={2}
                maxLength={500}
                placeholder={t(
                  "finance.doc.share.customNotePlaceholder",
                  "Thank you for your membership!",
                )}
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label>{t("finance.doc.share.preview", "Message Preview")}</Label>
                <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={handleCopyText}>
                  {copied ? (
                    <Check className="size-3.5" aria-hidden="true" />
                  ) : (
                    <Copy className="size-3.5" aria-hidden="true" />
                  )}
                  {copied
                    ? t("finance.doc.share.copiedBtn", "Copied")
                    : t("finance.doc.share.copyBtn", "Copy")}
                </Button>
              </div>
              <pre
                dir={docLocale === "ar" ? "rtl" : "ltr"}
                className="max-h-44 overflow-auto rounded-md border bg-muted/40 p-3 font-sans text-xs leading-relaxed whitespace-pre-wrap"
              >
                {whatsAppMessage}
              </pre>
            </div>

            <DialogFooter className="gap-2 pt-2">
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                {t("finance.common.cancel", "Cancel")}
              </Button>
              <Button disabled={!normalizedPhone} onClick={handleOpenWhatsApp}>
                <ExternalLink className="size-4" aria-hidden="true" />
                {t("finance.doc.share.openWhatsAppBtn", "Open WhatsApp")}
              </Button>
            </DialogFooter>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
