/**
 * Debt payoff simulator (Snowball vs. Avalanche vs. Custom order).
 * Pure domain math over recorded open debts — never alters ledger balances.
 */
import { addMonths, format } from "date-fns";
import type { FinanceDebt } from "./types";

export type DebtPayoffStrategy = "avalanche" | "snowball" | "custom";

export interface DebtPayoffPlanItem {
  debtId: string;
  lender: string;
  startingBalance: number;
  interestRateBps: number;
  payoffMonth: number | null;
  projectedPayoffDate: string | null;
  totalInterestPaid: number;
}

export interface DebtPayoffSchedulePoint {
  month: number;
  label: string;
  remainingBalance: number;
}

export interface DebtPayoffSimulation {
  strategy: DebtPayoffStrategy;
  monthlyBudget: number;
  totalStartingDebt: number;
  monthsToDebtFree: number | null;
  projectedDebtFreeDate: string | null;
  totalInterestProjected: number;
  items: DebtPayoffPlanItem[];
  timeline: DebtPayoffSchedulePoint[];
  capped: boolean;
}

const MAX_MONTHS = 120; // 10-year simulation ceiling

export function simulateDebtPayoff(
  debts: FinanceDebt[],
  options: {
    strategy: DebtPayoffStrategy;
    monthlyBudget: number;
    startDate?: Date;
  }
): DebtPayoffSimulation {
  const startDate = options.startDate ?? new Date();
  const openDebts = debts.filter((d) => d.status !== "settled" && d.outstandingBalance > 0);
  const totalStartingDebt = openDebts.reduce((sum, d) => sum + d.outstandingBalance, 0);
  const monthlyBudget = Math.max(0, Math.round(options.monthlyBudget));

  if (openDebts.length === 0) {
    return {
      strategy: options.strategy,
      monthlyBudget,
      totalStartingDebt: 0,
      monthsToDebtFree: 0,
      projectedDebtFreeDate: format(startDate, "yyyy-MM-dd"),
      totalInterestProjected: 0,
      items: [],
      timeline: [{ month: 0, label: format(startDate, "MMM yyyy"), remainingBalance: 0 }],
      capped: false,
    };
  }

  const ordered = [...openDebts].sort((a, b) => {
    if (options.strategy === "avalanche") {
      return b.interestRateBps - a.interestRateBps || a.outstandingBalance - b.outstandingBalance;
    }
    if (options.strategy === "snowball") {
      return a.outstandingBalance - b.outstandingBalance || b.interestRateBps - a.interestRateBps;
    }
    // Custom: respect due date if present, otherwise existing order
    if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
    if (a.dueDate) return -1;
    if (b.dueDate) return 1;
    return 0;
  });

  if (monthlyBudget <= 0) {
    return {
      strategy: options.strategy,
      monthlyBudget: 0,
      totalStartingDebt,
      monthsToDebtFree: null,
      projectedDebtFreeDate: null,
      totalInterestProjected: 0,
      items: ordered.map((d) => ({
        debtId: d.id,
        lender: d.lender,
        startingBalance: d.outstandingBalance,
        interestRateBps: d.interestRateBps,
        payoffMonth: null,
        projectedPayoffDate: null,
        totalInterestPaid: 0,
      })),
      timeline: [{ month: 0, label: format(startDate, "MMM yyyy"), remainingBalance: totalStartingDebt }],
      capped: true,
    };
  }

  const state = ordered.map((d) => ({
    debt: d,
    balance: d.outstandingBalance,
    interestAccrued: 0,
    payoffMonth: null as number | null,
  }));

  const timeline: DebtPayoffSchedulePoint[] = [
    { month: 0, label: format(startDate, "MMM yyyy"), remainingBalance: totalStartingDebt },
  ];

  let month = 0;
  let totalInterestProjected = 0;

  while (month < MAX_MONTHS && state.some((s) => s.balance > 0)) {
    month += 1;

    // 1. Accrue monthly interest (APR in basis points -> monthly rate = bps / 10000 / 12)
    let monthInterestTotal = 0;
    for (const s of state) {
      if (s.balance <= 0) continue;
      const monthlyRate = s.debt.interestRateBps > 0 ? s.debt.interestRateBps / 10_000 / 12 : 0;
      const interest = Math.round(s.balance * monthlyRate);
      s.balance += interest;
      s.interestAccrued += interest;
      monthInterestTotal += interest;
    }
    totalInterestProjected += monthInterestTotal;

    // 2. Apply monthly budget in strategy order (covering interest first, then principal)
    let remainingBudget = monthlyBudget;
    for (const s of state) {
      if (s.balance <= 0 || remainingBudget <= 0) continue;
      const payment = Math.min(s.balance, remainingBudget);
      s.balance -= payment;
      remainingBudget -= payment;
      if (s.balance === 0 && s.payoffMonth === null) {
        s.payoffMonth = month;
      }
    }

    const totalRemaining = state.reduce((sum, s) => sum + s.balance, 0);
    // Keep chart readable: record every month up to 24, then every 3rd month + final
    if (month <= 24 || month % 3 === 0 || totalRemaining === 0) {
      timeline.push({
        month,
        label: format(addMonths(startDate, month), "MMM yy"),
        remainingBalance: totalRemaining,
      });
    }

    // Break if budget cannot even cover monthly interest
    if (monthInterestTotal >= monthlyBudget && totalRemaining >= totalStartingDebt) {
      return {
        strategy: options.strategy,
        monthlyBudget,
        totalStartingDebt,
        monthsToDebtFree: null,
        projectedDebtFreeDate: null,
        totalInterestProjected,
        items: state.map((s) => ({
          debtId: s.debt.id,
          lender: s.debt.lender,
          startingBalance: s.debt.outstandingBalance,
          interestRateBps: s.debt.interestRateBps,
          payoffMonth: s.payoffMonth,
          projectedPayoffDate: s.payoffMonth ? format(addMonths(startDate, s.payoffMonth), "yyyy-MM-dd") : null,
          totalInterestPaid: s.interestAccrued,
        })),
        timeline,
        capped: true,
      };
    }
  }

  const allPaid = state.every((s) => s.balance === 0);
  return {
    strategy: options.strategy,
    monthlyBudget,
    totalStartingDebt,
    monthsToDebtFree: allPaid ? month : null,
    projectedDebtFreeDate: allPaid ? format(addMonths(startDate, month), "yyyy-MM-dd") : null,
    totalInterestProjected,
    items: state.map((s) => ({
      debtId: s.debt.id,
      lender: s.debt.lender,
      startingBalance: s.debt.outstandingBalance,
      interestRateBps: s.debt.interestRateBps,
      payoffMonth: s.payoffMonth,
      projectedPayoffDate: s.payoffMonth ? format(addMonths(startDate, s.payoffMonth), "yyyy-MM-dd") : null,
      totalInterestPaid: s.interestAccrued,
    })),
    timeline,
    capped: !allPaid,
  };
}
