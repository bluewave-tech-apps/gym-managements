import { describe, expect, it } from "vitest";
import { calculateCashShiftSummary, evaluateCashDifference } from "../cash";

describe("cash shift calculations", () => {
  it("computes expected closing balance accurately across all movement types", () => {
    const summary = calculateCashShiftSummary([
      { transactionType: "opening", direction: "in", amount: "500.00" },
      { transactionType: "cash_payment", direction: "in", amount: "1200.50" },
      { transactionType: "cash_refund", direction: "out", amount: "200.25" },
      { transactionType: "deposit", direction: "in", amount: "100.00" },
      { transactionType: "withdrawal", direction: "out", amount: "50.00" },
      { transactionType: "adjustment", direction: "out", amount: "10.25" },
    ]);
    expect(summary.openingBalance).toBe("500.00");
    expect(summary.totalCashPayments).toBe("1200.50");
    expect(summary.totalCashRefunds).toBe("200.25");
    expect(summary.totalDeposits).toBe("100.00");
    expect(summary.totalWithdrawals).toBe("50.00");
    expect(summary.totalAdjustmentsNet).toBe("-10.25");
    expect(summary.expectedClosingBalance).toBe("1540.00");
  });

  it("evaluates cash discrepancy threshold and always-require-approval policy", () => {
    expect(
      evaluateCashDifference({
        expectedBalance: "1000.00",
        actualBalance: "995.00",
        approvalThreshold: "10.00",
        alwaysRequireApproval: false,
      }),
    ).toEqual({
      differenceAmount: "-5.00",
      absDifference: "5.00",
      status: "short",
      requiresApproval: false,
    });

    expect(
      evaluateCashDifference({
        expectedBalance: "1000.00",
        actualBalance: "1025.00",
        approvalThreshold: "10.00",
        alwaysRequireApproval: false,
      }),
    ).toEqual({
      differenceAmount: "25.00",
      absDifference: "25.00",
      status: "over",
      requiresApproval: true,
    });

    expect(
      evaluateCashDifference({
        expectedBalance: "1000.00",
        actualBalance: "1000.00",
        approvalThreshold: "100.00",
        alwaysRequireApproval: true,
      }).requiresApproval,
    ).toBe(true);
  });
});
