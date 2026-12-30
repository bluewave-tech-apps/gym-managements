import { describe, expect, it } from "vitest";
import {
  amountToWords,
  buildVerificationQrPayload,
  buildWhatsAppShareMessage,
  buildWhatsAppUrl,
  formatDocumentMoney,
  localizePaymentMethod,
  normalizeWhatsAppPhone,
  type PrintableInvoiceData,
  type PrintableReceiptData,
} from "@/features/finance/document-format";

const sampleSeller = {
  organizationName: "Default Gym",
  legalName: "Default Gym LLC",
  logoUrl: null,
  orgPhone: "+201000000000",
  orgEmail: "billing@defaultgym.com",
  branchName: "Downtown Suez",
  branchCode: "DOWNTOWN",
  branchAddress: "12 El Geish St, Suez",
  branchPhone: "+201000000001",
  branchEmail: "downtown@defaultgym.com",
  taxRegistrationNumber: "123-456-789",
  taxOfficeCode: "SUEZ-01",
};

const sampleBuyer = {
  fullName: "nour mando",
  memberNumber: "MEM-000001",
  primaryPhone: "+201124748078",
  email: "nourmandodev@gmail.com",
};

const sampleSub = {
  subscriptionNumber: "SUB-202612-90E2936B",
  planName: "Normal plan",
  planCode: "NORMAL",
  startDate: "2026-12-30",
  endDate: "2027-01-30",
  durationLabel: "1 month",
};

const sampleInvoice: PrintableInvoiceData = {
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
  seller: sampleSeller,
  buyer: sampleBuyer,
  subscription: sampleSub,
  payment: {
    id: "pay-1",
    paymentNumber: "PAY-2026-000001",
    status: "completed",
    methodCode: "cash",
    methodName: "Cash",
    transactionReference: null,
    paymentDate: "2026-12-30T19:40:00.000Z",
  },
  receipt: { id: "rcp-1", receiptNumber: "RCP-2026-000001" },
  issuedByName: "Ahmed Super Admin",
  voidedByName: null,
  voidedAt: null,
  voidReason: null,
  items: [
    {
      id: "item-1",
      lineNumber: 1,
      itemType: "subscription",
      description: "Normal plan (SUB-202612-90E2936B)",
      quantity: "1.00",
      unitPrice: "350.00",
      discountAmount: "0.00",
      taxRatePercent: "14.00",
      taxAmount: "42.98",
      lineTotal: "350.00",
      metadata: { planCode: "NORMAL", startDate: "2026-12-30", endDate: "2027-01-30" },
    },
  ],
  creditNotes: [],
  einvoiceQrData: null,
};

const sampleReceipt: PrintableReceiptData = {
  id: "rcp-1",
  receiptNumber: "RCP-2026-000001",
  status: "completed",
  amount: "350.00",
  currencyCode: "EGP",
  paymentMethodCode: "cash",
  paymentMethodName: "Cash",
  transactionReference: null,
  paymentDate: "2026-12-30T19:40:00.000Z",
  issuedAt: "2026-12-30T19:40:00.000Z",
  receivedByName: "Ahmed Super Admin",
  confirmedByName: "Ahmed Super Admin",
  seller: sampleSeller,
  buyer: sampleBuyer,
  subscription: sampleSub,
  payment: { id: "pay-1", paymentNumber: "PAY-2026-000001", status: "completed" },
  invoice: { id: "inv-1", invoiceNumber: "INV-2026-000001" },
  einvoiceQrData: null,
};

describe("document-format", () => {
  it("formats money cleanly in EN and AR with Western digits and no trailing dot", () => {
    expect(formatDocumentMoney("350.00", "EGP", "en")).toBe("350.00 EGP");
    expect(formatDocumentMoney("350.00", "EGP", "ar")).toBe("350.00 ج.م");
    expect(formatDocumentMoney("-0.00", "EGP", "ar")).toBe("0.00 ج.م");
    expect(formatDocumentMoney("-50.5", "EGP", "en")).toBe("-50.50 EGP");
    expect(formatDocumentMoney("1250", "SAR", "ar")).toBe("1,250.00 ر.س");
    expect(formatDocumentMoney("20", "USD", "en", { showPositiveSign: true })).toBe("+20.00 USD");
  });

  it("localizes payment methods cleanly", () => {
    expect(localizePaymentMethod("cash", "Cash", "ar")).toBe("نقدي");
    expect(localizePaymentMethod("cash", "Cash", "en")).toBe("Cash");
    expect(localizePaymentMethod("bank_transfer", "Bank Transfer", "ar")).toBe("تحويل بنكي");
    expect(localizePaymentMethod(null, "InstaPay", "ar")).toBe("إنستاباي");
    expect(localizePaymentMethod("custom_x", "Custom Method", "en")).toBe("Custom Method");
  });

  it("converts amounts to words in EN and AR", () => {
    expect(amountToWords("350.00", "EGP", "en")).toBe(
      "Three hundred fifty Egyptian pounds only",
    );
    expect(amountToWords("350.00", "EGP", "ar")).toBe(
      "ثلاثمائة وخمسون جنيهًا مصريًا لا غير",
    );
    expect(amountToWords("105.25", "EGP", "en")).toBe(
      "One hundred five Egyptian pounds and twenty-five piasters only",
    );
    expect(amountToWords("0", "USD", "en")).toBe("Zero US dollars only");
  });

  it("builds zero-PII verification QR payload and respects e-invoice QR", () => {
    const fallback = buildVerificationQrPayload({
      documentNumber: "INV-2026-000001",
      issueDate: "2026-12-30T19:40:00.000Z",
      amount: "350.00",
      currencyCode: "EGP",
      status: "issued",
    });
    expect(fallback).toBe("DOC:INV-2026-000001|DATE:2026-12-30|AMT:350.00|CUR:EGP|STATUS:ISSUED");
    expect(fallback).not.toContain("@");
    expect(fallback).not.toContain("+20");

    const einvoice = buildVerificationQrPayload({
      einvoiceQrData: "ETA_QR_PAYLOAD_123",
      documentNumber: "INV-2026-000001",
      issueDate: "2026-12-30T19:40:00.000Z",
      amount: "350.00",
      currencyCode: "EGP",
      status: "issued",
    });
    expect(einvoice).toBe("ETA_QR_PAYLOAD_123");
  });

  it("normalizes WhatsApp phones including Egyptian local numbers", () => {
    expect(normalizeWhatsAppPhone("01124748078")).toBe("201124748078");
    expect(normalizeWhatsAppPhone("+20 112 474 8078")).toBe("201124748078");
    expect(normalizeWhatsAppPhone("00201000000000")).toBe("201000000000");
    expect(normalizeWhatsAppPhone("123")).toBeNull();
  });

  it("builds bilingual WhatsApp messages and wa.me URL for invoice, receipt, and both", () => {
    const arBoth = buildWhatsAppShareMessage({
      scope: "both",
      locale: "ar",
      invoice: sampleInvoice,
      receipt: sampleReceipt,
      customNote: "شكرًا لاشتراكك",
    });
    expect(arBoth).toContain("INV-2026-000001");
    expect(arBoth).toContain("RCP-2026-000001");
    expect(arBoth).toContain("350.00 ج.م");
    expect(arBoth).toContain("نقدي");
    expect(arBoth).toContain("شكرًا لاشتراكك");

    const enInv = buildWhatsAppShareMessage({
      scope: "invoice",
      locale: "en",
      invoice: sampleInvoice,
    });
    expect(enInv).toContain("INV-2026-000001");
    expect(enInv).not.toContain("RCP-2026-000001");
    expect(enInv).toContain("350.00 EGP");

    const url = buildWhatsAppUrl("01124748078", enInv);
    expect(url).toMatch(/^https:\/\/wa\.me\/201124748078\?text=/);
  });
});
