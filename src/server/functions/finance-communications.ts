import { createServerFn } from "@tanstack/react-start";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent } from "@/server/lib/audit";
import { enforceRateLimitAsync, RATE_LIMITS } from "@/server/lib/rate-limit";
import { buildDocumentEmailContent } from "@/server/finance/document-email-templates";
import { loadPrintableInvoice, loadPrintableReceipt } from "@/server/finance/document-loaders";
import { sendEdgeEmail } from "@/server/finance/email-client";
import { sendDocumentEmailSchema } from "@/features/finance/schemas";
import type { PrintableInvoiceData, PrintableReceiptData } from "@/features/finance/document-format";

function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  if (!domain) return "***";
  const visible = local.slice(0, 2);
  return `${visible}***@${domain}`;
}

export const sendFinancialDocumentEmailFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => sendDocumentEmailSchema.parse(input))
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    await enforceRateLimitAsync(`doc_email:${session.userId}`, RATE_LIMITS.documentEmail);
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    let invoice: PrintableInvoiceData | null = null;
    let receipt: PrintableReceiptData | null = null;
    let branchId: string;
    let replyTo: string | undefined;

    if (data.sourceType === "invoice") {
      const loadedInv = await loadPrintableInvoice(prisma, orgId, data.documentId);
      if (!loadedInv) throw AppError.notFound("Invoice");
      branchId = loadedInv.branchId;
      await requirePermission(session, orgId, "invoices.view_details", branchId);
      invoice = loadedInv.printable;
      replyTo =
        loadedInv.printable.seller.branchEmail ??
        loadedInv.printable.seller.orgEmail ??
        undefined;

      if (data.scope === "receipt" || data.scope === "both") {
        if (!loadedInv.printable.receipt) {
          throw AppError.validation("No payment receipt is linked to this invoice.");
        }
        await requirePermission(session, orgId, "receipts.view_details", branchId);
        const loadedRcp = await loadPrintableReceipt(prisma, orgId, loadedInv.printable.receipt.id);
        if (!loadedRcp) throw AppError.notFound("Payment receipt");
        receipt = loadedRcp.printable;
      }
    } else {
      const loadedRcp = await loadPrintableReceipt(prisma, orgId, data.documentId);
      if (!loadedRcp) throw AppError.notFound("Payment receipt");
      branchId = loadedRcp.branchId;
      await requirePermission(session, orgId, "receipts.view_details", branchId);
      receipt = loadedRcp.printable;
      replyTo =
        loadedRcp.printable.seller.branchEmail ??
        loadedRcp.printable.seller.orgEmail ??
        undefined;

      if (data.scope === "invoice" || data.scope === "both") {
        await requirePermission(session, orgId, "invoices.view_details", branchId);
        const loadedInv = await loadPrintableInvoice(prisma, orgId, loadedRcp.printable.invoice.id);
        if (!loadedInv) throw AppError.notFound("Invoice");
        invoice = loadedInv.printable;
      }
    }

    const emailContent = buildDocumentEmailContent({
      scope: data.scope,
      locale: data.locale,
      invoice,
      receipt,
      customNote: data.customNote,
    });

    const result = await sendEdgeEmail({
      to: data.toEmail,
      subject: emailContent.subject,
      html: emailContent.html,
      text: emailContent.text,
      fromName: emailContent.fromName,
      replyTo,
    });

    await logAuditEvent({
      organizationId: orgId,
      branchId,
      actorUserId: session.userId,
      action: "finance.document_emailed",
      entityType: data.sourceType,
      entityId: data.documentId,
      changes: [
        { fieldName: "scope", newValue: data.scope },
        { fieldName: "locale", newValue: data.locale },
        { fieldName: "recipient", newValue: maskEmail(data.toEmail) },
        { fieldName: "message_id", newValue: result.messageId },
      ],
      ...meta,
    });

    return {
      ok: true as const,
      messageId: result.messageId,
      scope: data.scope,
      locale: data.locale,
    };
  });
