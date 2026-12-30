import { describe, expect, it } from "vitest";
import { buildDocumentEmailContent } from "@/server/finance/document-email-templates";
import type { PrintableInvoiceData, PrintableReceiptData } from "@/features/finance/document-format";

const seller = {
  organizationName: "Iron Club",
  legalName: 'Iron Club <script>alert("xss")</script>',
  logoUrl: null,
  orgPhone: "+201000000000",
  orgEmail: "billing@ironclub.eg",
  branchName: "Downtown",
  branchCode: "DT-1",
  branchAddress: "10 Nile St",
  branchPhone: "+201000000001",
  branchEmail: "dt@ironclub.eg",
  taxRegistrationNumber: "999-888-777",
  taxOfficeCode: "CAIRO-1",
};

const buyer = {
  fullName: "Nour Mando",
  memberNumber: "MEM-000001",
  primaryPhone: "+201124748078",
  email: "nour@example.com",
};

const invoice: PrintableInvoiceData = {
  id: "inv-1",
  invoiceNumber: "INV-2026-000001",
  status: "issued",
  issueDate: "2026-12-30T19:40:00.000Z",
  currencyCode: "EGP",
  subtotalAmount: "350.00",
  discountAmount: "0.00",
  taxAmount: "42.98",
  totalAmount: "350.00",
  taxInclusive: true,
  seller,
  buyer,
  subscription: {
    subscriptionNumber: "SUB-001",
    planName: "Gold Monthly",
    planCode: "GOLD",
    startDate: "2026-12-30",
    endDate: "2027-01-30",
    durationLabel: "1 month",
  },
  payment: {
    id: "pay-1",
    paymentNumber: "PAY-001",
    status: "completed",
    methodCode: "cash",
    methodName: "Cash",
    transactionReference: null,
    paymentDate: "2026-12-30T19:40:00.000Z",
  },
  receipt: { id: "rcp-1", receiptNumber: "RCP-2026-000001" },
  issuedByName: "Ahmed Admin",
  voidedByName: null,
  voidedAt: null,
  voidReason: null,
  items: [
    {
      id: "it-1",
      lineNumber: 1,
      itemType: "subscription",
      description: 'Gold <b>Plan</b>',
      quantity: "1.00",
      unitPrice: "350.00",
      discountAmount: "0.00",
      taxRatePercent: "14.00",
      taxAmount: "42.98",
      lineTotal: "350.00",
      metadata: { startDate: "2026-12-30", endDate: "2027-01-30" },
    },
  ],
  creditNotes: [],
  einvoiceQrData: null,
};

const receipt: PrintableReceiptData = {
  id: "rcp-1",
  receiptNumber: "RCP-2026-000001",
  status: "completed",
  amount: "350.00",
  currencyCode: "EGP",
  paymentMethodCode: "cash",
  paymentMethodName: "Cash",
  transactionReference: "TX-123",
  paymentDate: "2026-12-30T19:40:00.000Z",
  issuedAt: "2026-12-30T19:40:00.000Z",
  receivedByName: "Ahmed Admin",
  confirmedByName: "Ahmed Admin",
  seller,
  buyer,
  subscription: invoice.subscription,
  payment: { id: "pay-1", paymentNumber: "PAY-001", status: "completed" },
  invoice: { id: "inv-1", invoiceNumber: "INV-2026-000001" },
  einvoiceQrData: null,
};

describe("document-email-templates", () => {
  it("renders RTL Arabic email for both documents and escapes untrusted HTML", () => {
    const built = buildDocumentEmailContent({
      scope: "both",
      locale: "ar",
      invoice,
      receipt,
      customNote: '<img src=x onerror="alert(1)"> شكرًا',
    });

    expect(built.html).toContain('lang="ar" dir="rtl"');
    expect(built.html).toContain("INV-2026-000001");
    expect(built.html).toContain("RCP-2026-000001");
    expect(built.html).toContain("350.00 ج.م");
    expect(built.html).toContain("نقدي");
    expect(built.html).toContain("999-888-777");
    expect(built.html).not.toContain("<script>");
    expect(built.html).not.toContain("<img src=x");
    expect(built.html).toContain("&lt;script&gt;");
    expect(built.text).toContain("INV-2026-000001");
    expect(built.text).toContain("RCP-2026-000001");
  });

  it("renders LTR English email scoped to invoice only", () => {
    const built = buildDocumentEmailContent({
      scope: "invoice",
      locale: "en",
      invoice,
      receipt,
    });

    expect(built.html).toContain('lang="en" dir="ltr"');
    expect(built.subject).toContain("INV-2026-000001");
    expect(built.subject).not.toContain("RCP-2026-000001");
    expect(built.html).toContain("350.00 EGP");
    expect(built.html).not.toContain("TX-123");
  });

  it("renders LTR English email scoped to receipt only", () => {
    const built = buildDocumentEmailContent({
      scope: "receipt",
      locale: "en",
      invoice,
      receipt,
    });

    expect(built.subject).toContain("RCP-2026-000001");
    expect(built.html).toContain("PAYMENT RECEIPT");
    expect(built.html).toContain("TX-123");
    expect(built.html).not.toContain("OFFICIAL INVOICE");
  });
});
