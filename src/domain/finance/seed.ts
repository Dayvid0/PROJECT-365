/**
 * Builds the first finance workspace from the user's own workbook fixture.
 * Nothing here invents a bank connection, a lender, or a clock time.
 */
import workbookSample from "./workbook-sample.json";
import { financeCategoryLabel } from "./constants";
import type {
  FinanceAccount,
  FinanceAccountType,
  FinanceBudget,
  FinanceCategory,
  FinanceCategoryKind,
  FinanceDebt,
  FinanceRecurringRule,
  FinanceSavingsGoal,
  FinanceTransaction,
  FinanceTransactionType,
} from "./types";

export const FINANCE_SEED_BATCH_ID = "seed-workbook-v1";

type WithoutUser<T> = Omit<T, "userId">;
type SeedTransaction = Omit<WithoutUser<FinanceTransaction>, "createdAt" | "updatedAt">;
type SeedAccount = Omit<WithoutUser<FinanceAccount>, "createdAt" | "updatedAt">;
type SeedDebt = Omit<WithoutUser<FinanceDebt>, "createdAt" | "updatedAt">;
type SeedGoal = Omit<WithoutUser<FinanceSavingsGoal>, "createdAt" | "updatedAt">;
type SeedBudget = WithoutUser<FinanceBudget>;
type SeedCategory = WithoutUser<FinanceCategory>;
type SeedRecurring = Omit<WithoutUser<FinanceRecurringRule>, "createdAt">;

export interface WorkbookSeed {
  accounts: SeedAccount[];
  categories: SeedCategory[];
  transactions: SeedTransaction[];
  budgets: SeedBudget[];
  debts: SeedDebt[];
  goals: SeedGoal[];
  recurring: SeedRecurring[];
  rowCount: number;
}

const CASH_ID = "seed-account-cash";
const SAVINGS_ID = "seed-account-savings";
const DEBT_ID = "seed-debt-workbook-loans";

const CATEGORY_DEFINITIONS: Array<[string, string, FinanceCategoryKind]> = [
  ["earned_income", "Earned income", "income"],
  ["loans_received", "Loans received", "income"],
  ["transport", "Transport", "expense"],
  ["food", "Food", "expense"],
  ["health", "Health", "expense"],
  ["misc", "Miscellaneous", "expense"],
  ["airtime_data", "Airtime & data", "expense"],
  ["entertainment", "Entertainment", "expense"],
  ["personal_care", "Personal care", "expense"],
  ["interest", "Interest", "expense"],
  ["savings", "Savings", "savings"],
];

const SHEET_MONTHS: Record<string, string> = {
  "June Daily Log": "2026-06",
  "July Daily Log": "2026-07",
  "August Daily Log": "2026-08",
  "September Log": "2026-09",
  "October log": "2026-10",
  "November log": "2026-11",
  "December log": "2026-12",
};

const ROW_TYPE_MAP: Record<string, { type: FinanceTransactionType; categoryId: string | null; debt: boolean; savings: boolean }> = {
  income: { type: "income", categoryId: "earned_income", debt: false, savings: false },
  loan_received: { type: "loan_received", categoryId: "loans_received", debt: true, savings: false },
  transport: { type: "expense", categoryId: "transport", debt: false, savings: false },
  food: { type: "expense", categoryId: "food", debt: false, savings: false },
  health: { type: "expense", categoryId: "health", debt: false, savings: false },
  misc: { type: "expense", categoryId: "misc", debt: false, savings: false },
  airtime_data: { type: "expense", categoryId: "airtime_data", debt: false, savings: false },
  entertainment: { type: "expense", categoryId: "entertainment", debt: false, savings: false },
  personal_care: { type: "expense", categoryId: "personal_care", debt: false, savings: false },
  savings: { type: "savings_allocation", categoryId: "savings", debt: false, savings: true },
  debt_repay: { type: "loan_repayment", categoryId: null, debt: true, savings: false },
};

interface SampleRow {
  sheet: string;
  date: string | null;
  category: string;
  amount: number;
  row: number;
}

export function buildWorkbookSeed(): WorkbookSeed {
  const rows = workbookSample.rows as SampleRow[];
  const accounts: SeedAccount[] = [
    {
      id: CASH_ID,
      name: "Cash on hand",
      type: "cash" satisfies FinanceAccountType,
      currency: "UGX",
      openingBalance: 0,
      currentBalance: 0,
      isSample: true,
    },
    {
      id: SAVINGS_ID,
      name: "Savings envelope",
      type: "savings" satisfies FinanceAccountType,
      currency: "UGX",
      openingBalance: 0,
      currentBalance: 0,
      isSample: true,
    },
  ];
  const categories: SeedCategory[] = CATEGORY_DEFINITIONS.map(([key, name, kind], position) => ({
    id: `seed-category-${key}`,
    name,
    kind,
    position,
    isActive: true,
  }));

  const transactions: SeedTransaction[] = rows.map((row) => {
    const details = ROW_TYPE_MAP[row.category] ?? {
      type: "expense" as const,
      categoryId: null,
      debt: false,
      savings: false,
    };
    const label = financeCategoryLabel(row.category);
    return {
      id: `seed:${row.sheet}:${row.row}:${row.category}`,
      accountId: CASH_ID,
      relatedAccountId: details.savings ? SAVINGS_ID : null,
      type: details.type,
      categoryId: details.categoryId ? `seed-category-${details.categoryId}` : null,
      subcategory: null,
      amount: Math.round(row.amount),
      occurredOn: row.date,
      occurredAt: null,
      datePrecision: row.date ? "day" : "unknown",
      description: row.date ? `${label} · ${row.sheet}` : `${label} · ${row.sheet} · needs date`,
      merchant: null,
      notes: "From your Monthly Budget Tracker. No account is connected.",
      tags: [],
      source: "import",
      importBatchId: FINANCE_SEED_BATCH_ID,
      importRowKey: `${row.sheet}:${row.row}:${row.category}`,
      debtId: details.debt ? DEBT_ID : null,
      goalId: null,
      recurringRuleId: null,
    };
  });

  const debts: SeedDebt[] = [{
    id: DEBT_ID,
    lender: "Workbook loans (lender not recorded)",
    originalAmount: 0,
    outstandingBalance: 0,
    totalPrincipalPaid: 0,
    totalInterestPaid: 0,
    interestRateBps: 0,
    loanDate: null,
    dueDate: null,
    status: "needs_details",
    notes: "The workbook records amounts but not lenders or terms. Add details only if you know them.",
  }];

  const monthlySpend = new Map<string, number>();
  for (const row of rows) {
    const details = ROW_TYPE_MAP[row.category];
    if (!details || !["expense", "interest"].includes(details.type)) continue;
    const month = row.date ? row.date.slice(0, 7) : SHEET_MONTHS[row.sheet];
    if (!month) continue;
    monthlySpend.set(month, (monthlySpend.get(month) ?? 0) + row.amount);
  }
  const amounts = [...monthlySpend.values()].sort((a, b) => a - b);
  const middle = Math.floor(amounts.length / 2);
  const median = amounts.length % 2 === 0
    ? Math.round((amounts[middle - 1]! + amounts[middle]!) / 2)
    : amounts[middle] ?? 0;
  const baseline = Math.round(median / 1000) * 1000;
  const firstDate = rows.map((row) => row.date).filter((date): date is string => Boolean(date)).sort()[0] ?? "2026-06-01";
  const budgets: SeedBudget[] = baseline > 0 ? [{
    id: "seed-budget-monthly-baseline",
    scope: "overall",
    categoryId: null,
    period: "monthly",
    amount: baseline,
    rollover: false,
    startDate: firstDate,
    isActive: true,
  }] : [];

  return {
    accounts,
    categories,
    transactions,
    budgets,
    debts,
    goals: [],
    recurring: [],
    rowCount: rows.length,
  };
}
