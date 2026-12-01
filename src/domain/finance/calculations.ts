/**
 * Finance calculations. The rules here are deliberately explicit: a loan is
 * not income, principal is not an expense, interest is an expense, and money
 * moved between your own accounts changes neither spending nor net worth.
 */
import {
  addDays,
  addMonths,
  eachDayOfInterval,
  eachMonthOfInterval,
  endOfMonth,
  endOfQuarter,
  endOfWeek,
  endOfYear,
  format,
  startOfMonth,
  startOfQuarter,
  startOfWeek,
  startOfYear,
  subMonths,
} from "date-fns";
import {
  FINANCE_CHART_COLOURS,
  financeCategoryLabel,
  isLiquidFinanceAccount,
} from "./constants";
import type {
  FinanceAccount,
  FinanceBudget,
  FinanceBudgetStatus,
  FinanceCategory,
  FinanceCategorySlice,
  FinanceDebt,
  FinanceInsight,
  FinanceMetric,
  FinanceMonthPage,
  FinanceOverview,
  FinancePeriod,
  FinanceRecurringRule,
  FinanceReportData,
  FinanceSavingsGoal,
  FinanceSeriesPoint,
  FinanceTransaction,
} from "./types";

export interface FinanceLedgerState {
  accounts: FinanceAccount[];
  debts: FinanceDebt[];
  goals: FinanceSavingsGoal[];
}

export interface FinancePeriodRange {
  start: string;
  end: string;
  label: string;
}

export interface FinanceTransactionTotals {
  income: number;
  expense: number;
  interest: number;
  savings: number;
  borrowing: number;
  principal: number;
  transfer: number;
}

const WEEK_OPTIONS = { weekStartsOn: 1 as const };

function iso(day: Date): string {
  return format(day, "yyyy-MM-dd");
}

function parseDay(value: string | null): number | null {
  if (!value) return null;
  const time = new Date(`${value}T00:00:00Z`).getTime();
  return Number.isFinite(time) ? time : null;
}

export function financePeriodRange(period: FinancePeriod, now: Date = new Date()): FinancePeriodRange {
  const start = period === "weekly" ? startOfWeek(now, WEEK_OPTIONS)
    : period === "monthly" ? startOfMonth(now)
    : period === "quarterly" ? startOfQuarter(now)
    : startOfYear(now);
  const end = period === "weekly" ? endOfWeek(now, WEEK_OPTIONS)
    : period === "monthly" ? endOfMonth(now)
    : period === "quarterly" ? endOfQuarter(now)
    : endOfYear(now);
  const label = period === "weekly"
    ? `${format(start, "d MMM")} – ${format(end, "d MMM yyyy")}`
    : period === "monthly" ? format(now, "MMMM yyyy")
    : period === "quarterly" ? `Q${Math.floor(now.getMonth() / 3) + 1} ${format(now, "yyyy")}`
    : format(now, "yyyy");
  return { start: iso(start), end: iso(end), label };
}

/** Month key for "today", e.g. "2026-12". */
export function currentFinanceMonth(now: Date = new Date()): string {
  return format(startOfMonth(now), "yyyy-MM");
}

function parseFinanceMonth(month: string): { year: number; monthNumber: number } | null {
  const parts = month.split("-");
  const year = Number(parts[0]);
  const monthNumber = Number(parts[1]);
  if (!Number.isFinite(year) || !Number.isFinite(monthNumber)) return null;
  return { year, monthNumber };
}

export function shiftFinanceMonth(month: string, amount: number): string {
  const parsed = parseFinanceMonth(month);
  if (!parsed) return currentFinanceMonth();
  return format(new Date(parsed.year, parsed.monthNumber - 1 + amount, 1), "yyyy-MM");
}

export function financeMonthRange(month: string): FinancePeriodRange {
  const parsed = parseFinanceMonth(month);
  if (!parsed) return financePeriodRange("monthly");
  const start = new Date(parsed.year, parsed.monthNumber - 1, 1);
  const end = endOfMonth(start);
  return { start: iso(start), end: iso(end), label: format(start, "MMMM yyyy") };
}

/** Mid-month anchor so every period view follows the selected month page. */
export function financeMonthNow(month: string): Date {
  const parsed = parseFinanceMonth(month);
  if (!parsed) return new Date();
  return new Date(parsed.year, parsed.monthNumber - 1, 15, 12);
}

export function isInFinanceRange(
  transaction: FinanceTransaction,
  range: Pick<FinancePeriodRange, "start" | "end">
): boolean {
  if (!transaction.occurredOn) return false;
  return transaction.occurredOn >= range.start && transaction.occurredOn <= range.end;
}

export function financeSortKey(transaction: FinanceTransaction): number {
  const day = parseDay(transaction.occurredOn);
  const priority: Record<FinanceTransaction["type"], number> = {
    loan_received: 0,
    income: 1,
    savings_allocation: 2,
    transfer: 3,
    expense: 4,
    interest: 5,
    loan_repayment: 6,
  };
  const when = day ?? Number.MAX_SAFE_INTEGER;
  return when * 10 + priority[transaction.type];
}

export function totalTransactionAmounts(transactions: FinanceTransaction[]): FinanceTransactionTotals {
  const totals: FinanceTransactionTotals = {
    income: 0,
    expense: 0,
    interest: 0,
    savings: 0,
    borrowing: 0,
    principal: 0,
    transfer: 0,
  };
  for (const transaction of transactions) {
    switch (transaction.type) {
      case "income": totals.income += transaction.amount; break;
      case "expense": totals.expense += transaction.amount; break;
      case "interest": totals.interest += transaction.amount; break;
      case "savings_allocation": totals.savings += transaction.amount; break;
      case "loan_received": totals.borrowing += transaction.amount; break;
      case "loan_repayment": totals.principal += transaction.amount; break;
      case "transfer": totals.transfer += transaction.amount; break;
    }
  }
  return totals;
}

/** Net worth is the assets minus liabilities in the supplied ledger. */
export function financeNetWorth(state: FinanceLedgerState): number {
  const assets = state.accounts.reduce((sum, account) => sum + account.currentBalance, 0);
  const liabilities = state.debts.reduce((sum, debt) => sum + debt.outstandingBalance, 0);
  return assets - liabilities;
}

export interface FinanceLedgerEffect {
  accountDeltas: Map<string, number>;
  liabilityDeltas: Map<string, number>;
  goalDeltas: Map<string, number>;
  totals: FinanceTransactionTotals;
}

export function transactionEffect(transaction: FinanceTransaction): FinanceLedgerEffect {
  const accountDeltas = new Map<string, number>();
  const liabilityDeltas = new Map<string, number>();
  const goalDeltas = new Map<string, number>();
  const totals: FinanceTransactionTotals = {
    income: 0,
    expense: 0,
    interest: 0,
    savings: 0,
    borrowing: 0,
    principal: 0,
    transfer: 0,
  };
  const addAccount = (id: string, delta: number) =>
    accountDeltas.set(id, (accountDeltas.get(id) ?? 0) + delta);

  switch (transaction.type) {
    case "income":
      addAccount(transaction.accountId, transaction.amount);
      totals.income = transaction.amount;
      break;
    case "expense":
      addAccount(transaction.accountId, -transaction.amount);
      totals.expense = transaction.amount;
      break;
    case "interest":
      // Interest is a true expense. It never reduces the principal balance.
      addAccount(transaction.accountId, -transaction.amount);
      totals.interest = transaction.amount;
      break;
    case "loan_received":
      addAccount(transaction.accountId, transaction.amount);
      if (transaction.debtId) {
        liabilityDeltas.set(transaction.debtId, transaction.amount);
      }
      totals.borrowing = transaction.amount;
      break;
    case "loan_repayment":
      addAccount(transaction.accountId, -transaction.amount);
      if (transaction.debtId) {
        liabilityDeltas.set(transaction.debtId, -transaction.amount);
      }
      totals.principal = transaction.amount;
      break;
    case "transfer":
      addAccount(transaction.accountId, -transaction.amount);
      if (transaction.relatedAccountId) addAccount(transaction.relatedAccountId, transaction.amount);
      totals.transfer = transaction.amount;
      break;
    case "savings_allocation":
      // An allocation is an earmark, not spending. Only move cash when a real
      // destination account is named; the goal progress is always recorded.
      if (transaction.relatedAccountId) {
        addAccount(transaction.accountId, -transaction.amount);
        addAccount(transaction.relatedAccountId, transaction.amount);
      }
      if (transaction.goalId) {
        goalDeltas.set(transaction.goalId, transaction.amount);
      }
      totals.savings = transaction.amount;
      break;
  }
  return { accountDeltas, liabilityDeltas, goalDeltas, totals };
}

export function applyTransactionToLedger(
  state: FinanceLedgerState,
  transaction: FinanceTransaction
): FinanceLedgerState {
  const effect = transactionEffect(transaction);
  return {
    accounts: state.accounts.map((account) => ({
      ...account,
      currentBalance: account.currentBalance + (effect.accountDeltas.get(account.id) ?? 0),
    })),
    debts: state.debts.map((debt) => {
      const outstanding = Math.max(
        0,
        debt.outstandingBalance + (effect.liabilityDeltas.get(debt.id) ?? 0)
      );
      return {
        ...debt,
        outstandingBalance: outstanding,
        totalPrincipalPaid: debt.totalPrincipalPaid +
          (transaction.debtId === debt.id && transaction.type === "loan_repayment" ? transaction.amount : 0),
        totalInterestPaid: debt.totalInterestPaid +
          (transaction.debtId === debt.id && transaction.type === "interest" ? transaction.amount : 0),
        status: outstanding <= 0 && debt.originalAmount > 0 ? "settled" : outstanding > 0 ? "open" : debt.status,
      };
    }),
    goals: state.goals.map((goal) => ({
      ...goal,
      currentSaved: Math.max(0, goal.currentSaved + (effect.goalDeltas.get(goal.id) ?? 0)),
    })),
  };
}

/**
 * Rebuilds balances from the opening values and the full transaction history.
 * Writes call this after every mutation so a refresh can never drift.
 */
export function deriveLedgerState(
  input: Pick<FinanceLedgerState, "accounts" | "debts" | "goals">,
  transactions: FinanceTransaction[]
): FinanceLedgerState {
  let state: FinanceLedgerState = {
    accounts: input.accounts.map((account) => ({ ...account, currentBalance: account.openingBalance })),
    debts: input.debts.map((debt) => ({ ...debt, outstandingBalance: debt.originalAmount, totalPrincipalPaid: 0, totalInterestPaid: 0 })),
    goals: input.goals.map((goal) => ({ ...goal, currentSaved: goal.openingSaved })),
  };
  const ordered = [...transactions].sort((a, b) => {
    const difference = financeSortKey(a) - financeSortKey(b);
    return difference || a.createdAt - b.createdAt || a.id.localeCompare(b.id);
  });
  for (const transaction of ordered) state = applyTransactionToLedger(state, transaction);
  return state;
}

function ledgerThrough(
  input: Pick<FinanceLedgerState, "accounts" | "debts" | "goals"> & { transactions: FinanceTransaction[] },
  date: string
): FinanceLedgerState {
  return deriveLedgerState(input, input.transactions.filter(({ occurredOn }) => occurredOn !== null && occurredOn <= date));
}

/**
 * Builds the fresh page for one calendar month. Carried-forward balances and
 * outstanding loans are the result of replaying every dated record before the
 * first of that month, so they come from real history. Liquid cash, savings,
 * and other holdings are reported separately; declared opening balances are
 * read from the account records and never derived. Records dated after the
 * month and undated records are deliberately excluded.
 */
export function buildFinanceMonthPage(
  input: Pick<FinanceLedgerState, "accounts" | "debts" | "goals"> & {
    month: string;
    transactions: FinanceTransaction[];
  }
): FinanceMonthPage {
  const range = financeMonthRange(input.month);
  const dated = input.transactions.filter((transaction) => transaction.occurredOn !== null);
  const before = dated.filter((transaction) => transaction.occurredOn! < range.start);
  const inMonth = dated.filter(
    (transaction) => transaction.occurredOn! >= range.start && transaction.occurredOn! <= range.end
  );
  const opening = deriveLedgerState(input, before);
  const closing = deriveLedgerState(input, [...before, ...inMonth]);
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  const totalFor = (accounts: FinanceAccount[], select: (account: FinanceAccount) => boolean) =>
    sum(accounts.filter(select).map((account) => account.currentBalance));
  const liquid = (account: FinanceAccount) => isLiquidFinanceAccount(account);
  const physicalCash = (account: FinanceAccount) => account.type === "cash";
  const savings = (account: FinanceAccount) => account.type === "savings";
  const openingAssets = sum(opening.accounts.map((account) => account.currentBalance));
  const closingAssets = sum(closing.accounts.map((account) => account.currentBalance));
  const openingDebt = sum(opening.debts.map((debt) => debt.outstandingBalance));
  const closingDebt = sum(closing.debts.map((debt) => debt.outstandingBalance));
  const openingLiquidCash = totalFor(opening.accounts, liquid);
  const closingLiquidCash = totalFor(closing.accounts, liquid);

  return {
    month: input.month,
    label: range.label,
    openingCashOnHand: totalFor(opening.accounts, physicalCash),
    openingLiquidCash,
    openingSavings: totalFor(opening.accounts, savings),
    closingCashOnHand: totalFor(closing.accounts, physicalCash),
    closingLiquidCash,
    closingSavings: totalFor(closing.accounts, savings),
    declaredOpeningLiquidCash: sum(input.accounts.filter(liquid).map((account) => account.openingBalance)),
    declaredOpeningSavings: sum(input.accounts.filter(savings).map((account) => account.openingBalance)),
    openingAssets,
    closingAssets,
    openingNetWorth: openingAssets - openingDebt,
    closingNetWorth: closingAssets - closingDebt,
    // Kept for compatibility: legacy "cash" meant every account, but callers
    // now receive liquid cash here so the label can never imply pocket money.
    openingCash: openingLiquidCash,
    closingCash: closingLiquidCash,
    openingDebt,
    closingDebt,
    openingAccounts: opening.accounts.map((account) => ({
      id: account.id,
      name: account.name,
      value: account.currentBalance,
    })),
    openingDebts: opening.debts.map((debt) => ({
      id: debt.id,
      name: debt.lender,
      value: debt.outstandingBalance,
    })),
    hasSampleAccounts: input.accounts.some((account) => account.isSample),
    transactions: [...inMonth].sort((a, b) =>
      (b.occurredOn ?? "").localeCompare(a.occurredOn ?? "") ||
      b.createdAt - a.createdAt ||
      a.id.localeCompare(b.id)
    ),
    undatedCount: input.transactions.length - dated.length,
  };
}

function emptyPoint(label: string): FinanceSeriesPoint {
  return { label, income: 0, expense: 0, net: 0, savings: 0 };
}

function addTotals(point: FinanceSeriesPoint, transaction: FinanceTransaction): void {
  switch (transaction.type) {
    case "income": point.income += transaction.amount; break;
    case "expense": case "interest": point.expense += transaction.amount; break;
    case "savings_allocation": point.savings += transaction.amount; break;
    default: break;
  }
  point.net = point.income - point.expense;
}

function bucketTransactions(
  transactions: FinanceTransaction[],
  range: FinancePeriodRange,
  mode: "day" | "week" | "month"
): FinanceSeriesPoint[] {
  const start = new Date(`${range.start}T00:00:00Z`);
  const end = new Date(`${range.end}T00:00:00Z`);
  const buckets: Array<{ key: string; label: string; from: string; to: string }> = [];

  if (mode === "day") {
    for (const day of eachDayOfInterval({ start, end })) {
      const key = iso(day);
      buckets.push({ key, label: format(day, "d"), from: key, to: key });
    }
  } else if (mode === "week") {
    let cursor = startOfWeek(start, WEEK_OPTIONS);
    while (cursor <= end) {
      const weekEnd = endOfWeek(cursor, WEEK_OPTIONS);
      const from = iso(cursor);
      const to = iso(weekEnd);
      buckets.push({ key: from, label: `${format(cursor, "d MMM")}`, from, to });
      cursor = addDays(weekEnd, 1);
    }
  } else {
    for (const month of eachMonthOfInterval({ start, end })) {
      const key = format(month, "yyyy-MM");
      buckets.push({
        key,
        label: format(month, "MMM"),
        from: iso(startOfMonth(month)),
        to: iso(endOfMonth(month)),
      });
    }
  }

  const points = buckets.map((bucket) => emptyPoint(bucket.label));
  const byKey = new Map(buckets.map((bucket, index) => [bucket.key, points[index]!]));
  for (const transaction of transactions) {
    if (!isInFinanceRange(transaction, range)) continue;
    const day = transaction.occurredOn!;
    const point = mode === "day" ? byKey.get(day)
      : mode === "month" ? byKey.get(day.slice(0, 7))
      : buckets.find((bucket) => day >= bucket.from && day <= bucket.to) && byKey.get(
          buckets.find((bucket) => day >= bucket.from && day <= bucket.to)!.key
        );
    if (point) addTotals(point, transaction);
  }
  return points;
}

function chartMode(period: FinancePeriod): "day" | "week" | "month" {
  if (period === "weekly") return "day";
  if (period === "monthly") return "week";
  return "month";
}

export function computeBudgetStatuses(
  budgets: FinanceBudget[],
  transactions: FinanceTransaction[],
  categories: FinanceCategory[],
  now: Date = new Date()
): FinanceBudgetStatus[] {
  const monthStart = startOfMonth(now);
  const weekStart = startOfWeek(now, WEEK_OPTIONS);

  return budgets.filter((budget) => budget.isActive).map((budget) => {
    const periodStart = budget.period === "weekly" ? weekStart : monthStart;
    const periodEnd = budget.period === "weekly" ? endOfWeek(now, WEEK_OPTIONS) : endOfMonth(now);
    const from = iso(periodStart);
    const to = iso(periodEnd);
    const matching = transactions.filter((transaction) => {
      if (!isInFinanceRange(transaction, { start: from, end: to })) return false;
      if (transaction.type !== "expense" && transaction.type !== "interest") return false;
      if (budget.scope === "overall") return true;
      return transaction.categoryId === budget.categoryId;
    });
    const actual = matching.reduce((sum, transaction) => sum + transaction.amount, 0);

    let rolloverCredit = 0;
    if (budget.rollover) {
      let cursor = budget.period === "weekly" ? startOfWeek(new Date(`${budget.startDate}T00:00:00Z`), WEEK_OPTIONS)
        : startOfMonth(new Date(`${budget.startDate}T00:00:00Z`));
      let periods = 0;
      while (cursor < periodStart && periods < 24) {
        const previousEnd = budget.period === "weekly" ? endOfWeek(cursor, WEEK_OPTIONS) : endOfMonth(cursor);
        const previous = transactions.filter((transaction) =>
          transaction.type !== "income" && transaction.type !== "loan_received" &&
          isInFinanceRange(transaction, { start: iso(cursor), end: iso(previousEnd) })
        );
        // No activity means no surplus to carry; never invent a credit.
        if (previous.length > 0) {
          const spend = previous
            .filter((transaction) => transaction.type === "expense" || transaction.type === "interest")
            .reduce((sum, transaction) => sum + transaction.amount, 0);
          rolloverCredit += Math.max(0, budget.amount - spend);
        }
        cursor = budget.period === "weekly" ? addDays(previousEnd, 1) : addMonths(cursor, 1);
        periods += 1;
      }
      rolloverCredit = Math.min(rolloverCredit, budget.amount);
    }

    const planned = budget.amount + rolloverCredit;
    const remaining = planned - actual;
    const utilisation = planned > 0 ? actual / planned : 0;
    const label = budget.scope === "overall"
      ? "Overall spending"
      : categories.find((category) => category.id === budget.categoryId)?.name ?? "Category";
    return {
      budget,
      label,
      planned,
      actual,
      remaining,
      utilisation,
      rolloverCredit,
      isOver: remaining < 0,
      isNear: remaining >= 0 && utilisation >= 0.8,
    };
  });
}

function financeInsights(
  totals: FinanceTransactionTotals,
  statuses: FinanceBudgetStatus[],
  transactions: FinanceTransaction[]
): FinanceInsight[] {
  const insights: FinanceInsight[] = [];
  const overBudget = statuses.find((status) => status.isOver);
  if (overBudget) {
    insights.push({
      id: "over-budget",
      title: `${overBudget.label} is over its plan`,
      detail: `${overBudget.actual - overBudget.planned} beyond the plan for this period. Nothing has been changed automatically.`,
      evidenceTransactionIds: transactions
        .filter((transaction) => transaction.type === "expense" || transaction.type === "interest")
        .slice(0, 5)
        .map((transaction) => transaction.id),
      tone: "attention",
    });
  }
  if (totals.borrowing > 0) {
    insights.push({
      id: "borrowing-not-income",
      title: "Borrowing is tracked separately",
      detail: `${totals.borrowing} was borrowed. It increased cash and the matching liability, not earned income.`,
      evidenceTransactionIds: transactions
        .filter((transaction) => transaction.type === "loan_received")
        .slice(0, 5)
        .map((transaction) => transaction.id),
      tone: "neutral",
    });
  }
  return insights;
}

export function buildFinanceOverview(input: {
  period: FinancePeriod;
  now?: Date;
  accounts: FinanceAccount[];
  categories: FinanceCategory[];
  transactions: FinanceTransaction[];
  budgets: FinanceBudget[];
  recurring: FinanceRecurringRule[];
  debts: FinanceDebt[];
  goals: FinanceSavingsGoal[];
}): FinanceOverview {
  const now = input.now ?? new Date();
  const range = financePeriodRange(input.period, now);
  const periodTransactions = input.transactions.filter((transaction) => isInFinanceRange(transaction, range));
  const totals = totalTransactionAmounts(periodTransactions);
  const ledger = ledgerThrough(input, range.end);
  const cashOnHand = ledger.accounts.reduce((sum, account) => sum + (account.type === "cash" ? account.currentBalance : 0), 0);
  const bankAndMobile = ledger.accounts.reduce((sum, account) => sum + (account.type === "bank" || account.type === "mobile_money" ? account.currentBalance : 0), 0);
  const savingsBalance = ledger.accounts.reduce((sum, account) => sum + (account.type === "savings" ? account.currentBalance : 0), 0);
  const spending = totals.expense + totals.interest;
  const cashFlow = totals.income - spending;
  const savingsRate = totals.income > 0 ? totals.savings / totals.income : null;
  const statuses = computeBudgetStatuses(input.budgets, input.transactions, input.categories, now);

  const metrics: FinanceMetric[] = [
    { label: "Income", value: totals.income, caption: "Earned only; loans excluded", tone: "primary" },
    { label: "Spending", value: spending, caption: "Includes interest, excludes principal", tone: "neutral" },
    { label: "Net cash flow", value: cashFlow, caption: "Income minus spending", tone: cashFlow < 0 ? "attention" : "neutral" },
    { label: "Recorded cash", value: cashOnHand, caption: `Cash accounts through ${range.end}; not a live wallet balance`, tone: "neutral" },
    { label: "Bank & mobile money", value: bankAndMobile, caption: `Recorded balances through ${range.end}; cash and savings excluded`, tone: "neutral" },
    { label: "Savings balance", value: savingsBalance, caption: `Savings accounts through ${range.end}; goal earmarks excluded`, tone: "neutral" },
    { label: "Net worth", value: financeNetWorth(ledger), caption: `All accounts including savings, minus loans through ${range.end}`, tone: "muted" },
    { label: "Allocated to savings", value: totals.savings, caption: savingsRate === null ? "No income this period" : `${Math.round(savingsRate * 100)}% of earned income`, tone: "neutral" },
    { label: "Borrowed", value: totals.borrowing, caption: "Cash in, liability up", tone: "muted" },
    { label: "Principal paid", value: totals.principal, caption: "Debt down, not a spending", tone: "muted" },
  ];

  const grouped = new Map<string, number>();
  for (const transaction of periodTransactions) {
    if (transaction.type !== "expense" && transaction.type !== "interest") continue;
    const key = transaction.categoryId ?? "uncategorised";
    grouped.set(key, (grouped.get(key) ?? 0) + transaction.amount);
  }
  const categoryBreakdown: FinanceCategorySlice[] = [...grouped.entries()]
    .map(([key, value], index) => ({
      categoryId: key === "uncategorised" ? null : key,
      label: key === "uncategorised" ? "Uncategorised" : financeCategoryLabel(key),
      value,
      colour: FINANCE_CHART_COLOURS[index % FINANCE_CHART_COLOURS.length]!,
    }))
    .sort((a, b) => b.value - a.value);

  const mode = chartMode(input.period);
  const incomeVsExpense = bucketTransactions(periodTransactions, range, mode);
  const spendingTrend = bucketTransactions(periodTransactions, range, mode === "week" ? "day" : mode);
  const upcomingCutoff = format(addDays(new Date(`${range.end}T00:00:00Z`), 30), "yyyy-MM-dd");
  const upcomingRecurring = input.recurring
    .filter((rule) => rule.isActive && rule.nextRunDate >= range.start && rule.nextRunDate <= upcomingCutoff)
    .slice(0, 8);

  return {
    period: input.period,
    periodStart: range.start,
    periodEnd: range.end,
    metrics,
    incomeVsExpense,
    spendingTrend,
    categoryBreakdown,
    budgetStatuses: statuses,
    recentTransactions: [...periodTransactions]
      .sort((a, b) => financeSortKey(b) - financeSortKey(a))
      .slice(0, 10),
    upcomingRecurring,
    insights: financeInsights(totals, statuses, periodTransactions),
    undatedCount: input.transactions.filter((transaction) => !transaction.occurredOn).length,
  };
}

export function buildFinanceReports(input: {
  period: FinancePeriod;
  now?: Date;
  accounts: FinanceAccount[];
  categories: FinanceCategory[];
  transactions: FinanceTransaction[];
  budgets: FinanceBudget[];
  recurring: FinanceRecurringRule[];
  debts: FinanceDebt[];
  goals: FinanceSavingsGoal[];
}): FinanceReportData {
  const now = input.now ?? new Date();
  const overview = buildFinanceOverview({ ...input, now });
  const monthEnds = Array.from({ length: 6 }, (_, index) => {
    const month = subMonths(now, 5 - index);
    const from = iso(startOfMonth(month));
    const to = iso(endOfMonth(month));
    const totals = totalTransactionAmounts(
      input.transactions.filter((transaction) => isInFinanceRange(transaction, { start: from, end: to }))
    );
    return {
      label: format(month, "MMM"),
      income: totals.income,
      expense: totals.expense + totals.interest,
      net: totals.income - totals.expense - totals.interest,
      savings: totals.savings,
    };
  });

  const ledger = ledgerThrough(input, overview.periodEnd);
  const totals = totalTransactionAmounts(input.transactions.filter((transaction) =>
    isInFinanceRange(transaction, { start: overview.periodStart, end: overview.periodEnd })
  ));
  return {
    period: input.period,
    incomeVsExpense: overview.incomeVsExpense,
    spendingByCategory: overview.categoryBreakdown,
    dailyTrend: overview.spendingTrend,
    monthlyComparison: monthEnds,
    savingsRate: totals.income > 0 ? totals.savings / totals.income : null,
    budgetPerformance: overview.budgetStatuses,
    debtReduction: ledger.debts.map((debt, index) => ({
      label: debt.lender.slice(0, 18),
      balance: debt.outstandingBalance,
      ...(index === 0 ? {} : {}),
    })),
    netWorthHistory: monthEnds.map((point, index) => {
      const month = subMonths(now, 5 - index);
      const cutoff = iso(endOfMonth(month));
      return { label: point.label, value: financeNetWorth(ledgerThrough(input, cutoff)) };
    }),
    cashFlow: monthEnds,
    insights: overview.insights,
  };
}
