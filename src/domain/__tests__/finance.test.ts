import { describe, expect, it } from "vitest";
import {
  buildFinanceMonthPage,
  buildFinanceOverview,
  buildFinanceReports,
  computeBudgetStatuses,
  deriveLedgerState,
  financeNetWorth,
  totalTransactionAmounts,
  transactionEffect,
} from "../finance/calculations";
import { buildWorkbookSeed } from "../finance/seed";
import {
  financeImportCommitSchema,
  isFinanceImportRowReady,
} from "../finance/validation";
import type {
  FinanceAccount,
  FinanceBudget,
  FinanceDebt,
  FinanceSavingsGoal,
  FinanceTransaction,
  FinanceTransactionType,
} from "../finance/types";

const now = new Date("2026-09-15T12:00:00.000Z");
const userId = "user-1";

function account(id: string, openingBalance = 100_000): FinanceAccount {
  return {
    id, userId, name: id, type: "cash", currency: "UGX",
    openingBalance, currentBalance: openingBalance, isSample: false,
    createdAt: 1, updatedAt: 1,
  };
}

function debt(id: string, originalAmount: number): FinanceDebt {
  return {
    id, userId, lender: id, originalAmount, outstandingBalance: originalAmount,
    totalPrincipalPaid: 0, totalInterestPaid: 0, interestRateBps: 0,
    loanDate: "2026-09-01", dueDate: null, status: "open", notes: null,
    createdAt: 1, updatedAt: 1,
  };
}

function goal(id: string, target: number): FinanceSavingsGoal {
  return {
    id, userId, name: id, targetAmount: target, openingSaved: 0, currentSaved: 0,
    targetDate: null, contributionFrequency: "monthly", contributionAmount: 0,
    position: 0, createdAt: 1, updatedAt: 1,
  };
}

function transaction(input: Partial<FinanceTransaction> & { type: FinanceTransactionType; amount: number }): FinanceTransaction {
  return {
    id: input.id ?? `tx-${Math.random()}`,
    userId,
    accountId: input.accountId ?? "cash",
    relatedAccountId: input.relatedAccountId ?? null,
    type: input.type,
    categoryId: input.categoryId ?? null,
    subcategory: null,
    amount: input.amount,
    occurredOn: input.occurredOn === undefined ? "2026-09-10" : input.occurredOn,
    occurredAt: null,
    datePrecision: input.occurredOn === undefined ? "day" : input.occurredOn ? "day" : "unknown",
    description: input.description ?? input.type,
    merchant: null, notes: null, tags: [],
    source: "manual", importBatchId: null, importRowKey: null,
    debtId: input.debtId ?? null, goalId: input.goalId ?? null,
    recurringRuleId: null, createdAt: 1, updatedAt: 1,
  };
}

function overview(transactions: FinanceTransaction[], overrides: Partial<Parameters<typeof buildFinanceOverview>[0]> = {}) {
  return buildFinanceOverview({
    period: "monthly",
    now,
    accounts: [account("cash")],
    categories: [],
    transactions,
    budgets: [],
    recurring: [],
    debts: [debt("loan", 0)],
    goals: [],
    ...overrides,
  });
}

describe("finance transaction semantics", () => {
  it("makes an expense reduce cash and net worth but never income", () => {
    const tx = transaction({ id: "expense", type: "expense", amount: 25_000 });
    const derived = deriveLedgerState({ accounts: [account("cash")], debts: [], goals: [] }, [tx]);
    expect(derived.accounts[0]!.currentBalance).toBe(75_000);
    expect(financeNetWorth(derived)).toBe(75_000);
    const totals = totalTransactionAmounts([tx]);
    expect(totals.expense).toBe(25_000);
    expect(totals.income).toBe(0);
  });

  it("updates the income dashboard only for earned income", () => {
    const earned = transaction({ id: "income", type: "income", amount: 300_000 });
    const borrowed = transaction({ id: "loan", type: "loan_received", amount: 300_000, debtId: "loan" });
    const result = overview([earned, borrowed], { debts: [debt("loan", 0)] });
    expect(result.metrics.find((metric) => metric.label === "Income")?.value).toBe(300_000);
    expect(result.metrics.find((metric) => metric.label === "Borrowed")?.value).toBe(300_000);
  });

  it("keeps wealth neutral for a transfer between the user's accounts", () => {
    const tx = transaction({
      id: "transfer", type: "transfer", amount: 40_000,
      accountId: "cash", relatedAccountId: "savings",
    });
    const derived = deriveLedgerState(
      { accounts: [account("cash"), { ...account("savings", 0), type: "savings" }], debts: [], goals: [] },
      [tx]
    );
    expect(derived.accounts.find((item) => item.id === "cash")!.currentBalance).toBe(60_000);
    expect(derived.accounts.find((item) => item.id === "savings")!.currentBalance).toBe(40_000);
    expect(financeNetWorth(derived)).toBe(100_000);
    expect(totalTransactionAmounts([tx]).expense).toBe(0);
  });

  it("increases a liability, not income, when money is borrowed", () => {
    const tx = transaction({ id: "borrow", type: "loan_received", amount: 500_000, debtId: "loan" });
    const derived = deriveLedgerState(
      { accounts: [account("cash")], debts: [debt("loan", 0)], goals: [] },
      [tx]
    );
    expect(derived.accounts[0]!.currentBalance).toBe(600_000);
    expect(derived.debts[0]!.outstandingBalance).toBe(500_000);
    expect(financeNetWorth(derived)).toBe(100_000);
    expect(transactionEffect(tx).totals.income).toBe(0);
  });

  it("lowers principal on repayment without treating it as spending", () => {
    const borrow = transaction({ id: "borrow", type: "loan_received", amount: 500_000, debtId: "loan" });
    const repay = transaction({ id: "repay", type: "loan_repayment", amount: 120_000, debtId: "loan", occurredOn: "2026-09-11" });
    const derived = deriveLedgerState(
      { accounts: [account("cash")], debts: [debt("loan", 0)], goals: [] },
      [borrow, repay]
    );
    expect(derived.debts[0]!.outstandingBalance).toBe(380_000);
    expect(derived.debts[0]!.totalPrincipalPaid).toBe(120_000);
    expect(totalTransactionAmounts([repay]).expense).toBe(0);
    expect(financeNetWorth(derived)).toBe(100_000);
  });

  it("treats interest as spending without reducing principal", () => {
    const interest = transaction({ id: "interest", type: "interest", amount: 15_000, debtId: "loan" });
    const derived = deriveLedgerState(
      { accounts: [account("cash")], debts: [debt("loan", 200_000)], goals: [] },
      [interest]
    );
    expect(derived.accounts[0]!.currentBalance).toBe(85_000);
    expect(derived.debts[0]!.outstandingBalance).toBe(200_000);
    expect(derived.debts[0]!.totalInterestPaid).toBe(15_000);
    expect(overview([interest]).metrics.find((metric) => metric.label === "Spending")?.value).toBe(15_000);
  });

  it("records savings progress without calling the allocation spending", () => {
    const allocation = transaction({
      id: "save", type: "savings_allocation", amount: 60_000,
      accountId: "cash", relatedAccountId: "savings", goalId: "goal",
    });
    const derived = deriveLedgerState(
      { accounts: [account("cash"), { ...account("savings", 0), type: "savings" }], debts: [], goals: [goal("goal", 200_000)] },
      [allocation]
    );
    expect(derived.goals[0]!.currentSaved).toBe(60_000);
    expect(financeNetWorth(derived)).toBe(100_000);
    const result = overview([allocation], {
      accounts: [account("cash"), { ...account("savings", 0), type: "savings" }],
      goals: [goal("goal", 200_000)],
    });
    expect(result.metrics.find((metric) => metric.label === "Spending")?.value).toBe(0);
    expect(result.metrics.find((metric) => metric.label === "Allocated to savings")?.value).toBe(60_000);
  });
});

describe("finance periods and warnings", () => {
  it("recalculates totals when the reporting period changes", () => {
    const transactions = [
      transaction({ id: "september", type: "income", amount: 200_000, occurredOn: "2026-09-10" }),
      transaction({ id: "august", type: "income", amount: 900_000, occurredOn: "2026-08-10" }),
    ];
    const monthly = overview(transactions);
    const yearly = buildFinanceOverview({
      period: "yearly", now, accounts: [account("cash")], categories: [],
      transactions, budgets: [], recurring: [], debts: [], goals: [],
    });
    expect(monthly.metrics.find((metric) => metric.label === "Income")?.value).toBe(200_000);
    expect(yearly.metrics.find((metric) => metric.label === "Income")?.value).toBe(1_100_000);
  });

  it("warns when spending exceeds a budget without changing records", () => {
    const budget: FinanceBudget = {
      id: "budget", userId, scope: "overall", categoryId: null, period: "monthly",
      amount: 100_000, rollover: false, startDate: "2026-09-01", isActive: true,
    };
    const transactions = [transaction({ id: "over", type: "expense", amount: 130_000 })];
    const statuses = computeBudgetStatuses([budget], transactions, [], now);
    expect(statuses[0]!.isOver).toBe(true);
    expect(statuses[0]!.remaining).toBe(-30_000);
    expect(overview(transactions, { budgets: [budget] }).insights.some((insight) => insight.id === "over-budget")).toBe(true);
  });
});

describe("finance import validation", () => {
  it("rejects mismatched date precision and unresolved errors", () => {
    const parsed = financeImportCommitSchema.parse({
      fileName: "review.xlsx",
      rows: [{
        row: 4, occurredOn: null, occurredAt: null, datePrecision: "unknown",
        type: "expense", amount: 3800, category: "food", account: "Cash",
        description: "Food", merchant: null, sourceSheet: "September Log",
        issues: [{ row: 4, field: "amount", level: "error", message: "Negative" }],
      }],
    }).rows;
    expect(isFinanceImportRowReady(parsed[0]!)).toBe(false);
    expect(isFinanceImportRowReady({ ...parsed[0]!, issues: [], occurredOn: "2026-12-01" })).toBe(false);
  });

  it("accepts an undated warning row so it can be reviewed later", () => {
    const parsed = financeImportCommitSchema.parse({
      fileName: "review.xlsx",
      rows: [{
        row: 34, occurredOn: null, occurredAt: null, datePrecision: "unknown",
        type: "expense", amount: 3800, category: "food", account: "Cash",
        description: "Food · September Log", merchant: null, sourceSheet: "September Log",
        issues: [{ row: 34, field: "occurredOn", level: "warning", message: "No date in this row" }],
      }],
    }).rows;
    expect(isFinanceImportRowReady(parsed[0]!)).toBe(true);
  });
});

describe("workbook seed", () => {
  it("preserves the September undated 3,800 food entry with no invented date", () => {
    const seed = buildWorkbookSeed();
    const undated = seed.transactions.filter((tx) => tx.occurredOn === null && tx.description.includes("Food"));
    expect(undated).toHaveLength(1);
    expect(undated[0]!.amount).toBe(3800);
    expect(undated[0]!.datePrecision).toBe("unknown");
    expect(undated[0]!.importRowKey).toBe("September Log:34:food");
    expect(seed.transactions.some((tx) => tx.type === "loan_received")).toBe(true);
    expect(seed.transactions.some((tx) => tx.type === "loan_repayment")).toBe(true);
  });
});

describe("repository derivation with workbook history", () => {
  const seed = buildWorkbookSeed();
  const ledger = {
    accounts: seed.accounts.map((item) => ({ ...item, userId, createdAt: 1, updatedAt: 1 })),
    debts: seed.debts.map((item) => ({ ...item, userId, createdAt: 1, updatedAt: 1 })),
    goals: seed.goals.map((item) => ({ ...item, userId, createdAt: 1, updatedAt: 1 })),
  };
  const seededTransactions = seed.transactions.map((item) => ({ ...item, userId, createdAt: 1, updatedAt: 1 }));

  it("increases the linked debt and keeps net worth neutral when borrowing is recorded after the workbook", () => {
    const baseline = deriveLedgerState(ledger, seededTransactions);
    const borrow = transaction({
      id: "repository-borrow",
      type: "loan_received",
      amount: 3000,
      accountId: "seed-account-cash",
      debtId: "seed-debt-workbook-loans",
      occurredOn: "2026-11-29",
    });
    const derived = deriveLedgerState(ledger, [...seededTransactions, borrow]);
    const baselineDebt = baseline.debts.find((item) => item.id === "seed-debt-workbook-loans")!;
    const updatedDebt = derived.debts.find((item) => item.id === "seed-debt-workbook-loans")!;

    expect(baselineDebt.outstandingBalance).toBe(280_000);
    expect(updatedDebt.outstandingBalance).toBe(283_000);
    expect(financeNetWorth(derived)).toBe(financeNetWorth(baseline));
    expect(totalTransactionAmounts([borrow]).income).toBe(0);
  });

  it("lowers the linked debt on principal repayment without changing net worth or spending", () => {
    const borrow = transaction({
      id: "repository-borrow",
      type: "loan_received",
      amount: 3000,
      accountId: "seed-account-cash",
      debtId: "seed-debt-workbook-loans",
      occurredOn: "2026-11-29",
    });
    const repay = transaction({
      id: "repository-repay",
      type: "loan_repayment",
      amount: 1000,
      accountId: "seed-account-cash",
      debtId: "seed-debt-workbook-loans",
      occurredOn: "2026-11-29",
    });
    const derived = deriveLedgerState(ledger, [...seededTransactions, borrow, repay]);
    const updatedDebt = derived.debts.find((item) => item.id === "seed-debt-workbook-loans")!;

    expect(updatedDebt.outstandingBalance).toBe(282_000);
    expect(updatedDebt.totalPrincipalPaid).toBe(2_430_940);
    expect(financeNetWorth(derived)).toBe(
      financeNetWorth(deriveLedgerState(ledger, seededTransactions))
    );
    expect(totalTransactionAmounts([repay]).expense).toBe(0);
  });
});

describe("finance month pages", () => {
  it("uses the same dated December balances in the overview, month page, and report", () => {
    const data = {
      accounts: [
        account("cash", 50_000),
        { ...account("bank", 20_000), type: "bank" as const },
        { ...account("mobile", 10_000), type: "mobile_money" as const },
        { ...account("savings", 400_000), type: "savings" as const },
        { ...account("other", 5_000), type: "other" as const },
      ],
      debts: [], goals: [], budgets: [], categories: [], recurring: [],
      transactions: [
        transaction({ id: "dec", type: "expense", amount: 2_000, occurredOn: "2026-12-01" }),
        transaction({ id: "undated", type: "expense", amount: 3_800, occurredOn: null }),
        transaction({ id: "jan", type: "income", amount: 100_000, occurredOn: "2027-01-01" }),
      ],
    };
    const input = { ...data, period: "monthly" as const, now: new Date(2026, 11, 15, 12) };
    const page = buildFinanceMonthPage({ ...data, month: "2026-12" });
    const kpis = buildFinanceOverview(input).metrics;
    expect(kpis.find(({ label }) => label === "Recorded cash")?.value).toBe(48_000);
    expect(kpis.find(({ label }) => label === "Bank & mobile money")?.value).toBe(30_000);
    expect(kpis.find(({ label }) => label === "Savings balance")?.value).toBe(400_000);
    expect(kpis.find(({ label }) => label === "Net worth")?.value).toBe(483_000);
    expect(page).toMatchObject({
      openingCashOnHand: 50_000,
      closingCashOnHand: 48_000,
      closingLiquidCash: 78_000,
      closingSavings: 400_000,
      closingNetWorth: 483_000,
    });
    expect(buildFinanceReports(input).netWorthHistory.at(-1)?.value).toBe(483_000);
  });

  it("carries prior-month closing cash into the new month's opening", () => {
    const page = buildFinanceMonthPage({
      month: "2026-10",
      accounts: [account("cash", 100_000)],
      debts: [],
      goals: [],
      transactions: [
        transaction({ id: "sep-income", type: "income", amount: 40_000, occurredOn: "2026-09-20" }),
        transaction({ id: "oct-expense", type: "expense", amount: 15_000, occurredOn: "2026-10-05" }),
        transaction({ id: "nov-expense", type: "expense", amount: 9_000, occurredOn: "2026-11-05" }),
      ],
    });
    expect(page.openingCash).toBe(140_000);
    expect(page.closingCash).toBe(125_000);
    expect(page.transactions.map((item) => item.id)).toEqual(["oct-expense"]);
  });

  it("carries loans still unpaid into the new month's opening", () => {
    const page = buildFinanceMonthPage({
      month: "2026-10",
      accounts: [account("cash", 0)],
      debts: [debt("loan", 0)],
      goals: [],
      transactions: [
        transaction({ id: "borrow", type: "loan_received", amount: 300_000, occurredOn: "2026-09-02", debtId: "loan" }),
        transaction({ id: "repay-before", type: "loan_repayment", amount: 80_000, occurredOn: "2026-09-20", debtId: "loan" }),
        transaction({ id: "repay-in-month", type: "loan_repayment", amount: 50_000, occurredOn: "2026-10-10", debtId: "loan" }),
      ],
    });
    expect(page.openingDebt).toBe(220_000);
    expect(page.closingDebt).toBe(170_000);
    expect(page.openingDebts[0]!.value).toBe(220_000);
  });

  it("keeps balances unchanged when the month has no records", () => {
    const page = buildFinanceMonthPage({
      month: "2026-12",
      accounts: [account("cash", 100_000)],
      debts: [],
      goals: [],
      transactions: [
        transaction({ id: "oct-expense", type: "expense", amount: 10_000, occurredOn: "2026-10-01" }),
      ],
    });
    expect(page.openingCash).toBe(90_000);
    expect(page.closingCash).toBe(90_000);
    expect(page.transactions).toHaveLength(0);
  });

  it("leaves undated and later-dated rows out of the month page", () => {
    const page = buildFinanceMonthPage({
      month: "2026-10",
      accounts: [account("cash", 100_000)],
      debts: [],
      goals: [],
      transactions: [
        transaction({ id: "undated", type: "expense", amount: 5_000, occurredOn: null }),
        transaction({ id: "future", type: "income", amount: 7_000, occurredOn: "2026-11-01" }),
      ],
    });
    expect(page.undatedCount).toBe(1);
    expect(page.transactions).toHaveLength(0);
    expect(page.openingCash).toBe(100_000);
    expect(page.closingCash).toBe(100_000);
  });

  it("separates liquid cash, savings, declared balances, and net worth in a mixed ledger", () => {
    const page = buildFinanceMonthPage({
      month: "2026-12",
      accounts: [
        account("cash", 50_000),
        { ...account("bank", 20_000), type: "bank" },
        { ...account("savings", 300_000), type: "savings", isSample: true },
        { ...account("other", 100_000), type: "other" },
      ],
      debts: [debt("loan", 0)],
      goals: [],
      transactions: [
        transaction({ id: "pre-borrow", type: "loan_received", amount: 400_000, accountId: "cash", debtId: "loan", occurredOn: "2026-11-01" }),
        transaction({ id: "pre-income", type: "income", amount: 30_000, accountId: "cash", occurredOn: "2026-11-05" }),
        transaction({ id: "pre-transfer", type: "transfer", amount: 10_000, accountId: "cash", relatedAccountId: "savings", occurredOn: "2026-11-06" }),
        transaction({ id: "dec-expense", type: "expense", amount: 15_000, accountId: "cash", occurredOn: "2026-12-03" }),
      ],
    });

    // Declared values come from the entered opening balances; derived values
    // come from replaying the pre-month records. They must not be conflated.
    expect(page.declaredOpeningLiquidCash).toBe(70_000);
    expect(page.declaredOpeningSavings).toBe(300_000);
    expect(page.openingLiquidCash).toBe(490_000);
    expect(page.openingSavings).toBe(310_000);
    expect(page.openingLiquidCash).not.toBe(page.declaredOpeningLiquidCash);
    expect(page.openingSavings).not.toBe(page.declaredOpeningSavings);

    // Net worth is all accounts minus loans, not the money in your pocket.
    expect(page.openingAssets).toBe(900_000);
    expect(page.openingDebt).toBe(400_000);
    expect(page.openingNetWorth).toBe(500_000);
    expect(page.openingNetWorth).toBe(page.openingAssets - page.openingDebt);
    expect(page.openingNetWorth).not.toBe(page.openingLiquidCash);
    expect(page.openingCash).toBe(page.openingLiquidCash);

    expect(page.closingLiquidCash).toBe(475_000);
    expect(page.closingSavings).toBe(310_000);
    expect(page.closingAssets).toBe(885_000);
    expect(page.closingNetWorth).toBe(485_000);
    expect(page.hasSampleAccounts).toBe(true);
  });
});
