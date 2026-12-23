import { fromMinor, toMinor } from "./money";

export interface CashMovementItem {
  direction: "in" | "out";
  amount: string | number;
  transactionType: "opening" | "cash_payment" | "cash_refund" | "deposit" | "withdrawal" | "adjustment";
}

export interface CashShiftSummary {
  openingBalance: string;
  totalCashPayments: string;
  totalCashRefunds: string;
  totalDeposits: string;
  totalWithdrawals: string;
  totalAdjustmentsNet: string;
  expectedClosingBalance: string;
}

export function calculateCashShiftSummary(movements: CashMovementItem[]): CashShiftSummary {
  let opening = 0;
  let cashPayments = 0;
  let cashRefunds = 0;
  let deposits = 0;
  let withdrawals = 0;
  let adjustments = 0;

  for (const m of movements) {
    const amt = toMinor(m.amount);
    const signed = m.direction === "in" ? amt : -amt;
    switch (m.transactionType) {
      case "opening":
        opening += signed;
        break;
      case "cash_payment":
        cashPayments += amt;
        break;
      case "cash_refund":
        cashRefunds += amt;
        break;
      case "deposit":
        deposits += amt;
        break;
      case "withdrawal":
        withdrawals += amt;
        break;
      case "adjustment":
        adjustments += signed;
        break;
    }
  }

  const expected = opening + cashPayments - cashRefunds + deposits - withdrawals + adjustments;
  return {
    openingBalance: fromMinor(opening),
    totalCashPayments: fromMinor(cashPayments),
    totalCashRefunds: fromMinor(cashRefunds),
    totalDeposits: fromMinor(deposits),
    totalWithdrawals: fromMinor(withdrawals),
    totalAdjustmentsNet: fromMinor(adjustments),
    expectedClosingBalance: fromMinor(expected),
  };
}

export function evaluateCashDifference(params: {
  expectedBalance: string | number;
  actualBalance: string | number;
  approvalThreshold: string | number;
  alwaysRequireApproval: boolean;
}): {
  differenceAmount: string;
  absDifference: string;
  status: "balanced" | "over" | "short";
  requiresApproval: boolean;
} {
  const expectedMinor = toMinor(params.expectedBalance);
  const actualMinor = toMinor(params.actualBalance);
  const threshMinor = Math.max(0, toMinor(params.approvalThreshold));
  const diffMinor = actualMinor - expectedMinor;
  const absMinor = Math.abs(diffMinor);

  return {
    differenceAmount: fromMinor(diffMinor),
    absDifference: fromMinor(absMinor),
    status: diffMinor === 0 ? "balanced" : diffMinor > 0 ? "over" : "short",
    requiresApproval: params.alwaysRequireApproval || absMinor > threshMinor,
  };
}
