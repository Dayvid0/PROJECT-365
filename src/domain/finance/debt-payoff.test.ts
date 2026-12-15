import { describe, expect, it } from "vitest";
import { simulateDebtPayoff } from "./debt-payoff";
import type { FinanceDebt } from "./types";

function makeDebt(overrides: Partial<FinanceDebt> & { id: string; lender: string }): FinanceDebt {
  return {
    userId: "u1",
    originalAmount: 1000,
    outstandingBalance: 1000,
    totalPrincipalPaid: 0,
    totalInterestPaid: 0,
    interestRateBps: 0,
    loanDate: "2026-01-01",
    dueDate: null,
    status: "open",
    notes: null,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

describe("simulateDebtPayoff", () => {
  const startDate = new Date("2026-12-01T00:00:00Z");

  it("orders highest interest first for avalanche and smallest balance first for snowball", () => {
    const debts = [
      makeDebt({ id: "small", lender: "Friend", outstandingBalance: 500, interestRateBps: 0 }),
      makeDebt({ id: "high", lender: "Card", outstandingBalance: 2000, interestRateBps: 2400 }),
    ];

    const avalanche = simulateDebtPayoff(debts, { strategy: "avalanche", monthlyBudget: 500, startDate });
    const snowball = simulateDebtPayoff(debts, { strategy: "snowball", monthlyBudget: 500, startDate });

    expect(avalanche.items[0]!.debtId).toBe("high");
    expect(snowball.items[0]!.debtId).toBe("small");
    expect(avalanche.totalInterestProjected).toBeLessThan(snowball.totalInterestProjected);
    expect(avalanche.monthsToDebtFree).toBeGreaterThan(0);
    expect(avalanche.projectedDebtFreeDate).not.toBeNull();
  });

  it("handles zero open debts cleanly", () => {
    const res = simulateDebtPayoff(
      [makeDebt({ id: "paid", lender: "Old", outstandingBalance: 0, status: "settled" })],
      { strategy: "snowball", monthlyBudget: 500, startDate }
    );
    expect(res.monthsToDebtFree).toBe(0);
    expect(res.items).toEqual([]);
  });

  it("returns capped=true when budget cannot cover monthly interest", () => {
    const debts = [
      makeDebt({ id: "big", lender: "Loan", outstandingBalance: 100_000, interestRateBps: 3600 }),
    ];
    // Monthly interest is 3000, budget is 1000
    const res = simulateDebtPayoff(debts, { strategy: "avalanche", monthlyBudget: 1000, startDate });
    expect(res.capped).toBe(true);
    expect(res.monthsToDebtFree).toBeNull();
  });
});
