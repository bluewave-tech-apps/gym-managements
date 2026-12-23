import { describe, expect, it } from "vitest";
import {
  CASH_SHIFT_TRANSITIONS,
  INVOICE_TRANSITIONS,
  PAYMENT_TRANSITIONS,
  REFUND_REQUEST_TRANSITIONS,
  assertTransition,
  canIssueDocumentsForPayment,
  canTransition,
} from "../state-machines";

describe("finance state machines", () => {
  it("only allows document issuance for completed payments", () => {
    expect(canIssueDocumentsForPayment("completed")).toBe(true);
    expect(canIssueDocumentsForPayment("pending")).toBe(false);
    expect(canIssueDocumentsForPayment("awaiting_verification")).toBe(false);
    expect(canIssueDocumentsForPayment("rejected")).toBe(false);
    expect(canIssueDocumentsForPayment("failed")).toBe(false);
  });

  it("enforces payment transitions", () => {
    expect(canTransition(PAYMENT_TRANSITIONS, "awaiting_verification", "completed")).toBe(true);
    expect(canTransition(PAYMENT_TRANSITIONS, "awaiting_verification", "rejected")).toBe(true);
    expect(canTransition(PAYMENT_TRANSITIONS, "rejected", "completed")).toBe(false);
    expect(() => assertTransition("payment", PAYMENT_TRANSITIONS, "refunded", "completed")).toThrow();
  });

  it("enforces invoice, refund request, and cash shift transitions", () => {
    expect(canTransition(INVOICE_TRANSITIONS, "issued", "partially_refunded")).toBe(true);
    expect(canTransition(INVOICE_TRANSITIONS, "voided", "refunded")).toBe(false);
    expect(canTransition(REFUND_REQUEST_TRANSITIONS, "pending_approval", "approved")).toBe(true);
    expect(canTransition(REFUND_REQUEST_TRANSITIONS, "processed", "rejected")).toBe(false);
    expect(canTransition(CASH_SHIFT_TRANSITIONS, "open", "pending_reconciliation")).toBe(true);
    expect(canTransition(CASH_SHIFT_TRANSITIONS, "closed", "open")).toBe(false);
  });
});
